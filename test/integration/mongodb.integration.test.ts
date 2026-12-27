import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Long } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { getWorkerMongoDatabase } from '../support/mongodb-lifecycle';
import {
	OPENMODMAIL_CHANNEL_ID_INDEX_NAME,
	OPENMODMAIL_TEXT_INDEX_NAME,
	seedMongoDatabase
} from '../support/seed-mongodb.mjs';

const manifestPath = resolve('test/fixtures/multi-tenant/manifest.json');
const configPath = resolve('test/fixtures/multi-tenant/tenants/acme/config.json');
const logsPath = resolve('test/fixtures/multi-tenant/tenants/acme/logs.jsonl');

type ManifestEntry = {
	id: string;
	slug: string;
	database_name: string;
	config_path: string;
	logs_path: string;
	thread_count: number;
};

describe('MongoDB Testcontainers setup', () => {
	it('connects through the dynamically mapped container port', async () => {
		const mongo = getWorkerMongoDatabase();
		await mongo.database.collection('healthcheck').insertOne({ ready: true });

		expect(await mongo.database.collection('healthcheck').countDocuments()).toBe(1);
		expect(mongo.connectionString).not.toContain('localhost:27017');
	});

	it('preserves Extended JSON BSON types and creates OpenModmail indexes while seeding repeatably', async () => {
		const mongo = getWorkerMongoDatabase();
		const first = await seedMongoDatabase(mongo.database, { configPath, logsPath });

		expect(first).toEqual({ configCount: 1, logCount: 8 });
		expect(await mongo.database.collection('config').countDocuments()).toBe(1);
		expect(await mongo.database.collection('logs').countDocuments()).toBe(8);
		const config = await mongo.database.collection('config').findOne();
		expect(config?.level_permissions?.REGULAR).toEqual([-1]);
		expect(config?.bot_id).toBeInstanceOf(Long);
		expect((config?.bot_id as Long).toString()).toBe('710000000000000001');

		const indexes = await mongo.database.collection('logs').indexes();
		const channelIdIndex = indexes.find(
			(index) => index.name === OPENMODMAIL_CHANNEL_ID_INDEX_NAME
		);
		const textIndex = indexes.find((index) => index.name === OPENMODMAIL_TEXT_INDEX_NAME);
		expect(channelIdIndex?.unique).toBe(true);
		expect(channelIdIndex?.key).toEqual({ channel_id: 1 });
		expect(textIndex?.weights).toEqual({
			'messages.content': 1,
			'messages.author.name': 1,
			key: 1
		});

		const log2 = await mongo.database.collection('logs').findOne({ _id: 'acme-0002' });
		expect(log2?.bot_id).toBe('710000000000000001');
		const s3Attachment = log2?.messages?.[1]?.attachments?.[0];
		expect(s3Attachment?.id).toBeInstanceOf(Long);
		expect(s3Attachment?.s3?.archived_at).toBeInstanceOf(Date);

		const log3 = await mongo.database.collection('logs').findOne({ _id: 'acme-0003' });
		expect(log3?.messages?.[1]?.messageSnapshots?.[0]?.timestamp).toBeInstanceOf(Date);
		expect(log3?.snooze_start).toBeInstanceOf(Date);
		expect(log3?.snooze_until).toBeInstanceOf(Date);

		await expect(
			mongo.database.collection('logs').insertOne({
				_id: 'duplicate-channel-check',
				key: 'duplicate-channel-check',
				channel_id: log2?.channel_id
			})
		).rejects.toMatchObject({ code: 11000 });

		const second = await seedMongoDatabase(mongo.database, { configPath, logsPath });

		expect(second).toEqual(first);
		expect(await mongo.database.collection('config').countDocuments()).toBe(1);
		expect(await mongo.database.collection('logs').countDocuments()).toBe(8);
	});

	it('seeds all five multi-tenant fixtures with matching counts and OpenModmail indexes', async () => {
		const mongo = getWorkerMongoDatabase();
		const manifestDirectory = dirname(manifestPath);
		const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as ManifestEntry[];
		const tempDatabases: string[] = [];

		try {
			expect(manifest).toHaveLength(5);

			for (const entry of manifest) {
				const dbName = `${mongo.databaseName}_${entry.slug.replaceAll('-', '_')}`;
				tempDatabases.push(dbName);
				const database = mongo.client.db(dbName);

				const result = await seedMongoDatabase(database, {
					configPath: join(manifestDirectory, entry.config_path),
					logsPath: join(manifestDirectory, entry.logs_path)
				});

				expect(result).toEqual({ configCount: 1, logCount: entry.thread_count });
				expect(await database.collection('config').countDocuments()).toBe(1);
				expect(await database.collection('logs').countDocuments()).toBe(entry.thread_count);

				const indexNames = (await database.collection('logs').indexes()).map(
					(index) => index.name
				);
				expect(indexNames).toContain(OPENMODMAIL_CHANNEL_ID_INDEX_NAME);
				expect(indexNames).toContain(OPENMODMAIL_TEXT_INDEX_NAME);
			}
		} finally {
			await Promise.all(
				tempDatabases.map((dbName) => mongo.client.db(dbName).dropDatabase())
			);
		}
	});
});
