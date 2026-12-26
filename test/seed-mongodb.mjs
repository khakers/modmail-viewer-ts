import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { MongoClient } from 'mongodb';

const mongoUri = process.env.MONGO_URI ?? 'mongodb://mongo:27017/modmail_bot';
const databaseName = process.env.MONGO_DATABASE ?? 'modmail_bot';
const configPath = process.env.CONFIG_PATH ?? '/seed/example-config.json';
const logsPath = process.env.LOGS_PATH ?? '/seed/mv-export-logs.json';
const batchSize = 100;

async function* readJsonObjects(path) {
	let document = '';
	let depth = 0;
	let inString = false;
	let escaped = false;

	for await (const chunk of createReadStream(path, { encoding: 'utf8' })) {
		for (const character of chunk) {
			if (depth === 0) {
				if (character === '{') {
					depth = 1;
					document = character;
				}
				continue;
			}

			document += character;
			if (inString) {
				if (escaped) escaped = false;
				else if (character === '\\') escaped = true;
				else if (character === '"') inString = false;
				continue;
			}

			if (character === '"') {
				inString = true;
			} else if (character === '{') {
				depth += 1;
			} else if (character === '}') {
				depth -= 1;
				if (depth === 0) {
					yield JSON.parse(document);
					document = '';
				}
			}
		}
	}

	if (depth !== 0 || document.length > 0) {
		throw new Error(`Incomplete JSON document in ${path}`);
	}
}

async function insertLogs(collection) {
	let batch = [];
	let count = 0;

	for await (const document of readJsonObjects(logsPath)) {
		batch.push(document);
		if (batch.length === batchSize) {
			await collection.insertMany(batch);
			count += batch.length;
			batch = [];
		}
	}

	if (batch.length > 0) {
		await collection.insertMany(batch);
		count += batch.length;
	}

	return count;
}

const client = new MongoClient(mongoUri);

try {
	await client.connect();
	const database = client.db(databaseName);
	const config = JSON.parse(await readFile(configPath, 'utf8'));
	const configCollection = database.collection('config');
	const logsCollection = database.collection('logs');

	await configCollection.deleteMany({});
	await logsCollection.deleteMany({});
	await configCollection.insertOne(config);
	const logCount = await insertLogs(logsCollection);

	console.log(`Seeded ${databaseName}: 1 config document and ${logCount} log documents.`);
} finally {
	await client.close();
}
