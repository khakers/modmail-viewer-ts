import { env } from '$env/dynamic/private';
import { DefaultTenantProvider } from './defaultTenantProvider';
import { MongoTenantConnectionManager } from './mongoTenantConnectionManager';
import { JsonTenantCatalog } from './sources/jsonTenantCatalog';
import type { TenantProvider } from './tenantProvider';


export function createTenantProvider(): TenantProvider {
	const catalog = env.TENANT_JSON
		? new JsonTenantCatalog(env.TENANT_JSON)
		: new SingleTenantCatalog({
				connectionUri: env.MONGODB_URI,
				guildId: env.GUILD_ID,
				botId: env.BOT_ID
			});

	return new DefaultTenantProvider(
		catalog,
		new MongoTenantConnectionManager()
	);
}

export const tenantProvider = createTenantProvider();