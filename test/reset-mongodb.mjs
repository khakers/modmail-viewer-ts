import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { seedMongoDatabase } from './support/seed-mongodb.mjs';

const testDir = dirname(fileURLToPath(import.meta.url));
const mongoUri = process.env.MONGO_URI ?? 'mongodb://mongo:27017/modmail_bot';
const databaseName = process.env.MONGO_DATABASE ?? 'modmail_bot';
const configPath =
	process.env.CONFIG_PATH ?? resolve(testDir, 'fixtures/multi-tenant/tenants/acme/config.json');
const logsPath =
	process.env.LOGS_PATH ?? resolve(testDir, 'fixtures/multi-tenant/tenants/acme/logs.jsonl');

const client = new MongoClient(mongoUri);

try {
	await client.connect();
	const database = client.db(databaseName);
	await database.dropDatabase();
	const { configCount, logCount } = await seedMongoDatabase(database, {
		configPath,
		logsPath
	});

	console.log(
		`Reset ${databaseName}: ${configCount} config document and ${logCount} log documents.`
	);
} finally {
	await client.close();
}
