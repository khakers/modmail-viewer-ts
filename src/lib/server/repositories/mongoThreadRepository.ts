import type { ModmailThread } from "$lib/modmail";
import type { TenantProvider } from "../tenancy/tenantProvider";
import type { TenantDefinition } from "../tenancy/types";
import type { ThreadListParams, ThreadPage, ThreadRepository } from "./threadRepository";

export class MongoThreadRepository implements ThreadRepository {
	constructor(private readonly provider: TenantProvider) {}
    list(tenant: TenantDefinition, params: ThreadListParams): Promise<ThreadPage> {
        throw new Error("Method not implemented.");
    }
    findForUser(tenant: TenantDefinition, userId: string): Promise<ModmailThread[]> {
        throw new Error("Method not implemented.");
    }
    findRelatedUsers(tenant: TenantDefinition, userId: string): Promise<string[]> {
        throw new Error("Method not implemented.");
    }

	async findById(tenant: TenantDefinition, threadId: string) {
		const db = await this.provider.getDatabase(tenant);

		return db
			.collection<ModmailThread>(
				tenant.threadCollectionName || 'logs'
			)
			.findOne({ _id: threadId });
	}
}