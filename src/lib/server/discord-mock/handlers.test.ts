import { describe, expect, it } from 'vitest';
import { Discord } from 'arctic';
import { discordMockState } from '../../../../test/support/discord-mock-server';

const token = 'Bearer mock-access-token:9000000000000102';

describe('Discord mock handlers', () => {
	it('resolves the user and only returns their guilds with computed owner and permissions', async () => {
		const userResponse = await fetch('https://discord.com/api/v10/users/@me', {
			headers: { Authorization: token }
		});
		const guildResponse = await fetch('https://discord.com/api/v10/users/@me/guilds', {
			headers: { Authorization: token }
		});
		const guilds = (await guildResponse.json()) as Array<{
			id: string;
			owner: boolean;
			permissions: string;
		}>;

		expect(userResponse.status).toBe(200);
		expect((await userResponse.json()).id).toBe('9000000000000102');
		expect(guilds.map(({ id, owner, permissions }) => ({ id, owner, permissions }))).toEqual([
			{ id: '700000000000000001', owner: false, permissions: '0' },
			{ id: '700000000000000002', owner: false, permissions: '0' },
			{ id: '700000000000000004', owner: false, permissions: '8' }
		]);

		const ownerGuildResponse = await fetch('https://discord.com/api/v10/users/@me/guilds', {
			headers: { Authorization: 'Bearer mock-access-token:9000000000000101' }
		});
		const ownerGuilds = (await ownerGuildResponse.json()) as Array<{
			id: string;
			owner: boolean;
			permissions: string;
		}>;
		expect(ownerGuilds).toEqual([
			expect.objectContaining({ id: '700000000000000001', owner: true, permissions: '0' })
		]);

		const memberGuildResponse = await fetch('https://discord.com/api/v10/users/@me/guilds', {
			headers: { Authorization: 'Bearer mock-access-token:9000000000000103' }
		});
		const memberGuilds = (await memberGuildResponse.json()) as Array<{
			id: string;
			owner: boolean;
			permissions: string;
		}>;
		expect(memberGuilds).toEqual([
			expect.objectContaining({ id: '700000000000000001', owner: false, permissions: '0' })
		]);
	});

	it('reflects membership changes and rejects unknown tokens', async () => {
		await discordMockState.setMembership('9000000000000102', '700000000000000005', {
			roles: ['700000000000000005-supporter']
		});
		const guildResponse = await fetch('https://discord.com/api/v10/users/@me/guilds', {
			headers: { Authorization: token }
		});
		expect(
			(await guildResponse.json()).some(
				(guild: { id: string }) => guild.id === '700000000000000005'
			)
		).toBe(true);

		const unauthorizedResponse = await fetch('https://discord.com/api/v10/users/@me', {
			headers: { Authorization: 'Bearer unknown' }
		});
		expect(unauthorizedResponse.status).toBe(401);
	});

	it('returns 404 for a guild where the user is not a member', async () => {
		const response = await fetch(
			'https://discord.com/api/v10/users/@me/guilds/700000000000000005/member',
			{ headers: { Authorization: 'Bearer mock-access-token:9000000000000103' } }
		);
		expect(response.status).toBe(404);
	});

	it('intercepts token revocation for invalid or synthetic tokens', async () => {
		const discord = new Discord(
			'mock-client',
			'mock-secret',
			'http://localhost:5173/auth/login/discord/callback'
		);

		await expect(discord.revokeToken('invalid-token')).resolves.toBeUndefined();
	});
});
