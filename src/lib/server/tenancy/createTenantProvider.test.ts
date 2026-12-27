import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const temporaryDirectories: string[] = [];

function writeTenantCatalog(value: unknown): string {
	const directory = mkdtempSync(join(tmpdir(), 'modmail-provider-'));
	temporaryDirectories.push(directory);
	const path = join(directory, 'tenants.json');
	writeFileSync(path, JSON.stringify(value));
	return path;
}

async function loadCreateTenantProvider(options: {
	building: boolean;
	env?: Record<string, string | undefined>;
}) {
	vi.resetModules();
	vi.doMock('$app/env', () => ({
		building: options.building
	}));
	vi.doMock('$app/env/private', () => ({
		LOG_LEVEL: undefined,
		NODE_ENV: undefined,
		TENANT_JSON: undefined,
		MONGODB_URI: undefined,
		GUILD_ID: undefined,
		BOT_ID: undefined,
		TENANT_POSTGRES_URI: undefined,
		TENANT_SQLITE_PATH: undefined,
		TENANT_MONGO_CATALOG_URI: undefined,
		...(options.env ?? {})
	}));

	return import('./createTenantProvider');
}

afterEach(() => {
	vi.doUnmock('$app/env');
	vi.doUnmock('$app/env/private');
	vi.resetModules();
	for (const directory of temporaryDirectories.splice(0)) {
		rmSync(directory, { recursive: true, force: true });
	}
});

describe('createTenantProvider build-time safety', () => {
	it('does not throw when imported during build with empty env', async () => {
		const mod = await loadCreateTenantProvider({ building: true, env: {} });
		expect(mod.tenantProvider).toBeDefined();
		expect(mod.getTenantProvider).toBeTypeOf('function');
	});

	it('throws when getTenantProvider or tenantProvider methods are called during build', async () => {
		const { getTenantProvider, tenantProvider } = await loadCreateTenantProvider({
			building: true,
			env: {}
		});

		expect(() => getTenantProvider()).toThrow(
			'TenantProvider cannot be initialized during build'
		);
		expect(() => tenantProvider.list()).toThrow(
			'TenantProvider cannot be initialized during build'
		);
	});

	it('resolves close cleanly during build without initializing', async () => {
		const { tenantProvider } = await loadCreateTenantProvider({ building: true, env: {} });

		await expect(tenantProvider.close()).resolves.toBeUndefined();
	});

	it('lazily initializes and returns the default tenant at runtime', async () => {
		const { tenantProvider } = await loadCreateTenantProvider({
			building: false,
			env: {
				MONGODB_URI: 'mongodb://localhost:27017/modmail',
				GUILD_ID: 'guild-1',
				BOT_ID: 'bot-1'
			}
		});

		const tenants = await tenantProvider.list();
		expect(tenants).toHaveLength(1);
		expect(tenants[0]).toMatchObject({
			id: 'default',
			slug: 'default',
			connectionUri: 'mongodb://localhost:27017/modmail',
			guildId: 'guild-1',
			botId: 'bot-1',
			threadCollectionName: 'logs'
		});

		await tenantProvider.close();
	});

	it('loads a JSON tenant catalog when TENANT_JSON is set', async () => {
		const catalogPath = writeTenantCatalog([
			{
				id: 'tenant-json-1',
				slug: 'acme',
				connection_uri: 'mongodb://localhost:27017/acme',
				guild_id: 'guild-acme',
				bot_id: 'bot-acme'
			}
		]);

		const { tenantProvider } = await loadCreateTenantProvider({
			building: false,
			env: {
				TENANT_JSON: catalogPath
			}
		});

		const tenants = await tenantProvider.list();
		expect(tenants).toEqual([
			{
				id: 'tenant-json-1',
				slug: 'acme',
				connectionUri: 'mongodb://localhost:27017/acme',
				guildId: 'guild-acme',
				botId: 'bot-acme',
				threadCollectionName: 'logs'
			}
		]);

		await tenantProvider.close();
	});

	it.each(['TENANT_POSTGRES_URI', 'TENANT_SQLITE_PATH', 'TENANT_MONGO_CATALOG_URI'] as const)(
		'rejects unimplemented catalog variable %s',
		async (variable) => {
			const { createTenantProvider } = await loadCreateTenantProvider({
				building: false,
				env: {
					[variable]: 'configured-value'
				}
			});

			expect(() => createTenantProvider()).toThrow(
				`Tenant catalog is not implemented: ${variable}`
			);
		}
	);

	it('rejects multiple configured tenant catalogs', async () => {
		const { createTenantProvider: createWithJsonAndPostgres } = await loadCreateTenantProvider({
			building: false,
			env: {
				TENANT_JSON: '/tmp/tenants.json',
				TENANT_POSTGRES_URI: 'postgres://localhost/tenants'
			}
		});

		expect(() => createWithJsonAndPostgres()).toThrow(
			'Multiple tenant catalogs configured: TENANT_JSON, TENANT_POSTGRES_URI'
		);

		const { createTenantProvider: createWithTwoUnsupported } = await loadCreateTenantProvider({
			building: false,
			env: {
				TENANT_POSTGRES_URI: 'postgres://localhost/tenants',
				TENANT_SQLITE_PATH: '/tmp/tenants.db'
			}
		});

		expect(() => createWithTwoUnsupported()).toThrow(
			'Multiple tenant catalogs configured: TENANT_POSTGRES_URI, TENANT_SQLITE_PATH'
		);
	});
});
