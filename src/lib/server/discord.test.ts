import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadDiscordModule(options: { mockEnabled: boolean; cacheTtl?: string | number }) {
	vi.resetModules();
	vi.doMock('#lib/server/discord-config.ts', () => ({
		discordConfig: {
			apiUrl: 'https://discord.com/api/v10',
			cacheTtl: options.cacheTtl ?? '10m',
			mockEnabled: options.mockEnabled,
			mockStateFile: undefined
		}
	}));

	return import('./discord');
}

afterEach(() => {
	vi.doUnmock('#lib/server/discord-config.ts');
	vi.resetModules();
});

describe('CacheableDiscordApi', () => {
	it('does not coalesce concurrent getGuildUserInfo calls across different guilds', async () => {
		const { CacheableDiscordApi } = await loadDiscordModule({
			mockEnabled: true,
			cacheTtl: '10m'
		});

		const api = CacheableDiscordApi.fromSession({
			uid: '9000000000000102',
			accessToken: 'mock-access-token:9000000000000102',
			accessTokenExpiresAt: new Date(Date.now() + 3_600_000)
		});

		const [acme, short, pixelHarbor] = await Promise.all([
			api.getGuildUserInfo('700000000000000001'),
			api.getGuildUserInfo('700000000000000002'),
			api.getGuildUserInfo('700000000000000004')
		]);

		expect(acme?.roles).toEqual(['700000000000000001-moderator']);
		expect(short?.roles).toEqual(['700000000000000002-supporter']);
		expect(pixelHarbor?.roles).toEqual(['700000000000000004-admin']);
	});

	it('returns undefined when the user is not a member of the requested guild', async () => {
		const { CacheableDiscordApi } = await loadDiscordModule({
			mockEnabled: true,
			cacheTtl: 0
		});

		const api = CacheableDiscordApi.fromSession({
			uid: '9000000000000103',
			accessToken: 'mock-access-token:9000000000000103',
			accessTokenExpiresAt: new Date(Date.now() + 3_600_000)
		});

		await expect(api.getGuildUserInfo('700000000000000005')).resolves.toBeUndefined();
	});

	it('rejects mock access tokens when Discord mock mode is disabled', async () => {
		const { CacheableDiscordApi } = await loadDiscordModule({
			mockEnabled: false,
			cacheTtl: 0
		});

		const api = CacheableDiscordApi.fromSession({
			uid: '9000000000000102',
			accessToken: 'mock-access-token:9000000000000102',
			accessTokenExpiresAt: new Date(Date.now() + 3_600_000)
		});

		await expect(api.getDiscordUser()).rejects.toThrow(
			'Mock Discord access tokens are only valid when Discord mock mode is enabled'
		);
	});
});
