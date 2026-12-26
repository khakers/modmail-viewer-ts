/// <reference types="msw/vite/client" />

import type { TenantContext } from '#lib/server/tenancy/tenantContext.ts';
import type pino from 'pino';
import type { PartialGuild } from '#lib/server/discord.ts';

declare global {
	namespace App {
		interface Error {
			requestId: string | undefined;
		}

		interface Locals {
			logger: pino.Logger;
			requestId: string;
			discordAccessTokens: import('#lib/server/auth.ts').SessionValidationResult['user'];
			user: {
				discordUserId: string;
				username: string;
				discriminator: string;
				avatar: string | null;
				guilds: PartialGuild[];
			};
			session: import('#lib/server/auth.ts').SessionValidationResult['session'];
			tenantContext?: TenantContext;
			discordApiClient?: import('#lib/server/discord.ts').CacheableDiscordApi;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
