import { Long, ObjectId } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getWorkerMongoDatabase } from '../support/mongodb-lifecycle';
import { DefaultTenantProvider } from '$lib/server/tenancy/defaultTenantProvider';
import { MongoTenantConnectionManager } from '$lib/server/tenancy/mongoTenantConnectionManager';
import { DefaultTenantAuthorizationService } from '$lib/server/tenancy/tenantAuthorizationService';
import { JsonTenantCatalog } from '$lib/server/tenancy/sources/jsonTenantCatalog';
import type { TenantDefinition } from '$lib/server/tenancy/types';
import { MongoThreadRepository } from '$lib/server/repositories/mongoThreadRepository';

type IntegrationThread = Record<string, unknown> & {
	_id: string;
	created_at: string;
	open: boolean;
	recipient: { id: string };
	creator: { id: string };
	title: string;
	messages: never[];
};

describe('tenant runtime against MongoDB', () => {
	let tenantA: TenantDefinition;
	let tenantB: TenantDefinition;
	let provider: DefaultTenantProvider;
	let authorization: DefaultTenantAuthorizationService;
	let threads: MongoThreadRepository;

	beforeAll(async () => {
		const mongo = getWorkerMongoDatabase();
		const connectionUri = mongo.connectionString;
		const suffix = mongo.databaseName;

		tenantA = {
			id: `tenant-a-${suffix}`,
			slug: `tenant-a-${suffix}`,
			guildId: 'guild-a',
			botId: '1001',
			databaseName: `${suffix}-a`,
			threadCollectionName: 'custom-threads-a',
			connectionUri
		};
		tenantB = {
			id: `tenant-b-${suffix}`,
			slug: `tenant-b-${suffix}`,
			guildId: 'guild-b',
			botId: '1002',
			databaseName: `${suffix}-b`,
			threadCollectionName: 'custom-threads-b',
			connectionUri
		};

		const catalog = new JsonTenantCatalog([tenantA, tenantB]);
		provider = new DefaultTenantProvider(catalog, new MongoTenantConnectionManager());
		authorization = new DefaultTenantAuthorizationService(provider);
		threads = new MongoThreadRepository(provider);

		await provider.getDatabase(tenantA).then(async (database) => {
			await database.collection('config').insertOne({
				_id: new ObjectId(),
				bot_id: Long.fromString(tenantA.botId),
				level_permissions: {
					OWNER: ['owner-user'],
					ADMINISTRATOR: ['admin-role'],
					MODERATOR: ['moderator-role'],
					SUPPORTER: ['supporter-role'],
					REGULAR: ['regular-role'],
					ANYONE: ['anyone-role']
				}
			});
		});

		await provider.getDatabase(tenantB).then(async (database) => {
			await database.collection('config').insertOne({
				_id: new ObjectId(),
				bot_id: Long.fromString(tenantB.botId),
				level_permissions: { SUPPORTER: ['supporter-role'] }
			});
		});

		await provider
			.getDatabase(tenantA)
			.then((database) =>
				database
					.collection<IntegrationThread>(tenantA.threadCollectionName)
					.insertMany([
						thread(
							'a-1',
							'2026-01-03T00:00:00.000Z',
							true,
							'target',
							'other-1',
							'A one'
						),
						thread(
							'a-2',
							'2026-01-02T00:00:00.000Z',
							false,
							'target',
							'other-2',
							'A two'
						),
						thread(
							'a-3',
							'2026-01-01T00:00:00.000Z',
							true,
							'other-1',
							'target',
							'A three'
						)
					])
			);
		await provider
			.getDatabase(tenantB)
			.then((database) =>
				database
					.collection<IntegrationThread>(tenantB.threadCollectionName)
					.insertOne(
						thread(
							'a-1',
							'2026-01-04T00:00:00.000Z',
							true,
							'tenant-b-user',
							'other-b',
							'B one'
						)
					)
			);
	});

	afterAll(async () => {
		await provider.close();
	});

	it('reads seeded permission levels from each tenant database', async () => {
		expect(await authorization.authorize(tenantA, 'owner-user', [])).toBe('OWNER');
		expect(await authorization.authorize(tenantA, 'admin-user', ['admin-role'])).toBe('ADMIN');
		expect(await authorization.authorize(tenantA, 'moderator-user', ['moderator-role'])).toBe(
			'MODERATOR'
		);
		expect(await authorization.authorize(tenantA, 'supporter-user', ['supporter-role'])).toBe(
			'SUPPORTER'
		);
		expect(await authorization.authorize(tenantB, 'supporter-user', ['supporter-role'])).toBe(
			'SUPPORTER'
		);
		expect(
			await authorization.authorize(tenantB, 'admin-user', ['admin-role'])
		).toBeUndefined();
	});

	it('denies regular, anyone, unknown, and owner-role-only access', async () => {
		expect(
			await authorization.authorize(tenantA, 'regular-user', ['regular-role'])
		).toBeUndefined();
		expect(
			await authorization.authorize(tenantA, 'anyone-user', ['anyone-role'])
		).toBeUndefined();
		expect(
			await authorization.authorize(tenantA, 'unknown-user', ['unknown-role'])
		).toBeUndefined();
		expect(await authorization.authorize(tenantA, 'not-owner', ['owner-user'])).toBeUndefined();
	});

	it('uses each tenant database and custom collection without cross-tenant reads', async () => {
		const result = await threads.list(tenantA, {
			filter: { open: true },
			page: 1,
			pageSize: 1
		});

		expect(result.threadCount).toBe(2);
		expect(result.threads[0]?._id).toBe('a-1');
		expect((await threads.findById(tenantA, 'a-1'))?.title).toBe('A one');
		expect((await threads.findById(tenantB, 'a-1'))?.title).toBe('B one');
		expect(await threads.findById(tenantA, 'missing')).toBeNull();
	});

	it('coalesces concurrent client requests and rejects missing connection URIs', async () => {
		const clients = await Promise.all([
			provider.getClient(tenantA),
			provider.getClient(tenantA),
			provider.getClient(tenantA)
		]);

		expect(clients[0]).toBe(clients[1]);
		expect(clients[1]).toBe(clients[2]);

		const missingConnection = {
			...tenantA,
			id: `${tenantA.id}-missing-connection`,
			slug: `${tenantA.slug}-missing-connection`,
			connectionUri: undefined
		};
		await expect(provider.getClient(missingConnection)).rejects.toThrow(
			`Tenant "${missingConnection.slug}" has no MongoDB connection URI`
		);
	});

	it('finds user threads and deduplicates related users against MongoDB', async () => {
		expect((await threads.findForUser(tenantA, 'target')).map((thread) => thread._id)).toEqual([
			'a-1',
			'a-2',
			'a-3'
		]);
		expect(await threads.findRelatedUsers(tenantA, 'target')).toEqual(['other-1', 'other-2']);
	});
});

function thread(
	id: string,
	createdAt: string,
	open: boolean,
	recipientId: string,
	creatorId: string,
	title: string
): IntegrationThread {
	return {
		_id: id,
		created_at: createdAt,
		open,
		recipient: { id: recipientId },
		creator: { id: creatorId },
		title,
		messages: []
	};
}
