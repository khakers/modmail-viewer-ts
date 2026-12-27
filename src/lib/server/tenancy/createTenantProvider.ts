import { building } from '$app/env';
import {
	BOT_ID,
	GUILD_ID,
	MONGODB_URI,
	TENANT_JSON,
	TENANT_MONGO_CATALOG_URI,
	TENANT_POSTGRES_URI,
	TENANT_SQLITE_PATH
} from '$app/env/private';
import { DefaultTenantProvider } from './defaultTenantProvider';
import { MongoTenantConnectionManager } from './mongoTenantConnectionManager';
import { JsonTenantCatalog } from './sources/jsonTenantCatalog';
import { SingleTenantCatalog } from './sources/singleTenantCatalog';
import type { TenantProvider } from './tenantProvider';

export function createTenantProvider(): TenantProvider {
	const unsupportedCatalogVariables = [
		['TENANT_POSTGRES_URI', TENANT_POSTGRES_URI],
		['TENANT_SQLITE_PATH', TENANT_SQLITE_PATH],
		['TENANT_MONGO_CATALOG_URI', TENANT_MONGO_CATALOG_URI]
	] as const;

	const configuredUnsupportedCatalogs = unsupportedCatalogVariables
		.filter(([, value]) => Boolean(value))
		.map(([variable]) => variable);

	if (TENANT_JSON && configuredUnsupportedCatalogs.length > 0) {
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

	const catalog = TENANT_JSON
		? JsonTenantCatalog.fromFile(TENANT_JSON)
		: new SingleTenantCatalog({
				connectionUri: MONGODB_URI,
				guildId: GUILD_ID,
				botId: BOT_ID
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
