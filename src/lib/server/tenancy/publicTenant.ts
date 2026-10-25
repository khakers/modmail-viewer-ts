import type { TenantRecord } from './types';

export type PublicTenant = Omit<TenantRecord, 'botId'>;

export function toPublicTenant(tenant: TenantRecord): PublicTenant {
	const { botId: _botId, ...publicTenant } = tenant;
	return publicTenant;
}