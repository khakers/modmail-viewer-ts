import { afterAll, afterEach, beforeAll } from 'vitest';
import { setupServer } from 'msw/node';
import { DiscordMockStateStore } from '#lib/server/discord-mock/state.ts';
import { createDiscordMockHandlers } from '#lib/server/discord-mock/handlers.ts';

export const discordMockState = new DiscordMockStateStore({ persist: false });
export const discordMockServer = setupServer(...createDiscordMockHandlers(discordMockState));

beforeAll(async () => {
	await discordMockState.ready;
	discordMockServer.listen({ onUnhandledFrame: 'error' });
});

afterEach(async () => {
	discordMockServer.resetHandlers();
	await discordMockState.reset();
});

afterAll(() => discordMockServer.close());
