import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { logger } from '#lib/logger.ts';
import { JsonTenantCatalog } from './sources/jsonTenantCatalog';
import { SingleTenantCatalog } from './sources/singleTenantCatalog';

const baseTenant = {
	id: 'tenant-1',
	slug: 'alpha',
	connection_uri: 'mongodb://localhost:27017/alpha',
	guild_id: 'guild-1',
	bot_id: 'bot-1'
};

const temporaryDirectories: string[] = [];

function catalogFromRaw(contents: string) {
	const directory = mkdtempSync(join(tmpdir(), 'modmail-tenant-'));
	temporaryDirectories.push(directory);
	const path = join(directory, 'tenants.json');
	writeFileSync(path, contents);
	return JsonTenantCatalog.fromFile(path);
}

function catalogFromJson(value: unknown) {
	return catalogFromRaw(JSON.stringify(value));
}

afterEach(() => {
	vi.restoreAllMocks();
	for (const directory of temporaryDirectories.splice(0)) {
		rmSync(directory, { recursive: true, force: true });
	}
});

describe('JsonTenantCatalog', () => {
	it('normalizes snake_case input and applies the logs collection default', async () => {
		const catalog = catalogFromJson([baseTenant]);

		expect(await catalog.getBySlug('alpha')).toEqual({
			id: 'tenant-1',
			slug: 'alpha',
			connectionUri: 'mongodb://localhost:27017/alpha',
			guildId: 'guild-1',
			botId: 'bot-1',
			threadCollectionName: 'logs'
		});
	});

	it('accepts camelCase input and returns only tenants from requested guilds', async () => {
		const catalog = catalogFromJson([
			{
				id: 'tenant-1',
				slug: 'alpha',
				connectionUri: 'mongodb://localhost:27017/alpha',
				guildId: 'guild-1',
				botId: 'bot-1',
				threadCollectionName: 'threads'
			},
			{ ...baseTenant, id: 'tenant-2', slug: 'beta', guild_id: 'guild-2' }
		]);

		expect(await catalog.listByGuildIds([])).toEqual([]);
		expect((await catalog.listByGuildIds(['guild-2'])).map((tenant) => tenant.slug)).toEqual([
			'beta'
		]);
		expect(await catalog.getById('unknown')).toBeUndefined();
		expect((await catalog.list()).map((tenant) => tenant.slug)).toEqual(['alpha', 'beta']);
	});

	it('rejects duplicate IDs, duplicate slugs, conflicting field names, malformed JSON, and missing fields', () => {
		expect(() => catalogFromJson([baseTenant, { ...baseTenant, slug: 'beta' }])).toThrow(
			'Duplicate tenant ID'
		);
		expect(() => catalogFromJson([baseTenant, { ...baseTenant, id: 'tenant-2' }])).toThrow(
			'Duplicate tenant slug'
		);
		expect(() =>
			catalogFromJson([{ ...baseTenant, connectionUri: 'mongodb://localhost:27017/other' }])
		).toThrow('Conflicting tenant fields: connectionUri');
		expect(() =>
			catalogFromJson([{ ...baseTenant, bot_id: undefined, botId: undefined }])
		).toThrow('missing required connection or identity fields');
		expect(() => catalogFromRaw('{ invalid json')).toThrow();
		expect(() => catalogFromRaw('{"id":"tenant-1"}')).toThrow();
	});

	it('does not log MongoDB connection credentials when loading from file', () => {
		const traceSpy = vi.spyOn(logger, 'trace');

		catalogFromJson([
			{
				...baseTenant,
				connection_uri: 'mongodb://secret-user:secret-pass@db.example/alpha'
			},
			{
				id: 'tenant-2',
				slug: 'beta',
				connectionUri: 'mongodb://secret-user:secret-pass@db.example/beta',
				guild_id: 'guild-2',
				bot_id: 'bot-2'
			}
		]);

		expect(JSON.stringify(traceSpy.mock.calls)).not.toContain('secret-pass');
	});

	it('rejects empty IDs, empty slugs, and empty conflicting alias fields', () => {
		expect(() => catalogFromJson([{ ...baseTenant, id: '' }])).toThrow();
		expect(() => catalogFromJson([{ ...baseTenant, slug: '' }])).toThrow();
		expect(() =>
			catalogFromJson([
				{
					...baseTenant,
					thread_collection_name: 'custom',
					threadCollectionName: ''
				}
			])
		).toThrow();
	});
});

describe('SingleTenantCatalog', () => {
	const options = {
		connectionUri: 'mongodb://localhost:27017/modmail',
		guildId: 'guild-1',
		botId: 'bot-1'
	};

	it('uses the canonical default tenant identity and logs collection', async () => {
		const catalog = new SingleTenantCatalog(options);

		expect(await catalog.getBySlug('default')).toMatchObject({
			id: 'default',
			slug: 'default',
			threadCollectionName: 'logs'
		});
		expect(await catalog.getBySlug('')).toBeUndefined();
		expect(await catalog.listByGuildIds([])).toEqual([]);
	});

	it.each([
		['connectionUri', { ...options, connectionUri: undefined }],
		['guildId', { ...options, guildId: undefined }],
		['botId', { ...options, botId: undefined }]
	])('rejects missing %s', (_field, invalidOptions) => {
		expect(() => new SingleTenantCatalog(invalidOptions)).toThrow();
	});
});
