import type { Collection, Filter } from 'mongodb';
import type { ModmailThread } from '$lib/modmail';
import { tenantProvider } from '../tenancy/createTenantProvider';
import type { TenantProvider } from '../tenancy/tenantProvider';
import type { TenantDefinition } from '../tenancy/types';
import type { ThreadListParams, ThreadPage, ThreadRepository } from './threadRepository';

export class MongoThreadRepository implements ThreadRepository {
	constructor(private readonly provider: TenantProvider) {}

	private async collection(tenant: TenantDefinition): Promise<Collection<ModmailThread>> {
		const db = await this.provider.getDatabase(tenant);
		return db.collection<ModmailThread>(tenant.threadCollectionName || 'logs');
	}

	async count(tenant: TenantDefinition, filter: Filter<ModmailThread> = {}) {
		return (await this.collection(tenant)).countDocuments(filter);
	}

	async list(tenant: TenantDefinition, params: ThreadListParams) {
		const threads = await this.collection(tenant);
		const filter = params.filter ?? {};
		const [threadCount, values] = await Promise.all([
			threads.countDocuments(filter),
			threads
				.find(filter)
				.sort({ created_at: -1, 'messages.timestamp': -1, closed_at: -1 })
				.skip((params.page - 1) * params.pageSize)
				.limit(params.pageSize)
				.toArray()
		]);

		return { threads: values, threadCount } satisfies ThreadPage;
	}

	async findForUser(tenant: TenantDefinition, userId: string) {
		const threads = await this.collection(tenant);
		return (await threads
			.find({
				$or: [{ 'recipient.id': userId }, { 'creator.id': userId }]
			})
			.sort({ created_at: -1 })
			.toArray()) as ModmailThread[];
	}

	async findRelatedUsers(tenant: TenantDefinition, userId: string) {
		const collection = await this.collection(tenant);
		const threads = await collection
			.find({
				$or: [{ 'recipient.id': userId }, { 'creator.id': userId }]
			})
			.project({ recipient: 1, creator: 1 })
			.toArray();
		const userIds = new Set<string>();

		for (const thread of threads) {
			if (thread.recipient?.id && thread.recipient.id !== userId) {
				userIds.add(thread.recipient.id);
			}
			if (thread.creator?.id && thread.creator.id !== userId) {
				userIds.add(thread.creator.id);
			}
		}

		return [...userIds];
	}

	async findById(tenant: TenantDefinition, threadId: string) {
		return (await this.collection(tenant)).findOne({ _id: threadId });
	}
}

export const threadRepository = new MongoThreadRepository(tenantProvider);
