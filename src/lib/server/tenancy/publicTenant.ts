import type { TenantDefinition, TenantRecord } from './types';

export type PublicTenant = Omit<TenantRecord, 'botId'>;

export function toPublicTenant(tenant: TenantDefinition): PublicTenant {
	const { botId: _botId, connectionUri: _connectionUri, ...publicTenant } = tenant;
	return publicTenant;
}