import { resolve } from 'node:path';
import { Long, ObjectId } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { convertBSONtoJS } from '#lib/bsonUtils.ts';
import type { ModmailThread } from '#lib/modmail';
import { DefaultTenantProvider } from '#lib/server/tenancy/defaultTenantProvider.ts';
import { MongoTenantConnectionManager } from '#lib/server/tenancy/mongoTenantConnectionManager.ts';
import { DefaultTenantAuthorizationService } from '#lib/server/tenancy/tenantAuthorizationService.ts';
import { JsonTenantCatalog } from '#lib/server/tenancy/sources/jsonTenantCatalog.ts';
import type { TenantDefinition } from '#lib/server/tenancy/types.ts';
import { MongoThreadRepository } from '#lib/server/repositories/mongoThreadRepository.ts';
import { redactSharedThread } from '#lib/server/sharedThreadAccess.ts';
import { getWorkerMongoDatabase } from '../support/mongodb-lifecycle';
import { seedMongoDatabase } from '../support/seed-mongodb.mjs';

vi.mock('$app/env', async (importOriginal) => ({
	...(await importOriginal<typeof import('$app/env')>()),
	building: false
}));

vi.mock('$app/env/private', async (importOriginal) => ({
	...(await importOriginal<typeof import('$app/env/private')>()),
	S3_ACCESS_KEY: '',
	S3_SECRET_KEY: ''
}));

vi.mock('$app/env/public', async (importOriginal) => ({
	...(await importOriginal<typeof import('$app/env/public')>()),
	PUBLIC_S3_PRESIGNED: 'false',
	PUBLIC_S3_URL: ''
}));

const { hydrateS3AttachmentURLs } = await import('#lib/server/s3.ts');

type IntegrationThread = Record<string, unknown> & {
	_id: string;
	created_at: string;
	open: boolean;
	recipient: { id: string };
	creator: { id: string };
	title: string;
	messages: never[];
};

const OWNER_USER_ID = '9000000000000901';
const ADMIN_ROLE_ID = '760000000000901001';
const MODERATOR_ROLE_ID = '760000000000901002';
const SUPPORTER_ROLE_ID = '760000000000901003';
const REGULAR_ROLE_ID = '760000000000901004';
const TARGET_USER_ID = '9000000000000990';
const OTHER_USER_1 = '9000000000000991';
const OTHER_USER_2 = '9000000000000992';

describe('tenant runtime against MongoDB', () => {
	let tenantA: TenantDefinition;
	let tenantB: TenantDefinition;
	let tenantWildcard: TenantDefinition;
	let tenantLong: TenantDefinition;
	let tenantFresh: TenantDefinition;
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
			guildId: '700000000000000901',
			botId: '710000000000000901',
			databaseName: `${suffix}-a`,
			threadCollectionName: 'logs',
			connectionUri
		};
		tenantB = {
			id: `tenant-b-${suffix}`,
			slug: `tenant-b-${suffix}`,
			guildId: '700000000000000902',
			botId: '710000000000000902',
			databaseName: `${suffix}-b`,
			threadCollectionName: 'custom-threads-b',
			connectionUri
		};
		tenantWildcard = {
			id: `tenant-wildcard-${suffix}`,
			slug: `tenant-wildcard-${suffix}`,
			guildId: '700000000000000903',
			botId: '710000000000000903',
			databaseName: `${suffix}-wildcard`,
			threadCollectionName: 'logs',
			connectionUri
		};
		tenantLong = {
			id: `tenant-long-${suffix}`,
			slug: `tenant-long-${suffix}`,
			guildId: '700000000000000904',
			botId: '710000000000000904',
			databaseName: `${suffix}-long`,
			threadCollectionName: 'logs',
			connectionUri
		};
		tenantFresh = {
			id: `tenant-fresh-${suffix}`,
			slug: `tenant-fresh-${suffix}`,
			guildId: '700000000000000905',
			botId: '710000000000000905',
			databaseName: `${suffix}-fresh`,
			threadCollectionName: 'logs',
			connectionUri
		};

		const catalog = new JsonTenantCatalog([
			tenantA,
			tenantB,
			tenantWildcard,
			tenantLong,
			tenantFresh
		]);
		provider = new DefaultTenantProvider(catalog, new MongoTenantConnectionManager());
		authorization = new DefaultTenantAuthorizationService(provider);
		threads = new MongoThreadRepository(provider);

		await provider.getDatabase(tenantA).then(async (database) => {
			await database.collection('config').insertOne({
				_id: new ObjectId(),
				bot_id: Long.fromString(tenantA.botId),
				level_permissions: {
					OWNER: [OWNER_USER_ID],
					ADMINISTRATOR: [ADMIN_ROLE_ID],
					MODERATOR: [MODERATOR_ROLE_ID],
					SUPPORTER: [SUPPORTER_ROLE_ID],
					REGULAR: [REGULAR_ROLE_ID, -1]
				}
			});
		});

		await provider.getDatabase(tenantB).then(async (database) => {
			await database.collection('config').insertOne({
				_id: new ObjectId(),
				bot_id: Long.fromString(tenantB.botId),
				level_permissions: { SUPPORTER: [SUPPORTER_ROLE_ID] }
			});
		});

		await provider.getDatabase(tenantWildcard).then(async (database) => {
			await database.collection('config').insertOne({
				_id: new ObjectId(),
				bot_id: Long.fromString(tenantWildcard.botId),
				level_permissions: { SUPPORTER: [-1] }
			});
		});

		await provider.getDatabase(tenantLong).then(async (database) => {
			await database.collection('config').insertOne({
				_id: new ObjectId(),
				bot_id: Long.fromString(tenantLong.botId),
				level_permissions: {
					OWNER: [Long.fromString(OWNER_USER_ID)],
					MODERATOR: [Long.fromString(MODERATOR_ROLE_ID)]
				}
			});
		});

		await provider.getDatabase(tenantFresh).then(async (database) => {
			await database.collection('config').insertOne({
				_id: new ObjectId(),
				bot_id: Long.fromString(tenantFresh.botId)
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
							TARGET_USER_ID,
							OTHER_USER_1,
							'A one'
						),
						thread(
							'a-2',
							'2026-01-02T00:00:00.000Z',
							false,
							TARGET_USER_ID,
							OTHER_USER_2,
							'A two'
						),
						thread(
							'a-3',
							'2026-01-01T00:00:00.000Z',
							true,
							OTHER_USER_1,
							TARGET_USER_ID,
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
							'9000000000000999',
							'9000000000000998',
							'B one'
						)
					)
			);
	});

	afterAll(async () => {
		await provider.close();
	});

	it('reads seeded permission levels from each tenant database', async () => {
		expect(await authorization.authorize(tenantA, OWNER_USER_ID, [])).toBe('OWNER');
		expect(await authorization.authorize(tenantA, '9000000000000902', [ADMIN_ROLE_ID])).toBe(
			'ADMINISTRATOR'
		);
		expect(
			await authorization.authorize(tenantA, '9000000000000903', [MODERATOR_ROLE_ID])
		).toBe('MODERATOR');
		expect(
			await authorization.authorize(tenantA, '9000000000000904', [SUPPORTER_ROLE_ID])
		).toBe('SUPPORTER');
		expect(
			await authorization.authorize(tenantB, '9000000000000904', [SUPPORTER_ROLE_ID])
		).toBe('SUPPORTER');
		expect(
			await authorization.authorize(tenantB, '9000000000000902', [ADMIN_ROLE_ID])
		).toBeUndefined();
	});

	it('supports -1 wildcards, legacy Long IDs, fresh configs, and Discord guild admins', async () => {
		expect(
			await authorization.authorize(tenantA, '9000000000000910', [REGULAR_ROLE_ID])
		).toBeUndefined();
		expect(await authorization.authorize(tenantA, '9000000000000910', [])).toBeUndefined();
		expect(
			await authorization.authorize(tenantA, '9000000000000911', [OWNER_USER_ID])
		).toBeUndefined();

		expect(await authorization.authorize(tenantWildcard, '9000000000000910', [])).toBe(
			'SUPPORTER'
		);

		expect(await authorization.authorize(tenantLong, OWNER_USER_ID, [])).toBe('OWNER');
		expect(
			await authorization.authorize(tenantLong, '9000000000000912', [MODERATOR_ROLE_ID])
		).toBe('MODERATOR');

		expect(await authorization.authorize(tenantFresh, '9000000000000913', [])).toBeUndefined();
		expect(
			await authorization.authorize(tenantFresh, '9000000000000913', [], {
				isGuildAdmin: true
			})
		).toBe('ADMINISTRATOR');

		expect(
			await authorization.authorize(tenantA, '9000000000000913', [], { isGuildAdmin: true })
		).toBe('ADMINISTRATOR');
		expect(
			await authorization.authorize(tenantA, OWNER_USER_ID, [], { isGuildAdmin: true })
		).toBe('OWNER');
	});

	it('uses each tenant database, default logs, and custom collection without cross-tenant reads', async () => {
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

	it('coalesces concurrent client requests', async () => {
		const clients = await Promise.all([
			provider.getClient(tenantA),
			provider.getClient(tenantA),
			provider.getClient(tenantA)
		]);

		expect(clients[0]).toBe(clients[1]);
		expect(clients[1]).toBe(clients[2]);
	});

	it('finds user threads and deduplicates related users against MongoDB', async () => {
		expect(
			(await threads.findForUser(tenantA, TARGET_USER_ID)).map((entry) => entry._id)
		).toEqual(['a-1', 'a-2', 'a-3']);
		expect(await threads.findRelatedUsers(tenantA, TARGET_USER_ID)).toEqual([
			OTHER_USER_1,
			OTHER_USER_2
		]);
	});
});

describe('seeded OpenModmail acme fixture pipeline', () => {
	let acme: TenantDefinition;
	let provider: DefaultTenantProvider;
	let authorization: DefaultTenantAuthorizationService;
	let threads: MongoThreadRepository;

	beforeAll(async () => {
		const mongo = getWorkerMongoDatabase();
		const databaseName = `${mongo.databaseName}_acme_pipeline`;
		acme = {
			id: `acme-${mongo.databaseName}`,
			slug: `acme-${mongo.databaseName}`,
			guildId: '700000000000000001',
			botId: '710000000000000001',
			databaseName,
			threadCollectionName: 'logs',
			connectionUri: mongo.connectionString
		};

		const catalog = new JsonTenantCatalog([acme]);
		provider = new DefaultTenantProvider(catalog, new MongoTenantConnectionManager());
		authorization = new DefaultTenantAuthorizationService(provider);
		threads = new MongoThreadRepository(provider);

		await seedMongoDatabase(await provider.getDatabase(acme), {
			configPath: resolve('test/fixtures/multi-tenant/tenants/acme/config.json'),
			logsPath: resolve('test/fixtures/multi-tenant/tenants/acme/logs.jsonl')
		});
	});

	afterAll(async () => {
		await provider.close();
	});

	it('authorizes against seeded acme config and supports Discord guild admin precedence', async () => {
		expect(await authorization.authorize(acme, '9000000000000101', [])).toBe('OWNER');
		expect(
			await authorization.authorize(acme, '9000000000000102', ['760000000000001001'])
		).toBe('ADMINISTRATOR');
		expect(
			await authorization.authorize(acme, '9000000000000105', ['760000000000001002'])
		).toBe('MODERATOR');
		expect(
			await authorization.authorize(acme, '9000000000000106', ['760000000000001003'])
		).toBe('SUPPORTER');
		expect(await authorization.authorize(acme, '90000000000001901', [])).toBeUndefined();
		expect(
			await authorization.authorize(acme, '90000000000001901', [], { isGuildAdmin: true })
		).toBe('ADMINISTRATOR');
		expect(
			await authorization.authorize(acme, '9000000000000101', [], { isGuildAdmin: true })
		).toBe('OWNER');
	});

	it('lists, filters, and queries staff-opened and open OpenModmail threads', async () => {
		const page = await threads.list(acme, { filter: {}, page: 1, pageSize: 10 });
		expect(page.threadCount).toBe(8);
		expect(page.threads.map((entry) => entry._id)).toEqual([
			'acme-0008',
			'acme-0007',
			'acme-0006',
			'acme-0005',
			'acme-0004',
			'acme-0003',
			'acme-0002',
			'acme-0001'
		]);

		const closed = await threads.list(acme, { filter: { open: false }, page: 1, pageSize: 10 });
		expect(closed.threads.map((entry) => entry._id)).toEqual(['acme-0005', 'acme-0001']);

		const staffOpened = await threads.findById(acme, 'acme-0002');
		expect(staffOpened?.creator.id).toBe('9000000000000102');
		expect(staffOpened?.recipient.id).toBe('90000000000001902');
		expect(staffOpened?.nsfw).toBe(true);
		expect((await threads.findForUser(acme, '90000000000001902')).map((t) => t._id)).toEqual([
			'acme-0002'
		]);
		expect(await threads.findRelatedUsers(acme, '90000000000001902')).toEqual([
			'9000000000000102'
		]);

		const snoozed = await threads.findById(acme, 'acme-0003');
		expect(snoozed?.recipient.avatar_url).toBeNull();
		expect(snoozed?.snoozed).toBe(true);
		expect(snoozed).not.toHaveProperty('title');
		expect(snoozed).not.toHaveProperty('nsfw');
		expect(snoozed).not.toHaveProperty('close_message');
	});

	it('runs convertBSONtoJS, hydrateS3AttachmentURLs, and redactSharedThread end to end', async () => {
		const rawThread2 = await threads.findById(acme, 'acme-0002');
		const rawThread3 = await threads.findById(acme, 'acme-0003');
		expect(rawThread2).not.toBeNull();
		expect(rawThread3).not.toBeNull();

		const thread2 = convertBSONtoJS(rawThread2) as ModmailThread;
		const thread3 = convertBSONtoJS(rawThread3) as ModmailThread & {
			snooze_start: string;
			snooze_until: string;
		};

		const msg1Attachments2 = thread2.messages[1].attachments!;
		expect(typeof msg1Attachments2[0].id).toBe('string');
		expect(msg1Attachments2[0].type).toBe('openmodmail_s3_v1');
		if (msg1Attachments2[0].type === 'openmodmail_s3_v1') {
			expect(typeof msg1Attachments2[0].s3.archived_at).toBe('string');
		}
		expect(typeof thread3.messages[1].messageSnapshots?.[0]?.timestamp).toBe('string');
		expect(typeof thread3.snooze_start).toBe('string');
		expect(typeof thread3.snooze_until).toBe('string');

		const hydrated2 = await hydrateS3AttachmentURLs(msg1Attachments2, {
			publicS3Url: 'https://s3.example.test',
			presigned: false
		});
		expect(hydrated2?.[0]?.url).toBe(
			'https://s3.example.test/modmail-attachments/modmail/710000000000000001/attachments/acme-0002/810000000000000202_acme-screenshot-2.png'
		);
		expect(hydrated2?.[1]?.url).toBe(msg1Attachments2[1].url);

		const fallback2 = await hydrateS3AttachmentURLs(msg1Attachments2, {
			publicS3Url: '',
			presigned: false
		});
		expect(fallback2?.[0]?.url).toBe(msg1Attachments2[0].url);

		const legacyAttachments3 = thread3.messages[1].attachments!;
		const hydratedLegacy3 = await hydrateS3AttachmentURLs(legacyAttachments3, {
			publicS3Url: 'https://s3.example.test',
			presigned: false
		});
		expect(hydratedLegacy3).toEqual(legacyAttachments3);

		const threadWithUnknown = {
			...thread2,
			messages: [
				...thread2.messages,
				{
					...thread2.messages[0],
					message_id: '810000000000000299',
					type: 'future_type'
				}
			]
		} as unknown as ModmailThread;

		const defaultShared = redactSharedThread(threadWithUnknown, {
			showInternalMessages: false,
			showAnonymousSenderName: false,
			showSystemMessages: false
		});
		expect(defaultShared.messages.map((m) => m.type)).toEqual([
			'thread_message',
			'thread_message',
			'anonymous'
		]);
		expect(defaultShared.messages[2].author).toEqual({
			avatar_url: null,
			discriminator: '0',
			id: '0',
			mod: true,
			name: 'anonymous'
		});

		const withInternal = redactSharedThread(threadWithUnknown, {
			showInternalMessages: true,
			showAnonymousSenderName: false,
			showSystemMessages: false
		});
		expect(withInternal.messages.map((m) => m.type)).toEqual([
			'thread_message',
			'thread_message',
			'internal',
			'note',
			'anonymous'
		]);

		const withSystemAndAnonName = redactSharedThread(threadWithUnknown, {
			showInternalMessages: false,
			showAnonymousSenderName: true,
			showSystemMessages: true
		});
		expect(withSystemAndAnonName.messages.map((m) => m.type)).toEqual([
			'thread_message',
			'thread_message',
			'anonymous',
			'system'
		]);
		expect(withSystemAndAnonName.messages[2].author.name).toBe('Devon Queue');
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
