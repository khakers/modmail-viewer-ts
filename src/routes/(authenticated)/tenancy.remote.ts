import { getRequestEvent, query } from '$app/server';
import { logger } from '#lib/logger.ts';
import { error } from '#lib/server/skUtils.ts';
import { CacheableDiscordApi } from '#lib/server/discord.ts';
import { toPublicTenant } from '#lib/server/tenancy/publicTenant.ts';
import { listAuthorizedTenantsForUser } from '#lib/server/tenancy/userTenants.ts';

export const getUserTenants = query(async () => {
	const req = getRequestEvent();

	const session = req.locals.session;
	if (!session) {
		logger.error('Session not found');
		error(401, 'Unauthorized: Session not found', req);
	}

	if (!req.locals.discordAccessTokens) {
		logger.error('Discord access tokens not found in locals');
		error(401, 'Unauthorized: Discord access tokens not found', req);
	}

	const discordApi =
		req.locals.discordApiClient ??
		CacheableDiscordApi.fromSession(req.locals.discordAccessTokens);

	const { tenantInfo } = await listAuthorizedTenantsForUser({
		discordApi,
		discordUserId: session.discordUserId,
		logger
	});

	return tenantInfo;
});

export const getActiveTenant = query(async () => {
	const req = getRequestEvent();

	const session = req.locals.session;
	if (!session) {
		logger.error('Session not found');
		error(401, 'Unauthorized: Session not found', req);
	}

	if (!req.locals.discordAccessTokens) {
		logger.error('Discord access tokens not found in locals');
		error(401, 'Unauthorized: Discord access tokens not found', req);
	}

	const tenant = req.locals.tenantContext?.tenant;
	return tenant ? toPublicTenant(tenant) : undefined;
});

export const getActiveTenantGuild = query(async () => {
	const req = getRequestEvent();

	const session = req.locals.session;
	if (!session) {
		logger.error('Session not found');
		error(401, 'Unauthorized: Session not found', req);
	}

	if (!req.locals.discordAccessTokens) {
		logger.error('Discord access tokens not found in locals');
		error(401, 'Unauthorized: Discord access tokens not found', req);
	}

	const context = req.locals.tenantContext;
	if (!context) {
		return undefined;
	}

	const discordApi =
		req.locals.discordApiClient ??
		CacheableDiscordApi.fromSession(req.locals.discordAccessTokens);

	return {
		tenant: toPublicTenant(context.tenant),
		permissionLevel: context.permissionLevel,
		guild: (await discordApi.getUserGuilds()).find(
			(server) => server.id === context.tenant.guildId
		)
	};
});
