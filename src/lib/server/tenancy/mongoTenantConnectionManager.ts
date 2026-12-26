import { MongoClient, type Db } from 'mongodb';
import type { TenantConnectionManager } from './tenantConnectionManager';
import type { TenantDefinition } from './types';

export class MongoTenantConnectionManager implements TenantConnectionManager {
	private readonly clients = new Map<string, MongoClient>();

	async getClient(tenant: TenantDefinition): Promise<MongoClient> {
		const existing = this.clients.get(tenant.id);
		if (existing) {
			return existing;
		}

		if (!tenant.connectionUri) {
			throw new Error(`Tenant "${tenant.slug}" has no MongoDB connection URI`);
		}

		const client = new MongoClient(tenant.connectionUri);
		this.clients.set(tenant.id, client);
		return client;
	}

	async getDatabase(tenant: TenantDefinition): Promise<Db> {
		const client = await this.getClient(tenant);
		return client.db(tenant.databaseName);
	}

	async close(): Promise<void> {
		const clients = [...this.clients.values()];
		try {
			await Promise.allSettled(clients.map((client) => client.close()));
		} finally {
			this.clients.clear();
		}
	}
}
