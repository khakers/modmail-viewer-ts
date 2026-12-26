import type { TenantDefinition } from './types';

export interface TenantCatalog {
	getBySlug(slug: string): Promise<TenantDefinition | undefined>;
	getById(id: string): Promise<TenantDefinition | undefined>;

	list(): Promise<readonly TenantDefinition[]>;
	listByGuildIds(guildIds: readonly string[]): Promise<readonly TenantDefinition[]>;
	close(): Promise<void>;
}
