import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadCreateTenantProvider(options: {
	building: boolean;
	env?: Record<string, string | undefined>;
}) {
	vi.resetModules();
	vi.doMock('$app/environment', () => ({
		building: options.building
	}));
	vi.doMock('$env/dynamic/private', () => ({
		env: options.env ?? {}
	}));

	return import('./createTenantProvider');
}

afterEach(() => {
	vi.doUnmock('$app/environment');
	vi.doUnmock('$env/dynamic/private');
	vi.resetModules();
});

describe('createTenantProvider build-time safety', () => {
	it('does not throw when imported during build with empty env', async () => {
		const mod = await loadCreateTenantProvider({ building: true, env: {} });
		expect(mod.tenantProvider).toBeDefined();
		expect(mod.getTenantProvider).toBeTypeOf('function');
	});

	it('throws when getTenantProvider or tenantProvider methods are called during build', async () => {
		const { getTenantProvider, tenantProvider } = await loadCreateTenantProvider({
			building: true,
			env: {}
		});

		expect(() => getTenantProvider()).toThrow(
			'TenantProvider cannot be initialized during build'
		);
		expect(() => tenantProvider.list()).toThrow(
			'TenantProvider cannot be initialized during build'
		);
	});

	it('resolves close cleanly during build without initializing', async () => {
		const { tenantProvider } = await loadCreateTenantProvider({ building: true, env: {} });

		await expect(tenantProvider.close()).resolves.toBeUndefined();
	});

	it('lazily initializes and returns the default tenant at runtime', async () => {
		const { tenantProvider } = await loadCreateTenantProvider({
			building: false,
			env: {
				MONGODB_URI: 'mongodb://localhost:27017/modmail',
				GUILD_ID: 'guild-1',
				BOT_ID: 'bot-1'
			}
		});

		const tenants = await tenantProvider.list();
		expect(tenants).toHaveLength(1);
		expect(tenants[0]).toMatchObject({
			id: 'default',
			slug: 'default',
			connectionUri: 'mongodb://localhost:27017/modmail',
			guildId: 'guild-1',
			botId: 'bot-1',
			threadCollectionName: 'logs'
		});

		await tenantProvider.close();
	});
});
