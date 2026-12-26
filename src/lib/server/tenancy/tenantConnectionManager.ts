import type { Db, MongoClient } from 'mongodb';
import type { TenantDefinition } from './types';

export interface TenantConnectionManager {
	getClient(tenant: TenantDefinition): Promise<MongoClient>;
	getDatabase(tenant: TenantDefinition): Promise<Db>;
	close(): Promise<void>;
}
