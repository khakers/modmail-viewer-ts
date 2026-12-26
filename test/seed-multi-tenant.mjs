import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { seedMongoDatabase } from './support/seed-mongodb.mjs';

const defaultManifest = resolve(
	dirname(fileURLToPath(import.meta.url)),
	'fixtures/multi-tenant/manifest.json'
);
const manifestPath = resolve(process.env.MANIFEST_PATH ?? defaultManifest);
const mongoUri = process.env.MONGO_URI ?? 'mongodb://localhost:27017';
const manifestDirectory = dirname(manifestPath);
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const client = new MongoClient(mongoUri);

try {
	await client.connect();
	const results = [];

	for (const tenant of manifest) {
		const database = client.db(tenant.database_name);
		await database.dropDatabase();
		const result = await seedMongoDatabase(database, {
			configPath: fixturePath(manifestDirectory, tenant.config_path),
			logsPath: fixturePath(manifestDirectory, tenant.logs_path)
		});
		results.push({ slug: tenant.slug, database: tenant.database_name, ...result });
	}

	console.log(JSON.stringify(results, null, 2));
} finally {
	await client.close();
}

function fixturePath(base, path) {
	return isAbsolute(path) ? path : join(base, path);
}
