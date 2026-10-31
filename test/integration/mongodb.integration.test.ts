import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getWorkerMongoDatabase } from '../support/mongodb-lifecycle';
import { seedMongoDatabase } from '../support/seed-mongodb.mjs';

const configPath = resolve('test/example-config.json');
const logsPath = resolve('test/mv-export-logs.json');

describe('MongoDB Testcontainers setup', () => {
	it('connects through the dynamically mapped container port', async () => {
		const mongo = getWorkerMongoDatabase();
		await mongo.database.collection('healthcheck').insertOne({ ready: true });

		expect(await mongo.database.collection('healthcheck').countDocuments()).toBe(1);
		expect(mongo.connectionString).not.toContain('localhost:27017');
	});

	it('seeds the config and newline-delimited logs repeatably', async () => {
		const mongo = getWorkerMongoDatabase();
		const first = await seedMongoDatabase(mongo.database, { configPath, logsPath });

		expect(first).toEqual({ configCount: 1, logCount: 16 });
		expect(await mongo.database.collection('config').countDocuments()).toBe(1);
		expect(await mongo.database.collection('logs').countDocuments()).toBe(16);
		const config = await mongo.database.collection('config').findOne();
		expect(config?.level_permissions?.REGULAR).toEqual([-1]);

		const second = await seedMongoDatabase(mongo.database, { configPath, logsPath });

		expect(second).toEqual(first);
		expect(await mongo.database.collection('config').countDocuments()).toBe(1);
		expect(await mongo.database.collection('logs').countDocuments()).toBe(16);
	});
});