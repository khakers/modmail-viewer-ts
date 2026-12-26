import type { TenantCatalog } from '../tenantCatalog';
import type { TenantDefinition } from "../types";

export interface SingleTenantCatalogOptions {
    connectionUri?: string;
    guildId?: string;
    botId?: string;
    databaseName?: string;
    threadCollectionName?: string;
}

export class SingleTenantCatalog implements TenantCatalog {
    private readonly tenant: TenantDefinition;

    constructor(options: SingleTenantCatalogOptions) {
        if (!options.connectionUri) throw new Error('MONGODB_URI is not set');
        if (!options.guildId) throw new Error('GUILD_ID is not set');
        if (!options.botId) throw new Error('BOT_ID is not set');

        this.tenant = {
            id: 'default',
            slug: 'default',
            guildId: options.guildId,
            botId: options.botId,
            connectionUri: options.connectionUri,
            databaseName: options.databaseName,
            threadCollectionName: options.threadCollectionName ?? 'logs'
        };
    }

    async getBySlug(slug: string) {
        return slug === this.tenant.slug ? this.tenant : undefined;
    }

    async getById(id: string) {
        return id === this.tenant.id ? this.tenant : undefined;
    }

    async list() {
        return [this.tenant] as const;
    }

    async listByGuildIds(guildIds: readonly string[]) {
        return guildIds.includes(this.tenant.guildId) ? [this.tenant] : [];
    }

    async close() {}
}