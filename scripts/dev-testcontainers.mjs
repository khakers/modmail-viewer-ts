import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { MongoDBContainer } from '@testcontainers/mongodb';
import { MongoClient } from 'mongodb';
import dotenv from 'dotenv';
import { seedMongoDatabase } from '../test/support/seed-mongodb.mjs';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const environmentFile = resolve(repositoryRoot, process.env.DEV_ENV_FILE ?? '.env.development');

if (existsSync(environmentFile)) dotenv.config({ path: environmentFile });

const containerImage = process.env.DEV_MONGO_IMAGE ?? 'mongo:8';
const databaseName = `modmail_dev_${process.pid}_${randomUUID().replaceAll('-', '')}`;
const fixtureDirectory = await mkdtemp(join(tmpdir(), 'modmail-viewer-dev-'));
const tenantFile = join(fixtureDirectory, 'tenants.json');
let container;
let client;

try {
	container = await new MongoDBContainer(containerImage).start();
	const host = resolveContainerHost(container.getHost());
	const mongoAddress = `mongodb://${host}:${container.getMappedPort(27017)}`;
	const adminConnectionString = `${mongoAddress}/?directConnection=true`;
	client = await MongoClient.connect(adminConnectionString);

	const database = client.db(databaseName);
	const seedResult = await seedMongoDatabase(database, {
		configPath: join(repositoryRoot, 'test/example-config.json'),
		logsPath: join(repositoryRoot, 'test/mv-export-logs.json')
	});

	await writeFile(
		tenantFile,
		JSON.stringify(
			[
				{
					id: 'dev',
					slug: 'dev',
					name: 'Development Modmail',
					title: 'Development',
					description: 'Ephemeral Testcontainers development tenant.',
					connection_uri: `${mongoAddress}/${databaseName}?directConnection=true`,
					guild_id: '947288679527886918',
					bot_id: '503283937976778762',
					database_name: databaseName,
					thread_collection_name: 'logs'
				}
			],
			null,
			2
		)
	);

	console.log(
		`Started ${containerImage} for development (${seedResult.configCount} config, ${seedResult.logCount} logs).`
	);
	console.log('Starting Vite. Stop it with Ctrl-C to remove the temporary MongoDB container.');

	const viteArguments = process.argv.slice(2);
	if (viteArguments[0] === '--') viteArguments.shift();

	const child = spawn('pnpm', ['dev', ...viteArguments], {
		cwd: repositoryRoot,
		env: {
			...process.env,
			NODE_ENV: 'development',
			TENANT_JSON: tenantFile
		},
		stdio: 'inherit'
	});

	const exitCode = await waitForChild(child);
	process.exitCode = exitCode;
} finally {
	await client?.close();
	await container?.stop();
	await rm(fixtureDirectory, { recursive: true, force: true });
}

/** @param {string} containerHost */
function resolveContainerHost(containerHost) {
	if (process.env.TESTCONTAINERS_HOST_OVERRIDE) {
		return process.env.TESTCONTAINERS_HOST_OVERRIDE;
	}

	return /^[a-f0-9]{12}$/.test(containerHost) ? 'host.docker.internal' : containerHost;
}

/** @param {import('node:child_process').ChildProcess} child */
function waitForChild(child) {
	return new Promise((resolveExit) => {
		/** @type {NodeJS.Signals | undefined} */
		let forwardedSignal;

		/** @param {NodeJS.Signals} signal */
		const forwardSignal = (signal) => {
			forwardedSignal = signal;
			if (!child.killed) child.kill('SIGTERM');
		};

		process.once('SIGINT', forwardSignal);
		process.once('SIGTERM', forwardSignal);
		child.once('exit', (code, signal) => {
			process.removeListener('SIGINT', forwardSignal);
			process.removeListener('SIGTERM', forwardSignal);
			resolveExit(code ?? (forwardedSignal || signal ? 130 : 1));
		});
	});
}
