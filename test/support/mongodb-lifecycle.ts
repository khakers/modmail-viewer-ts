import { startMongoTestDatabase, type MongoTestDatabase } from './mongodb';

let database: MongoTestDatabase | undefined;

export async function startWorkerMongoDatabase() {
	if (database) throw new Error('The worker MongoDB database has already started');
	database = await startMongoTestDatabase();
}

export function getWorkerMongoDatabase(): MongoTestDatabase {
	if (!database) throw new Error('The worker MongoDB database has not started');
	return database;
}

export async function stopWorkerMongoDatabase() {
	const current = database;
	database = undefined;
	await current?.cleanup();
}
