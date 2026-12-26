import { describe, expect, it } from 'vitest';
import type { TenantProvider } from './tenantProvider';
import { TenantResolver } from './tenantResolver';
import type { TenantDefinition } from './types';

const tenant = (suffix: string): TenantDefinition => ({
	id: suffix,
	slug: suffix,
	guildId: `guild-${suffix}`,
	botId: `bot-${suffix}`,
	threadCollectionName: 'logs'
});

describe('TenantResolver', () => {
	it('selects the first authorized default tenant instead of the first guild match', async () => {
		const first = tenant('first');
		const second = tenant('second');
		const provider = {
			listByGuildIds: async () => [first, second]
		} as unknown as TenantProvider;

		const resolved = await new TenantResolver(provider).resolve(
			undefined,
			['guild-first', 'guild-second'],
			async (candidate) => candidate.id === second.id
		);

		expect(resolved).toBe(second);
	});

	it('returns an explicit slug without applying default selection authorization', async () => {
		const selected = tenant('selected');
		const provider = {
			getBySlug: async () => selected,
			listByGuildIds: async () => []
		} as unknown as TenantProvider;

		expect(await new TenantResolver(provider).resolve('selected', [], async () => false)).toBe(
			selected
		);
	});
});
