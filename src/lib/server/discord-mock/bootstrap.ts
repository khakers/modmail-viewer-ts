import { discordConfig } from '#lib/server/discord-config.ts';
import { createDiscordMockHandlers } from './handlers';
import { discordMockState } from './state';

export const discordMockReady = (async () => {
	if (!discordConfig.mockEnabled) return;

	const { network } = await import('virtual:msw');
	await discordMockState.ready;
	network.configure({ handlers: createDiscordMockHandlers(discordMockState) });
	await network.enable();
})();
