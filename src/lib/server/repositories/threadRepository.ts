import type { Filter } from 'mongodb';
import type { ModmailThread } from '$lib/modmail';
import type { TenantDefinition } from '$lib/server/tenancy/types';

export interface ThreadListParams {
	filter?: Filter<ModmailThread>;
	page: number;
	pageSize: number;
}

export interface ThreadPage {
	threads: ModmailThread[];
	threadCount: number;
}

export interface ThreadRepository {
	findById(
		tenant: TenantDefinition,
		threadId: string
	): Promise<ModmailThread | null>;

	list(
		tenant: TenantDefinition,
		params: ThreadListParams
	): Promise<ThreadPage>;

	findForUser(
		tenant: TenantDefinition,
		userId: string
	): Promise<ModmailThread[]>;

	findRelatedUsers(
		tenant: TenantDefinition,
		userId: string
	): Promise<string[]>;
}