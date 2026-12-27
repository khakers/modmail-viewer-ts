import type { TenantDefinition, TenantPermissionLevel } from './types';
import { getModmailPermissions, getUserPermissionLevel } from '#lib/server/modmail/permissions.ts';
import { Cacheable } from 'cacheable';
import { coalesceAsync } from '#lib/server/coaleseAsync.ts';
import { sha256HashString } from '#lib/server/hash.ts';
import { tenantProvider } from './createTenantProvider';
import type { TenantProvider } from './tenantProvider';

export interface TenantAuthorizationOptions {
	isGuildAdmin?: boolean;
}

export interface TenantAuthorizationService {
	authorize(
		tenant: TenantDefinition,
		discordUserId: string,
		discordRoles: readonly string[],
		options?: TenantAuthorizationOptions
	): Promise<TenantPermissionLevel>;
}

export class DefaultTenantAuthorizationService implements TenantAuthorizationService {
	private readonly cache = new Cacheable({ namespace: 'tenancy' });

	constructor(private readonly provider: TenantProvider) {}

	async authorize(
		tenant: TenantDefinition,
		discordUserId: string,
		discordRoles: readonly string[],
		options?: TenantAuthorizationOptions
	): Promise<TenantPermissionLevel> {
		const key = `levelPermissions::${sha256HashString(`${tenant.id}:${tenant.botId}`)}`;
		let permissionMap = await this.cache.get<Parameters<typeof getUserPermissionLevel>[0]>(key);

		if (permissionMap === undefined) {
			permissionMap = await coalesceAsync(`tenancy::${key}`, async () => {
				const database = await this.provider.getDatabase(tenant);
				const loaded = await getModmailPermissions(database, tenant.botId);
				await this.cache.set(key, loaded, '5m');
				return loaded;
			});
		}

		const level = getUserPermissionLevel(permissionMap, discordUserId, [...discordRoles], {
			isGuildAdmin: options?.isGuildAdmin
		});

		switch (level) {
			case 'OWNER':
			case 'MODERATOR':
			case 'ADMINISTRATOR':
			case 'SUPPORTER':
				return level;
			default:
				return undefined;
		}
	}
}

export const tenantAuthorizationService = new DefaultTenantAuthorizationService(tenantProvider);
