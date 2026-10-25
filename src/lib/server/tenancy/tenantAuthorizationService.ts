import type { TenantDefinition, TenantPermissionLevel } from './types';
import { getModmailPermissions, getUserPermissionLevel } from '$lib/server/modmail/permissions';
import { Cacheable } from 'cacheable';
import { coalesceAsync } from '$lib/server/coaleseAsync';
import { sha256HashString } from '$lib/server/hash';
import type { TenantProvider } from './tenantProvider';

export interface TenantAuthorizationService {
	getPermissionLevel(
		tenant: TenantDefinition,
		discordUserId: string,
		discordRoles: readonly string[]
	): Promise<TenantPermissionLevel>;

	authorize(
		tenant: TenantDefinition,
		discordUserId: string,
		discordRoles: readonly string[]
	): Promise<TenantPermissionLevel>;
}

export class DefaultTenantAuthorizationService implements TenantAuthorizationService {
	private readonly cache = new Cacheable({ namespace: 'tenancy' });

	constructor(private readonly provider: TenantProvider) {}

	async getPermissionLevel(
		tenant: TenantDefinition,
		discordUserId: string,
		discordRoles: readonly string[]
	): Promise<TenantPermissionLevel> {
		const key = `levelPermissions::${sha256HashString(tenant.slug + tenant.botId)}`;
		let permissionMap = await this.cache.get<Parameters<typeof getUserPermissionLevel>[0]>(key);

		if (permissionMap === undefined) {
			permissionMap = await coalesceAsync(`tenancy::${key}`, async () => {
				const database = await this.provider.getDatabase(tenant);
				const loaded = await getModmailPermissions(database, tenant.botId);
				await this.cache.set(key, loaded, '5m');
				return loaded;
			});
		}

		const level = getUserPermissionLevel(
			permissionMap,
			discordUserId,
			[...discordRoles]
		);

		switch (level) {
			case 'OWNER':
			case 'MODERATOR':
			case 'SUPPORTER':
				return level;
			case 'ADMINISTRATOR':
				return 'ADMIN';
			default:
				return undefined;
		}
	}

	authorize(
		tenant: TenantDefinition,
		discordUserId: string,
		discordRoles: readonly string[]
	) {
		return this.getPermissionLevel(tenant, discordUserId, discordRoles);
	}
}