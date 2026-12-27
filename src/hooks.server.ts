import { redirect } from '@sveltejs/kit';
import * as auth from '#lib/server/auth.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { context, baseLogger, logger } from '#lib/logger.ts';

import {
	sequence,
	type Handle,
	type HandleServerError,
	type ServerInit
} from '@sveltejs/kit/hooks';

import { CacheableDiscordApi } from '#lib/server/discord.ts';
import { error } from '#lib/server/skUtils.ts';
import { TenantResolver } from '#lib/server/tenancy/tenantResolver.ts';
import { getTenantProvider, tenantProvider } from '#lib/server/tenancy/createTenantProvider.ts';
import { isDiscordGuildAdministrator } from '#lib/server/modmail/permissions.ts';
import { tenantAuthorizationService } from '#lib/server/tenancy/tenantAuthorizationService.ts';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { NO_MIGRATE, DATABASE_URL } from '$app/env/private';
import { building, version } from '$app/env';
import { OAuth2RequestError } from 'arctic';

if (import.meta.env.DEV) {
	const { discordMockReady } = await import('#lib/server/discord-mock/bootstrap.ts');
	await discordMockReady;
}

const noMigrate = NO_MIGRATE === 'true';

export const init: ServerInit = async () => {
	// console.log('init');
	logger.info({ version }, 'Server initializing');
	if (!building) {
		getTenantProvider();
		const closeProvider = () =>
			tenantProvider
				.close()
				.catch((err) => logger.error({ err }, 'Failed to close tenant provider'));
		process.once('SIGTERM', closeProvider);
		process.once('SIGINT', closeProvider);
	}

	if (!noMigrate && !building) {
		logger.info('Running migrations');
		// TODO db is also initialized in src/lib/server/db/index.ts
		const db = drizzle(DATABASE_URL);

		migrate(db, { migrationsFolder: './drizzle' });
	}
	logger.info({ version }, 'Server initialized');
};

const handleParaglide: Handle = ({ event, resolve }) =>
	paraglideMiddleware(event.request, ({ locale }) => {
		return resolve(event, {
			transformPageChunk: ({ html }) => html.replace('%paraglide.lang%', locale)
		});
	});

// Inject request uuid into request and set header
const handleRequestId: Handle = async ({ event, resolve }) => {
	event.locals.requestId = crypto.randomUUID();

	const response = await resolve(event);

	response.headers.set('x-request-id', event.locals.requestId);
	return response;
};

// Creates a logger for each request, adds it to request locals, and initiates an async context for the logger that the rest of the request is done within
const handleLogging: Handle = async ({ event, resolve }) => {
	const reqLogger = baseLogger.child({ requestId: event.locals.requestId });

	// establish logger context for request
	return await context.run({ logger: reqLogger }, async () => {
		event.locals.logger = reqLogger;

		const startTime = performance.now();
		const uri = new URL(event.request.url);

		const url = new URL(event.request.url);
		const requestLogObject = {
			req: {
				method: event.request.method,
				url: event.request.url,
				routeId: event.route.id,
				path: url.pathname,
				pathParams: event.params,
				query: Object.fromEntries(url.searchParams),
				headers: Object.fromEntries(event.request.headers),
				agent: event.request.headers.get('user-agent'),
				remoteAddress: event.getClientAddress()
			}
		};

		reqLogger.info(requestLogObject, 'Incoming request');

		const response = await resolve(event);
		const endTime = performance.now();

		reqLogger.info(
			{
				res: {
					path: uri.pathname,
					method: event.request.method,
					status: response.status,
					durationMillis: endTime - startTime,
					headers: response.headers,
					body: response.body
				}
			},
			'request completed'
		);

		return response;
	});
};

const handleAuthentication: Handle = async ({ event, resolve }) => {
	const logger = event.locals.logger;
	if (!building) {
		if (event.url.pathname.startsWith('/_dev/discord')) {
			return resolve(event);
		}
		if (event.url.pathname === '/favicon.ico') {
			return resolve(event);
		}
		const sessionToken = event.cookies.get(auth.sessionCookieName);

		if (!sessionToken) {
			event.locals.session = null;
			if (
				event.route.id !== null &&
				!event.route.id.startsWith('/auth') &&
				!event.route.id.startsWith('/share')
			) {
				return redirect(307, '/auth/login');
			}
			return resolve(event);
		}

		const { session, user: discordTokens } = await auth.validateSessionToken(sessionToken);

		if (session && discordTokens) {
			auth.setSessionTokenCookie(event, sessionToken, session.expiresAt);
		} else {
			logger.trace('invalid session token in request');
			auth.deleteSessionTokenCookie(event);
			event.locals.session = null;
			event.locals.discordAccessTokens = null;
			if (event.route.id !== null && event.route.id !== '/auth/login') {
				return redirect(307, '/auth/login');
			}
			return resolve(event);
		}

		event.locals.session = session;
		event.locals.discordAccessTokens = discordTokens;

		// add discord user information
		if (session) {
			const discordApi = CacheableDiscordApi.fromSession(discordTokens);
			try {
				const [userdata, guilds] = await Promise.all([
					discordApi.getDiscordUser(),
					discordApi.getUserGuilds()
				]);
				logger.trace({ userdata }, 'Retrieved user data from Discord API');
				event.locals.user = {
					discordUserId: userdata.id,
					username: userdata.username,
					discriminator: userdata.discriminator,
					avatar: userdata.avatar
						? `https://cdn.discordapp.com/avatars/${userdata.id}/${userdata.avatar}.png`
						: null,
					guilds
				};
				event.locals.discordApiClient = discordApi;
			} catch (e) {
				// if type is OAuth2RequestError
				if (e instanceof OAuth2RequestError) {
					logger.error({ err: e, user: session.discordUserId }, 'Discord OAuth2 error');
					event.cookies.delete(auth.sessionCookieName, { path: '/' });

					// return redirect to login page with error message
					let redirectUrl = '/auth/login?error=discord_oauth_error';
					if (event.locals.requestId) {
						redirectUrl += '&context=' + encodeURIComponent(event.locals.requestId);
					}
					return new Response(null, {
						status: 307,
						headers: {
							Location: redirectUrl,
							'Set-Cookie': `${auth.sessionCookieName}=; Path=/; Max-Age=0`
						}
					});
				}
				logger.error(
					{ err: e },
					'encountered an error trying to add discord user data to request local'
				);
				error(500, 'Discord API error', event);
			}
		}
	}
	return resolve(event);
};

// Adds a MongoDB client to the request if the route starts with /[[tenants]]
const handleInjectTenant: Handle = async ({ event, resolve }) => {
	// This hook cannot run anything during build time and will only cause issue if it does
	if (!building) {
		const logger = event.locals.logger;

		if (event.route.id?.startsWith('/(authenticated)/[[tenant]]')) {
			event.locals.logger.trace(
				{ routeId: event.route.id, tenant: event.params.tenant },
				'Injecting Tenant information'
			);
			const resolver = new TenantResolver(tenantProvider);
			let resolvedPermissionLevel: App.Locals['tenantContext'] extends infer C
				? C extends { permissionLevel: infer P }
					? P
					: undefined
				: undefined;
			const tenant = await resolver.resolve(
				event.params.tenant,
				event.locals.user.guilds.map((guild) => guild.id),
				event.params.tenant
					? undefined
					: async (candidate) => {
							if (!event.locals.discordAccessTokens || !event.locals.session)
								return false;

							const discordApi =
								event.locals.discordApiClient ??
								CacheableDiscordApi.fromSession(event.locals.discordAccessTokens);
							const guildUserInfo = await discordApi.getGuildUserInfo(
								candidate.guildId
							);
							if (!guildUserInfo) return false;

							const userGuild = event.locals.user.guilds.find(
								(guild) => guild.id === candidate.guildId
							);
							const permissionLevel = await tenantAuthorizationService.authorize(
								candidate,
								event.locals.session.discordUserId,
								guildUserInfo.roles,
								{ isGuildAdmin: isDiscordGuildAdministrator(userGuild) }
							);
							if (permissionLevel !== undefined) {
								resolvedPermissionLevel = permissionLevel;
								return true;
							}
							return false;
						}
			);
			if (!tenant) {
				logger.debug('The user does not have access to a configured tenant');
				return error(404, 'Tenant not found', event);
			}
			event.locals.tenantContext = { tenant, permissionLevel: resolvedPermissionLevel };
			event.locals.logger = event.locals.logger.child({
				tenantId: tenant.id,
				tenantSlug: tenant.slug
			});
		}
	}
	return resolve(event);
};

const handleTenancyAuthorization: Handle = async ({ event, resolve }) => {
	if (!building) {
		// Runs after the session and tenancy middleware to ensure that the user has access to the tenant they are trying to access
		const logger = event.locals.logger.child({ module: 'handleTenancyAuthorization' });
		if (!event.locals.session) {
			// No session, no user to authorize
			return resolve(event);
		}
		// TODO sveltekit does not support a custom error page for errors thrown via hooks
		if (event.route.id?.startsWith('/(authenticated)/[[tenant]]')) {
			// Ensure the user has access to the tenant
			const tenantContext = event.locals.tenantContext;
			if (!tenantContext) {
				// No tenant found, return without resolving
				logger.trace('No tenant found for request');
				return resolve(event);
			}
			if (tenantContext.permissionLevel !== undefined) {
				return resolve(event);
			}
			if (!event.locals.discordAccessTokens) {
				logger.error('No discord access tokens in request locals');
				error(500, 'internal error', event);
			}
			const discordAPi =
				event.locals.discordApiClient ??
				CacheableDiscordApi.fromSession(event.locals.discordAccessTokens);
			logger.trace(
				{
					tenantId: tenantContext.tenant.id,
					discordUserId: event.locals.session.discordUserId
				},
				'Checking permissions for tenant'
			);

			const tenantServerId = tenantContext.tenant.guildId;
			if (!tenantServerId) {
				logger.error(
					{ tenantId: tenantContext.tenant.id },
					'Tenant configuration missing guild id'
				);
				error(500, 'Tenant configuration missing guild id', event);
			}

			const userGuildInfo = await discordAPi.getGuildUserInfo(tenantServerId);
			logger.trace({ userGuildInfo }, 'Retrieved user guild info for tenant authorization');

			if (!userGuildInfo) {
				// User is not part of the guild
				logger.trace(
					{
						tenantId: tenantContext.tenant.id,
						discordUserId: event.locals.session.discordUserId
					},
					'User not found in tenant guild'
				);
				// Redirect to unauthorized or some other page
				return error(403, 'You do not have access to this tenant', event);
			}

			const userGuild = event.locals.user?.guilds.find(
				(guild) => guild.id === tenantServerId
			);
			const permissionLevel = await tenantAuthorizationService.authorize(
				tenantContext.tenant,
				event.locals.session.discordUserId,
				userGuildInfo.roles,
				{ isGuildAdmin: isDiscordGuildAdministrator(userGuild) }
			);

			logger.trace({ permissionLevel }, 'Determined user permission level for tenant');

			if (permissionLevel === undefined) {
				logger.trace(
					{
						discordUserId: event.locals.session.discordUserId,
						tenantId: tenantContext.tenant.id
					},
					'User is not authorized to access this tenant'
				);
				return error(403, 'You do not have access to this tenant', event);
			}
			event.locals.tenantContext = { ...tenantContext, permissionLevel };
		}
	}
	return resolve(event);
};

export const handleError: HandleServerError = ({ kind, error, event, issues, remote }) => {
	const reqLogger = (event.locals.logger ?? logger).child({ module: 'handleError' });

	if (kind === 'unknown') {
		reqLogger.error({ err: error }, 'Unhandled server error');
	} else if (kind === 'validation') {
		reqLogger.warn({ issues, remote }, 'Remote function schema validation failed');
	}

	return {
		requestId: event.locals.requestId || undefined
	};
};

export const handle: Handle = sequence(
	handleRequestId,
	handleParaglide,
	handleLogging,
	handleAuthentication,
	handleInjectTenant,
	handleTenancyAuthorization
);
