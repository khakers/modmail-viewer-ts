import type { TenantCatalog } from "../TenantCatalog";
import type { TenantDefinition } from "../types";

class SingleTenantCatalog implements TenantCatalog {
    getBySlug(slug: string): Promise<TenantDefinition | undefined> {
        throw new Error("Method not implemented.");
    }
    getById(id: string): Promise<TenantDefinition | undefined> {
        throw new Error("Method not implemented.");
    }
    list(): Promise<readonly TenantDefinition[]> {
        throw new Error("Method not implemented.");
    }
    listByGuildIds(guildIds: readonly string[]): Promise<readonly TenantDefinition[]> {
        throw new Error("Method not implemented.");
    }
	// Produces one TenantDefinition from MONGODB_URI,
	// GUILD_ID, BOT_ID, etc.
}