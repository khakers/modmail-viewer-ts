import { MongoClient } from 'mongodb';
import { seedMongoDatabase } from './support/seed-mongodb.mjs';

const mongoUri = process.env.MONGO_URI ?? 'mongodb://mongo:27017/modmail_bot';
const databaseName = process.env.MONGO_DATABASE ?? 'modmail_bot';
const configPath = process.env.CONFIG_PATH ?? '/seed/example-config.json';
const logsPath = process.env.LOGS_PATH ?? '/seed/mv-export-logs.json';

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
