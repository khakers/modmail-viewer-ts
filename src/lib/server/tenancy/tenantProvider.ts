import type { Db, MongoClient } from 'mongodb';
import type { TenantDefinition } from './types';

export interface TenantProvider {
	getBySlug(slug: string): Promise<TenantDefinition | undefined>;
	getById(id: string): Promise<TenantDefinition | undefined>;

	list(): Promise<readonly TenantDefinition[]>;
	listByGuildIds(guildIds: readonly string[]): Promise<readonly TenantDefinition[]>;

	getClient(tenant: TenantDefinition): Promise<MongoClient>;
	getDatabase(tenant: TenantDefinition): Promise<Db>;
	close(): Promise<void>;
}
