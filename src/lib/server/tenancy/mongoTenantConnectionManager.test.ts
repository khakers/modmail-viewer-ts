import { describe, expect, it } from 'vitest';
import { MongoTenantConnectionManager } from './mongoTenantConnectionManager';
import type { TenantDefinition } from './types';

const tenant = (
	id: string,
	connectionUri = `mongodb://localhost:27017/${id}`
): TenantDefinition => ({
	id,
	slug: id,
	guildId: `guild-${id}`,
	botId: `bot-${id}`,
	connectionUri,
	threadCollectionName: 'logs'
});

describe('MongoTenantConnectionManager', () => {
	it('reuses one client for concurrent and later requests for a tenant', async () => {
		const manager = new MongoTenantConnectionManager();
		const definition = tenant('alpha');

		const clients = await Promise.all([
			manager.getClient(definition),
			manager.getClient(definition),
			manager.getClient(definition)
		]);

		expect(clients[0]).toBe(clients[1]);
		expect(clients[1]).toBe(clients[2]);
		expect(await manager.getClient(definition)).toBe(clients[0]);

		await manager.close();
	});

	it('keeps clients isolated by tenant ID', async () => {
		const manager = new MongoTenantConnectionManager();

		const first = await manager.getClient(tenant('alpha'));
		const second = await manager.getClient(tenant('beta'));

		expect(first).not.toBe(second);
		await manager.close();
	});

	it('rejects a tenant without a connection URI without creating a client', async () => {
		const manager = new MongoTenantConnectionManager();
		const definition = tenant('missing');
		delete definition.connectionUri;

		await expect(manager.getClient(definition)).rejects.toThrow(
			'Tenant "missing" has no MongoDB connection URI'
		);
		await manager.close();
	});

	it('opens the configured database name or falls back to the URI database', async () => {
		const manager = new MongoTenantConnectionManager();
		try {
			const uriDb = await manager.getDatabase(
				tenant('alpha', 'mongodb://localhost:27017/uri_db')
			);
			expect(uriDb.databaseName).toBe('uri_db');

			const customDb = await manager.getDatabase({
				...tenant('beta', 'mongodb://localhost:27017/uri_db'),
				databaseName: 'custom_db'
			});
			expect(customDb.databaseName).toBe('custom_db');
		} finally {
			await manager.close();
		}
	});
});
