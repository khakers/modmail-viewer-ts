import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { MongoDBContainer } from '@testcontainers/mongodb';
import dotenv from 'dotenv';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const environmentFile = resolve(repositoryRoot, process.env.DEV_ENV_FILE ?? '.env.development');

if (existsSync(environmentFile)) dotenv.config({ path: environmentFile });

if (process.env.DATABASE_URL) {
	const databasePath = process.env.DATABASE_URL.replace(/^file:/, '');
	await mkdir(dirname(resolve(repositoryRoot, databasePath)), { recursive: true });
}

const containerImage = process.env.DEV_MONGO_IMAGE ?? 'mongo:8';
const fixtureDirectory = await mkdtemp(join(tmpdir(), 'modmail-viewer-dev-'));
const tenantFile = join(fixtureDirectory, 'tenant-catalog.json');
let container;

try {
	container = await new MongoDBContainer(containerImage).start();
	const host = resolveContainerHost(container.getHost());
	const mongoAddress = `mongodb://${host}:${container.getMappedPort(27017)}`;
	const adminConnectionString = `${mongoAddress}/?directConnection=true`;
	const catalog = JSON.parse(
		await readFile(
			join(repositoryRoot, 'test/fixtures/multi-tenant/tenant-catalog.json'),
			'utf8'
		)
	);
	const runtimeCatalog = catalog.map((tenant) => ({
		...tenant,
		connection_uri: `${mongoAddress}/${tenant.database_name}?directConnection=true`
	}));

	await writeFile(tenantFile, `${JSON.stringify(runtimeCatalog, null, 2)}\n`);

	const seedProcess = spawn(process.execPath, ['test/seed-multi-tenant.mjs'], {
		cwd: repositoryRoot,
		env: { ...process.env, MONGO_URI: adminConnectionString },
		stdio: 'inherit'
	});
	const seedExitCode = await waitForChild(seedProcess);
	if (seedExitCode !== 0) {
		throw new Error(`Multi-tenant fixture seeding failed with exit code ${seedExitCode}`);
	}

	console.log(`Started ${containerImage} for development with ${runtimeCatalog.length} tenants.`);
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
