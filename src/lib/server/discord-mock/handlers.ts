import { http, HttpResponse } from 'msw';
import { DEFAULT_DISCORD_API_URL } from '#lib/server/discord-config.ts';
import type { MockDiscordStateStore } from './types';
import { discordMockState } from './state';

function unauthorized() {
	return HttpResponse.json({ message: '401: Unauthorized', code: 0 }, { status: 401 });
}

async function resolveUser(request: Request, store: MockDiscordStateStore) {
	const authorization = request.headers.get('authorization');
	const match = authorization?.match(/^Bearer mock-access-token:(.+)$/);
	if (!match) return undefined;
	return store.getUser(match[1]);
}

function notFound(message: string) {
	return HttpResponse.json({ message, code: 10007 }, { status: 404 });
}

export function createDiscordMockHandlers(store: MockDiscordStateStore) {
	return [
		http.post('https://discord.com/api/oauth2/token/revoke', async ({ request }) => {
			// Arctic sends the token as application/x-www-form-urlencoded. Consume the
			// body so invalid or synthetic local tokens never reach Discord.
			await request.text();
			return new HttpResponse(null, { status: 200 });
		}),

		http.get(`${DEFAULT_DISCORD_API_URL}/users/@me`, async ({ request }) => {
			const user = await resolveUser(request, store);
			return user ? HttpResponse.json(user) : unauthorized();
		}),

		http.get(`${DEFAULT_DISCORD_API_URL}/users/@me/guilds`, async ({ request }) => {
			const user = await resolveUser(request, store);
			if (!user) return unauthorized();
			return HttpResponse.json(await store.listGuildsForUser(user.id));
		}),

		http.get(
			`${DEFAULT_DISCORD_API_URL}/users/@me/guilds/:guildId/member`,
			async ({ request, params }) => {
				const user = await resolveUser(request, store);
				if (!user) return unauthorized();
				const guildId = String(params.guildId);
				const membership = await store.getMembership(user.id, guildId);
				if (!membership) return notFound('Unknown Guild Member');
				return HttpResponse.json({
					user,
					...membership,
					joined_at: membership.joined_at ?? '2025-01-01T00:00:00.000Z',
					deaf: false,
					mute: false
				});
			}
		),

		http.get(
			`${DEFAULT_DISCORD_API_URL}/guilds/:guildId/roles`,
			async ({ request, params }) => {
				const user = await resolveUser(request, store);
				if (!user) return unauthorized();
				const guild = (await store.listGuilds()).find(
					(candidate) => candidate.guild.id === String(params.guildId)
				);
				return guild ? HttpResponse.json(guild.roles) : notFound('Unknown Guild');
			}
		)
	];
}

export const handlers = createDiscordMockHandlers(discordMockState);
