import { CacheableDiscordApi } from '#lib/server/discord.ts';
import { error } from '#lib/server/skUtils.ts';
import { listAuthorizedTenantsForUser } from '#lib/server/tenancy/userTenants.ts';
import type { LayoutServerLoad } from './$types';

export const load = (async (event) => {
	const logger = event.locals.logger;

	const session = event.locals.session;
	if (!session) {
		logger.error('Session not found');
		error(401, 'Unauthorized: Session not found', event);
	}

	const discordTokens = event.locals.discordAccessTokens;
	if (!discordTokens) {
		logger.error('Discord access tokens not found');
		error(401, 'Unauthorized: Discord access tokens not found', event);
	}

	const loadStart = performance.now();
	const discordApi =
		event.locals.discordApiClient ?? CacheableDiscordApi.fromSession(discordTokens);

	const { tenants: filteredTenants, tenantInfo } = await listAuthorizedTenantsForUser({
		discordApi,
		discordUserId: session.discordUserId,
		logger
	});

	logger.debug(`Tenants loaded in ${performance.now() - loadStart} ms`);

	return {
		currentTenant: event.locals.tenantContext?.tenant.slug,
		user: event.locals.user || null,
		tenants: filteredTenants,
		tenantInfo
	};
}) satisfies LayoutServerLoad;
