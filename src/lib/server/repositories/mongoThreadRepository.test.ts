import type { Filter } from 'mongodb';
import { describe, expect, it } from 'vitest';
import type { ModmailThread } from '$lib/modmail';
import { MongoThreadRepository } from './mongoThreadRepository';
import type { TenantProvider } from '../tenancy/tenantProvider';
import type { TenantDefinition } from '../tenancy/types';

const tenant: TenantDefinition = {
	id: 'tenant-1',
	slug: 'alpha',
	guildId: 'guild-1',
	botId: 'bot-1',
	threadCollectionName: 'custom-threads'
};

type ThreadRecord = Pick<ModmailThread, '_id' | 'created_at' | 'open' | 'recipient' | 'creator'>;

function thread(id: string, overrides: Partial<ThreadRecord> = {}): ThreadRecord {
	return {
		_id: id,
		created_at: `2026-01-0${id}T00:00:00.000Z`,
		open: true,
		recipient: { id: `recipient-${id}` } as ModmailThread['recipient'],
		creator: { id: `creator-${id}` } as ModmailThread['creator'],
		...overrides
	};
}

class MemoryCursor<T extends Record<string, unknown>> {
	constructor(private values: T[]) {}

	sort(sort: Record<string, 1 | -1>) {
		if (sort.created_at) {
			this.values.sort(
				(first, second) =>
					String(first.created_at).localeCompare(String(second.created_at)) *
					sort.created_at
			);
		}
		return this;
	}

	skip(amount: number) {
		this.values = this.values.slice(amount);
		return this;
	}

	limit(amount: number) {
		this.values = this.values.slice(0, amount);
		return this;
	}

	project(projection: Record<string, 0 | 1>) {
		this.values = this.values.map((value) => {
			const projected: Record<string, unknown> = {};
			for (const key of Object.keys(projection)) {
				if (projection[key] === 1 && key in value) projected[key] = value[key];
			}
			return projected as T;
		});
		return this;
	}

	async toArray() {
		return this.values;
	}
}

class MemoryCollection {
	readonly requestedFilters: Filter<ModmailThread>[] = [];

	constructor(private readonly values: ThreadRecord[]) {}

	private matching(filter: Filter<ModmailThread>) {
		if ('$or' in filter && Array.isArray(filter.$or)) {
			return this.values.filter((value) =>
				filter.$or?.some((condition) => {
					const key = Object.keys(condition)[0];
					const expected = condition[key as keyof typeof condition];
					const actual = key === 'recipient.id' ? value.recipient.id : value.creator.id;
					return actual === expected;
				})
			);
		}

		if ('open' in filter) {
			return this.values.filter((value) => value.open === filter.open);
		}

		return [...this.values];
	}

	async countDocuments(filter: Filter<ModmailThread>) {
		this.requestedFilters.push(filter);
		return this.matching(filter).length;
	}

	find(filter: Filter<ModmailThread>) {
		this.requestedFilters.push(filter);
		return new MemoryCursor(this.matching(filter) as Record<string, unknown>[]);
	}

	async findOne(filter: Filter<ModmailThread>) {
		return this.values.find((value) => value._id === filter._id) ?? null;
	}
}

function repositoryFor(values: ThreadRecord[]) {
	const collection = new MemoryCollection(values);
	let requestedCollection = '';
	const database = {
		collection: async (name: string) => {
			requestedCollection = name;
			return collection;
		}
	};
	const provider = {
		getDatabase: async () => database
	} as unknown as TenantProvider;

	return {
		repository: new MongoThreadRepository(provider),
		collection,
		requestedCollection: () => requestedCollection
	};
}

describe('MongoThreadRepository', () => {
	it('lists filtered threads with count and pagination', async () => {
		const setup = repositoryFor([thread('1', { open: false }), thread('2'), thread('3')]);

		const result = await setup.repository.list(tenant, {
			filter: { open: true },
			page: 2,
			pageSize: 1
		});

		expect(setup.requestedCollection()).toBe('custom-threads');
		expect(result.threadCount).toBe(2);
		expect(result.threads.map((value) => value._id)).toEqual(['2']);
	});

	it('returns a thread or null when finding by ID', async () => {
		const setup = repositoryFor([thread('1')]);

		expect((await setup.repository.findById(tenant, '1'))?._id).toBe('1');
		expect(await setup.repository.findById(tenant, 'missing')).toBeNull();
	});

	it('finds a user’s threads and returns unique related users without the requested user', async () => {
		const setup = repositoryFor([
			thread('1', {
				recipient: { id: 'target' } as ModmailThread['recipient'],
				creator: { id: 'other-1' } as ModmailThread['creator']
			}),
			thread('2', {
				recipient: { id: 'other-2' } as ModmailThread['recipient'],
				creator: { id: 'target' } as ModmailThread['creator']
			}),
			thread('3', {
				recipient: { id: 'target' } as ModmailThread['recipient'],
				creator: { id: 'other-1' } as ModmailThread['creator']
			})
		]);

		expect(
			(await setup.repository.findForUser(tenant, 'target')).map((value) => value._id)
		).toEqual(['3', '2', '1']);
		expect(await setup.repository.findRelatedUsers(tenant, 'target')).toEqual([
			'other-1',
			'other-2'
		]);
	});

	it('handles empty repositories and empty user IDs without inventing results', async () => {
		const setup = repositoryFor([]);

		expect(await setup.repository.list(tenant, { page: 1, pageSize: 20 })).toEqual({
			threads: [],
			threadCount: 0
		});
		expect(await setup.repository.findForUser(tenant, '')).toEqual([]);
		expect(await setup.repository.findRelatedUsers(tenant, '')).toEqual([]);
	});
});
