import { MongoClient, type Db } from 'mongodb';
import type { TenantDefinition } from './types';

export class MongoTenantConnectionManager {
	private readonly clients = new Map<string, MongoClient>();
	private readonly clientPromises = new Map<string, Promise<MongoClient>>();

	async getClient(tenant: TenantDefinition): Promise<MongoClient> {
		const existing = this.clients.get(tenant.id);

		if (existing) {
			return existing;
		}

		const pending = this.clientPromises.get(tenant.id);
		if (pending) {
			return pending;
		}

		if (!tenant.connectionUri) {
			throw new Error(`Tenant "${tenant.slug}" has no MongoDB connection URI`);
		}

		const clientPromise = Promise.resolve().then(() => {
			const client = new MongoClient(tenant.connectionUri as string);
			this.clients.set(tenant.id, client);
			return client;
		});
		this.clientPromises.set(tenant.id, clientPromise);

		try {
			return await clientPromise;
		} finally {
			this.clientPromises.delete(tenant.id);
		}
	}

	async getDatabase(tenant: TenantDefinition): Promise<Db> {
		const client = await this.getClient(tenant);
		return client.db(tenant.databaseName);
	}

	async close(): Promise<void> {
		await Promise.allSettled(this.clientPromises.values());
		await Promise.all(
			[...this.clients.values()].map((client) => client.close())
		);

		this.clients.clear();
		this.clientPromises.clear();
	}
}