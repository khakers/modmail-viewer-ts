import { building } from '$app/env';
import { env } from '$env/dynamic/private';
import { DefaultTenantProvider } from './defaultTenantProvider';
import { MongoTenantConnectionManager } from './mongoTenantConnectionManager';
import { JsonTenantCatalog } from './sources/jsonTenantCatalog';
import { SingleTenantCatalog } from './sources/singleTenantCatalog';
import type { TenantProvider } from './tenantProvider';

export function createTenantProvider(): TenantProvider {
	const unsupportedCatalogVariables = [
		'TENANT_POSTGRES_URI',
		'TENANT_SQLITE_PATH',
		'TENANT_MONGO_CATALOG_URI'
	] as const;

	// @migration-task Rewrite dynamic env lookup manually.
	const configuredUnsupportedCatalogs = unsupportedCatalogVariables.filter(
		(variable) => env[variable]
	);

	if (env.TENANT_JSON && configuredUnsupportedCatalogs.length > 0) {
		throw new Error(
			`Multiple tenant catalogs configured: TENANT_JSON, ${configuredUnsupportedCatalogs.join(', ')}`
		);
	}
	if (configuredUnsupportedCatalogs.length > 1) {
		throw new Error(
			`Multiple tenant catalogs configured: ${configuredUnsupportedCatalogs.join(', ')}`
		);
	}

	if (configuredUnsupportedCatalogs.length > 0) {
		throw new Error(`Tenant catalog is not implemented: ${configuredUnsupportedCatalogs[0]}`);
	}

	const catalog = env.TENANT_JSON
		? JsonTenantCatalog.fromFile(env.TENANT_JSON)
		: new SingleTenantCatalog({
				connectionUri: env.MONGODB_URI,
				guildId: env.GUILD_ID,
				botId: env.BOT_ID
			});

	return new DefaultTenantProvider(catalog, new MongoTenantConnectionManager());
}

let instance: TenantProvider | undefined;

export function getTenantProvider(): TenantProvider {
	if (building) {
		throw new Error('TenantProvider cannot be initialized during build');
	}
	return (instance ??= createTenantProvider());
}

export const tenantProvider: TenantProvider = {
	getBySlug: (slug) => getTenantProvider().getBySlug(slug),
	getById: (id) => getTenantProvider().getById(id),
	list: () => getTenantProvider().list(),
	listByGuildIds: (guildIds) => getTenantProvider().listByGuildIds(guildIds),
	getClient: (tenant) => getTenantProvider().getClient(tenant),
	getDatabase: (tenant) => getTenantProvider().getDatabase(tenant),
	close: async () => {
		if (!instance) return;
		const current = instance;
		instance = undefined;
		await current.close();
	}
};
