import type { TenantDefinition, TenantPermissionLevel } from './types';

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