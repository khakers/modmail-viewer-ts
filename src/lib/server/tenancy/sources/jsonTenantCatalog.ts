import type { TenantCatalog } from "../TenantCatalog";
import type { TenantDefinition } from "../types";

export class JsonTenantCatalog implements TenantCatalog {
	private readonly bySlug = new Map<string, TenantDefinition>();
	private readonly byId = new Map<string, TenantDefinition>();

	constructor(definitions: readonly TenantDefinition[]) {
		for (const definition of definitions) {
			if (this.bySlug.has(definition.slug)) {
				throw new Error(`Duplicate tenant slug: ${definition.slug}`);
			}

			if (this.byId.has(definition.id)) {
				throw new Error(`Duplicate tenant ID: ${definition.id}`);
			}

			this.bySlug.set(definition.slug, definition);
			this.byId.set(definition.id, definition);
		}
	}

	async getBySlug(slug: string) {
		return this.bySlug.get(slug);
	}

	async getById(id: string) {
		return this.byId.get(id);
	}

	async list() {
		return [...this.bySlug.values()];
	}

	async listByGuildIds(guildIds: readonly string[]) {
		const allowed = new Set(guildIds);

		return [...this.bySlug.values()].filter((tenant) =>
			allowed.has(tenant.guildId)
		);
	}
}