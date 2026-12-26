import type { TenantDefinition, TenantPermissionLevel } from './types';

export interface TenantContext {
	tenant: TenantDefinition;
	permissionLevel: TenantPermissionLevel;
}
