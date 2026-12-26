import { resolve } from 'node:path';
import { Long } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { getWorkerMongoDatabase } from '../support/mongodb-lifecycle';
import { seedMongoDatabase } from '../support/seed-mongodb.mjs';

const configPath = resolve('test/fixtures/multi-tenant/tenants/acme/config.json');
const logsPath = resolve('test/fixtures/multi-tenant/tenants/acme/logs.jsonl');

describe('MongoDB Testcontainers setup', () => {
	it('connects through the dynamically mapped container port', async () => {
		const mongo = getWorkerMongoDatabase();
		await mongo.database.collection('healthcheck').insertOne({ ready: true });

		expect(await mongo.database.collection('healthcheck').countDocuments()).toBe(1);
		expect(mongo.connectionString).not.toContain('localhost:27017');
	});

	it('preserves Extended JSON 64-bit IDs while seeding repeatably', async () => {
		const mongo = getWorkerMongoDatabase();
		const first = await seedMongoDatabase(mongo.database, { configPath, logsPath });

		expect(first).toEqual({ configCount: 1, logCount: 8 });
		expect(await mongo.database.collection('config').countDocuments()).toBe(1);
		expect(await mongo.database.collection('logs').countDocuments()).toBe(8);
		const config = await mongo.database.collection('config').findOne();
		expect(config?.level_permissions?.REGULAR).toEqual([-1]);
		expect(config?.bot_id).toBeInstanceOf(Long);
		expect((config?.bot_id as Long).toString()).toBe('710000000000000001');

		const log = await mongo.database.collection('logs').findOne();
		expect(log?.bot_id).toBe('710000000000000001');

		const second = await seedMongoDatabase(mongo.database, { configPath, logsPath });

		expect(second).toEqual(first);
		expect(await mongo.database.collection('config').countDocuments()).toBe(1);
		expect(await mongo.database.collection('logs').countDocuments()).toBe(8);
	});
});
