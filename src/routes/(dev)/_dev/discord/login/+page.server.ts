import { fail, redirect, error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { createSession, generateSessionToken, setSessionTokenCookie } from '#lib/server/auth.ts';
import { discordConfig } from '#lib/server/discord-config.ts';

function assertAvailable() {
	if (!import.meta.env.DEV || !discordConfig.mockEnabled) error(404);
}

const getMockState = import.meta.env.DEV
	? async () => {
			assertAvailable();
			return (await import('#lib/server/discord-mock/state.ts')).discordMockState;
		}
	: async () => error(404);

export const load: PageServerLoad = async ({ url }) => {
	assertAvailable();
	const discordMockState = await getMockState();
	await discordMockState.ready;
	return {
		users: await discordMockState.listUsers(),
		selectedUserId: url.searchParams.get('user')
	};
};

export const actions: Actions = {
	default: async (event) => {
		const discordMockState = await getMockState();
		const userId = (await event.request.formData()).get('userId');
		if (typeof userId !== 'string') return fail(400, { message: 'Choose a mock user' });
		const user = await discordMockState.getUser(userId);
		if (!user) return fail(400, { message: 'Unknown mock user' });

		const sessionToken = generateSessionToken();
		const session = await createSession(sessionToken, {
			uid: user.id,
			accessToken: `mock-access-token:${user.id}`,
			accessTokenExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
			refreshToken: `mock-refresh-token:${user.id}`
		});
		setSessionTokenCookie(event, sessionToken, session.expiresAt);
		redirect(303, '/');
	}
};
