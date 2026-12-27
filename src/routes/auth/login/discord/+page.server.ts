import { generateState } from 'arctic';
import type { PageServerLoad } from './$types';
import { discord } from '#lib/server/auth.ts';
import { redirect } from '@sveltejs/kit';
import { discordConfig } from '#lib/server/discord-config.ts';

const scopes = ['identify', 'guilds', 'guilds.members.read', 'openid'];

export const load = (async (event) => {
	if (import.meta.env.DEV && discordConfig.mockEnabled) {
		redirect(302, '/_dev/discord/login');
	}

	const state = generateState();

	const url = discord.createAuthorizationURL(state, null, scopes);

	event.cookies.set('discord_oauth_state', state, {
		path: '/',
		httpOnly: true,
		maxAge: 60 * 10,
		sameSite: 'lax'
	});
	redirect(302, url, { external: ['https://discord.com'] });
}) satisfies PageServerLoad;
