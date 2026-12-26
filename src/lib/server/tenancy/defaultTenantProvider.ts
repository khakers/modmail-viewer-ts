import type { TenantCatalog } from './tenantCatalog';
import type { TenantConnectionManager } from './tenantConnectionManager';
import type { TenantProvider } from './tenantProvider';
import type { TenantDefinition } from './types';

export class DefaultTenantProvider implements TenantProvider {
	constructor(
		private readonly catalog: TenantCatalog,
		private readonly connections: TenantConnectionManager
	) {}

	getBySlug(slug: string) {
		return this.catalog.getBySlug(slug);
	}

	getById(id: string) {
		return this.catalog.getById(id);
	}

	list() {
		return this.catalog.list();
	}

	listByGuildIds(guildIds: readonly string[]) {
		return this.catalog.listByGuildIds(guildIds);
	}

	getClient(tenant: TenantDefinition) {
		return this.connections.getClient(tenant);
	}

	getDatabase(tenant: TenantDefinition) {
		return this.connections.getDatabase(tenant);
	}

	async close() {
		await Promise.all([this.catalog.close(), this.connections.close()]);
	}
}
