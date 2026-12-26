import type { TenantDefinition, TenantRecord } from './types';

export type PublicTenant = Omit<TenantRecord, 'botId' | 'databaseName' | 'threadCollectionName'>;

export function toPublicTenant(tenant: TenantDefinition): PublicTenant {
	const {
		botId: _botId,
		connectionUri: _connectionUri,
		databaseName: _databaseName,
		threadCollectionName: _threadCollectionName,
		...publicTenant
	} = tenant;
	return publicTenant;
}
