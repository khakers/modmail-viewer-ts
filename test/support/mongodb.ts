import { randomUUID } from 'node:crypto';
import { MongoDBContainer, type StartedMongoDBContainer } from '@testcontainers/mongodb';
import { MongoClient, type Db } from 'mongodb';

export interface MongoTestDatabase {
	readonly container: StartedMongoDBContainer;
	readonly client: MongoClient;
	readonly database: Db;
	readonly databaseName: string;
	readonly connectionString: string;
	cleanup(): Promise<void>;
}

export async function startMongoTestDatabase(
	databaseName = `modmail_test_${randomUUID().replaceAll('-', '')}`
): Promise<MongoTestDatabase> {
	const container = await new MongoDBContainer('mongo:8').start();
	const host = resolveContainerHost(container.getHost());
	const connectionString = `mongodb://${host}:${container.getMappedPort(27017)}/?directConnection=true`;
	let client: MongoClient;

	try {
		client = await MongoClient.connect(connectionString);
	} catch (error) {
		await container.stop();
		throw error;
	}

	const database = client.db(databaseName);

	return {
		container,
		client,
		database,
		databaseName,
		connectionString,
		async cleanup() {
			await client.close();
			await container.stop();
		}
	};
}

function resolveContainerHost(containerHost: string): string {
	if (process.env.TESTCONTAINERS_HOST_OVERRIDE) {
		return process.env.TESTCONTAINERS_HOST_OVERRIDE;
	}

	return /^[a-f0-9]{12}$/.test(containerHost) ? 'host.docker.internal' : containerHost;
}
