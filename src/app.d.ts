/// <reference types="msw/vite/client" />

import type { TenantContext } from '$lib/server/tenancy/tenantContext';
import type pino from 'pino';
import type { PartialGuild } from '$lib/server/discord';

declare global {
	namespace App {
		interface Error {
			requestId: string | undefined;
		}

		interface Locals {
			logger: pino.Logger;
			requestId: string;
			discordAccessTokens: import('$lib/server/auth').SessionValidationResult['user'];
			user: {
				discordUserId: string;
				username: string;
				discriminator: string;
				avatar: string | null;
				guilds: PartialGuild[];
			};
			session: import('$lib/server/auth').SessionValidationResult['session'];
			tenantContext?: TenantContext;
			discordApiClient?: import('$lib/server/discord').CacheableDiscordApi;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export { };
