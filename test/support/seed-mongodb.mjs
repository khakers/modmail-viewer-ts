import { readFile } from 'node:fs/promises';
import { BSON } from 'mongodb';

/** @typedef {import('mongodb').Db} Db */

export const OPENMODMAIL_TEXT_INDEX_NAME =
	'messages.content_text_messages.author.name_text_key_text';
export const OPENMODMAIL_CHANNEL_ID_INDEX_NAME = 'channel_id_1';

/**
 * Ensures the logs collection has the same indexes created by OpenModmail.
 * @param {Db} database
 */
export async function ensureOpenModmailIndexes(database) {
	const logsCollection = database.collection('logs');
	await logsCollection.createIndex(
		{ 'messages.content': 'text', 'messages.author.name': 'text', key: 'text' },
		{ name: OPENMODMAIL_TEXT_INDEX_NAME }
	);
	await logsCollection.createIndex(
		{ channel_id: 1 },
		{ name: OPENMODMAIL_CHANNEL_ID_INDEX_NAME, unique: true }
	);
}

/**
 * @param {Db} database
 * @param {{ configPath: string, logsPath: string }} options
 */
export async function seedMongoDatabase(database, { configPath, logsPath }) {
	const config = BSON.EJSON.parse(await readFile(configPath, 'utf8'), { relaxed: false });
	if (!config || typeof config !== 'object' || Array.isArray(config)) {
		throw new Error(`Expected a JSON object in ${configPath}`);
	}

	const logs = (await readFile(logsPath, 'utf8'))
		.split(/\r?\n/)
		.map((line, index) => ({ line: line.trim(), number: index + 1 }))
		.filter(({ line }) => line.length > 0)
		.map(({ line, number }) => {
			try {
				const document = BSON.EJSON.parse(line, { relaxed: false });
				if (!document || typeof document !== 'object' || Array.isArray(document)) {
					throw new Error('expected a JSON object');
				}
				return document;
			} catch (error) {
				throw new Error(`Invalid JSON object in ${logsPath}:${number}`, { cause: error });
			}
		});

	await database.collection('config').deleteMany({});
	await database.collection('logs').deleteMany({});
	await ensureOpenModmailIndexes(database);
	await database.collection('config').insertOne(config);
	if (logs.length > 0) await database.collection('logs').insertMany(logs);

	return { configCount: 1, logCount: logs.length };
}
