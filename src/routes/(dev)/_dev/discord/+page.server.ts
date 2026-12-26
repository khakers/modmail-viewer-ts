import { fail, error } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { discordConfig } from '#lib/server/discord-config.ts';

const userPatch = z.object({
	userId: z.string().min(1),
	username: z.string().min(1).max(32),
	globalName: z.string().max(100)
});

const membershipPatch = z.object({
	userId: z.string().min(1),
	guildId: z.string().min(1),
	roles: z.string().optional().default('')
});

function assertAvailable() {
	if (!import.meta.env.DEV || !discordConfig.mockEnabled) error(404);
}

const getMockState = import.meta.env.DEV
	? async () => {
			assertAvailable();
			return (await import('#lib/server/discord-mock/state.ts')).discordMockState;
		}
	: async () => error(404);

export const load: PageServerLoad = async () => {
	assertAvailable();
	const discordMockState = await getMockState();
	await discordMockState.ready;
	return {
		...discordMockState.getSnapshot(),
		users: await discordMockState.listUsers(),
		guilds: await discordMockState.listGuilds()
	};
};

export const actions: Actions = {
	setUser: async ({ request }) => {
		const discordMockState = await getMockState();
		const parsed = userPatch.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { message: 'Invalid user details' });
		try {
			await discordMockState.setUser(parsed.data.userId, {
				username: parsed.data.username,
				global_name: parsed.data.globalName || undefined
			});
			return { success: true };
		} catch (cause) {
			return fail(400, {
				message: cause instanceof Error ? cause.message : 'Unable to update user'
			});
		}
	},
	setMembership: async ({ request }) => {
		const discordMockState = await getMockState();
		const parsed = membershipPatch.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { message: 'Invalid membership details' });
		try {
			const roles = parsed.data.roles
				.split(',')
				.map((role) => role.trim())
				.filter(Boolean);
			await discordMockState.setMembership(parsed.data.userId, parsed.data.guildId, {
				roles
			});
			return { success: true };
		} catch (cause) {
			return fail(400, {
				message: cause instanceof Error ? cause.message : 'Unable to update membership'
			});
		}
	},
	removeMembership: async ({ request }) => {
		const discordMockState = await getMockState();
		const parsed = membershipPatch
			.pick({ userId: true, guildId: true })
			.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { message: 'Invalid membership details' });
		try {
			await discordMockState.removeMembership(parsed.data.userId, parsed.data.guildId);
			return { success: true };
		} catch (cause) {
			return fail(400, {
				message: cause instanceof Error ? cause.message : 'Unable to remove membership'
			});
		}
	},
	setDefault: async ({ request }) => {
		const discordMockState = await getMockState();
		const userId = z
			.string()
			.min(1)
			.safeParse((await request.formData()).get('userId'));
		if (!userId.success) return fail(400, { message: 'Invalid user' });
		try {
			await discordMockState.setDefaultLoginUser(userId.data);
			return { success: true };
		} catch (cause) {
			return fail(400, {
				message: cause instanceof Error ? cause.message : 'Unable to set default user'
			});
		}
	},
	reset: async () => {
		const discordMockState = await getMockState();
		await discordMockState.reset();
		return { success: true };
	}
};
