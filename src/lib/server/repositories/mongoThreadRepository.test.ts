import { describe, expect, it, vi } from 'vitest';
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

function repositoryFor(
	options: {
		countResult?: number;
		findResults?: Partial<ThreadRecord>[];
		findOneResult?: ThreadRecord | null;
	} = {}
) {
	const cursor = {
		sort: vi.fn(),
		skip: vi.fn(),
		limit: vi.fn(),
		project: vi.fn(),
		toArray: vi.fn().mockResolvedValue(options.findResults ?? [])
	};
	cursor.sort.mockReturnValue(cursor);
	cursor.skip.mockReturnValue(cursor);
	cursor.limit.mockReturnValue(cursor);
	cursor.project.mockReturnValue(cursor);

	const collection = {
		countDocuments: vi.fn().mockResolvedValue(options.countResult ?? 0),
		find: vi.fn().mockReturnValue(cursor),
		findOne: vi.fn().mockResolvedValue(options.findOneResult ?? null)
	};

	const database = {
		collection: vi.fn().mockReturnValue(collection)
	};

	const provider = {
		getDatabase: vi.fn().mockResolvedValue(database)
	} as unknown as TenantProvider;

	return {
		repository: new MongoThreadRepository(provider),
		database,
		collection,
		cursor
	};
}

describe('MongoThreadRepository', () => {
	it('lists filtered threads with expected query, sort, pagination, and count', async () => {
		const matched = [thread('2')];
		const setup = repositoryFor({ countResult: 5, findResults: matched });

		const result = await setup.repository.list(tenant, {
			filter: { open: true },
			page: 2,
			pageSize: 2
		});

		expect(setup.database.collection).toHaveBeenCalledWith('custom-threads');
		expect(setup.collection.countDocuments).toHaveBeenCalledWith({ open: true });
		expect(setup.collection.find).toHaveBeenCalledWith({ open: true });
		expect(setup.cursor.sort).toHaveBeenCalledWith({
			created_at: -1,
			'messages.timestamp': -1,
			closed_at: -1
		});
		expect(setup.cursor.skip).toHaveBeenCalledWith(2);
		expect(setup.cursor.limit).toHaveBeenCalledWith(2);
		expect(result).toEqual({ threads: matched, threadCount: 5 });
	});

	it('falls back to the logs collection and an empty filter when omitted', async () => {
		const setup = repositoryFor({ countResult: 0, findResults: [] });

		const result = await setup.repository.list(
			{ ...tenant, threadCollectionName: '' },
			{ page: 1, pageSize: 20 }
		);

		expect(setup.database.collection).toHaveBeenCalledWith('logs');
		expect(setup.collection.countDocuments).toHaveBeenCalledWith({});
		expect(setup.collection.find).toHaveBeenCalledWith({});
		expect(setup.cursor.skip).toHaveBeenCalledWith(0);
		expect(setup.cursor.limit).toHaveBeenCalledWith(20);
		expect(result).toEqual({ threads: [], threadCount: 0 });
	});

	it('counts threads with an optional filter', async () => {
		const setup = repositoryFor({ countResult: 7 });

		expect(await setup.repository.count(tenant, { open: true })).toBe(7);
		expect(setup.collection.countDocuments).toHaveBeenCalledWith({ open: true });

		expect(await setup.repository.count(tenant)).toBe(7);
		expect(setup.collection.countDocuments).toHaveBeenCalledWith({});
	});

	it('finds a thread by ID or returns null', async () => {
		const existing = thread('1');
		const foundSetup = repositoryFor({ findOneResult: existing });
		expect(await foundSetup.repository.findById(tenant, '1')).toBe(existing);
		expect(foundSetup.collection.findOne).toHaveBeenCalledWith({ _id: '1' });

		const missingSetup = repositoryFor({ findOneResult: null });
		expect(await missingSetup.repository.findById(tenant, 'missing')).toBeNull();
		expect(missingSetup.collection.findOne).toHaveBeenCalledWith({ _id: 'missing' });
	});

	it('finds threads for a user with expected $or filter and descending sort', async () => {
		const matched = [thread('3'), thread('2')];
		const setup = repositoryFor({ findResults: matched });

		const result = await setup.repository.findForUser(tenant, 'target');

		expect(setup.collection.find).toHaveBeenCalledWith({
			$or: [{ 'recipient.id': 'target' }, { 'creator.id': 'target' }]
		});
		expect(setup.cursor.sort).toHaveBeenCalledWith({ created_at: -1 });
		expect(result).toBe(matched);
	});

	it('projects, deduplicates, and excludes the target user in findRelatedUsers', async () => {
		const setup = repositoryFor({
			findResults: [
				{
					recipient: { id: 'target' } as ModmailThread['recipient'],
					creator: { id: 'other-1' } as ModmailThread['creator']
				},
				{
					recipient: { id: 'other-2' } as ModmailThread['recipient'],
					creator: { id: 'target' } as ModmailThread['creator']
				},
				{
					recipient: { id: 'target' } as ModmailThread['recipient'],
					creator: { id: 'other-1' } as ModmailThread['creator']
				},
				{
					recipient: undefined,
					creator: { id: 'other-3' } as ModmailThread['creator']
				},
				{
					recipient: { id: 'other-4' } as ModmailThread['recipient'],
					creator: undefined
				}
			]
		});

		const result = await setup.repository.findRelatedUsers(tenant, 'target');

		expect(setup.collection.find).toHaveBeenCalledWith({
			$or: [{ 'recipient.id': 'target' }, { 'creator.id': 'target' }]
		});
		expect(setup.cursor.project).toHaveBeenCalledWith({ recipient: 1, creator: 1 });
		expect(result).toEqual(['other-1', 'other-2', 'other-3', 'other-4']);
	});
});
