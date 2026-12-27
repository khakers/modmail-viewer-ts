import { AsyncLocalStorage } from 'node:async_hooks';
import type { RequestEvent } from '@sveltejs/kit';
import { OAuth2RequestError } from 'arctic';
import { Long } from 'mongodb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TenantDefinition } from '#lib/server/tenancy/types.ts';

type PermissionMap = {
	OWNER?: (string | number | Long)[];
	ADMINISTRATOR?: (string | number | Long)[];
	MODERATOR?: (string | number | Long)[];
	SUPPORTER?: (string | number | Long)[];
	REGULAR?: (string | number | Long)[];
};

const silentLogger = {
	trace: vi.fn(),
	debug: vi.fn(),
	info: vi.fn(),
	warn: vi.fn(),
	error: vi.fn(),
	child: () => silentLogger
};

const loggerContext = new AsyncLocalStorage<{ logger: typeof silentLogger }>();

const mockAuth = {
	sessionCookieName: 'auth-session',
	validateSessionToken: vi.fn(),
	setSessionTokenCookie: vi.fn(),
	deleteSessionTokenCookie: vi.fn(),
	getDiscordRefreshToken: vi.fn(),
	purgeRefreshToken: vi.fn(),
	updateAccessToken: vi.fn(),
	discord: {
		refreshAccessToken: vi.fn(),
		revokeToken: vi.fn()
	}
};

const mockTenantProvider = {
	getBySlug: vi.fn(),
	getById: vi.fn(),
	list: vi.fn(),
	listByGuildIds: vi.fn(),
	getClient: vi.fn(),
	getDatabase: vi.fn(),
	close: vi.fn()
};

vi.mock('@sveltejs/kit/hooks', () => ({
	sequence:
		(
			...handlers: Array<
				(input: {
					event: RequestEvent;
					resolve: (e: RequestEvent) => Promise<Response>;
				}) => Promise<Response> | Response
			>
		) =>
		({
			event,
			resolve
		}: {
			event: RequestEvent;
			resolve: (e: RequestEvent) => Promise<Response>;
		}) => {
			const run = (index: number, currentEvent: RequestEvent): Promise<Response> => {
				const current = handlers[index];
				if (!current) return resolve(currentEvent);
				return Promise.resolve(
					current({
						event: currentEvent,
						resolve: (nextEvent) => run(index + 1, nextEvent)
					})
				);
			};
			return run(0, event);
		}
}));

vi.mock('$app/env', () => ({
	building: false,
	version: 'test'
}));

vi.mock('$app/env/private', () => ({
	NO_MIGRATE: 'true',
	DATABASE_URL: 'local.db'
}));

vi.mock('#lib/server/discord-config.ts', () => ({
	discordConfig: {
		apiUrl: 'https://discord.com/api/v10',
		cacheTtl: 0,
		mockEnabled: true,
		mockStateFile: undefined
	}
}));

vi.mock('#lib/server/discord-mock/bootstrap.ts', () => ({
	discordMockReady: Promise.resolve()
}));

vi.mock('#lib/paraglide/server.js', () => ({
	paraglideMiddleware: (
		request: Request,
		callback: (arg: { request: Request; locale: string }) => unknown
	) => callback({ request, locale: 'en' })
}));

vi.mock('#lib/logger.ts', () => ({
	baseLogger: silentLogger,
	logger: silentLogger,
	context: loggerContext
}));

vi.mock('#lib/server/auth.js', () => mockAuth);

vi.mock('#lib/server/tenancy/createTenantProvider.ts', () => ({
	tenantProvider: mockTenantProvider,
	getTenantProvider: vi.fn(() => mockTenantProvider)
}));

const { handle, handleError } = await import('./hooks.server');

function createTenant(
	overrides: Partial<TenantDefinition> &
		Pick<TenantDefinition, 'id' | 'slug' | 'guildId' | 'botId'>
): TenantDefinition {
	return {
		threadCollectionName: 'logs',
		...overrides
	};
}

function createDatabaseFor(permissionMapsByBotId: Record<string, PermissionMap>) {
	const findOne = vi.fn(async (filter: { bot_id: Long }) => {
		const botId = filter.bot_id.toString();
		const level_permissions = permissionMapsByBotId[botId];
		if (!level_permissions) return null;
		return {
			bot_id: filter.bot_id,
			level_permissions
		};
	});

	return {
		database: {
			collection: vi.fn(() => ({ findOne }))
		},
		findOne
	};
}

function createEvent(options: {
	path: string;
	routeId: string;
	params?: Record<string, string>;
	sessionCookie?: string;
}) {
	const url = new URL(`http://localhost${options.path}`);
	const cookies = {
		get: vi.fn((name: string) =>
			name === mockAuth.sessionCookieName ? options.sessionCookie : undefined
		),
		set: vi.fn(),
		delete: vi.fn()
	};

	const event = {
		request: new Request(url),
		url,
		route: { id: options.routeId },
		params: options.params ?? {},
		locals: {} as App.Locals,
		cookies,
		getClientAddress: () => '127.0.0.1'
	} as unknown as RequestEvent;

	return { event, cookies };
}

function authenticateAs(userId: string, expiresAt = new Date(Date.now() + 3_600_000)) {
	mockAuth.validateSessionToken.mockResolvedValue({
		session: {
			id: `session-hash-${userId}`,
			discordUserId: userId,
			expiresAt: new Date(Date.now() + 86_400_000),
			createdAt: new Date()
		},
		user: {
			uid: userId,
			accessToken: `mock-access-token:${userId}`,
			accessTokenExpiresAt: expiresAt
		}
	});
}

const okResolve = vi.fn(async () => new Response('ok', { status: 200 }));

beforeEach(() => {
	vi.clearAllMocks();
	okResolve.mockImplementation(async () => new Response('ok', { status: 200 }));
});

describe('hooks.server handle', () => {
	it('redirects unauthenticated requests on protected routes to login', async () => {
		const { event } = createEvent({
			path: '/acme/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'acme' }
		});

		await expect(handle({ event, resolve: okResolve })).rejects.toMatchObject({
			status: 307,
			location: '/auth/login'
		});
		expect(okResolve).not.toHaveBeenCalled();
	});

	it('returns 404 when an explicit tenant slug does not exist', async () => {
		authenticateAs('9000000000000102');
		mockTenantProvider.getBySlug.mockResolvedValue(undefined);

		const { event } = createEvent({
			path: '/unknown/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'unknown' },
			sessionCookie: 'valid-token'
		});

		await expect(handle({ event, resolve: okResolve })).rejects.toMatchObject({
			status: 404,
			body: { message: 'Tenant not found' }
		});
	});

	it('returns 403 when the user is not a member of the tenant guild', async () => {
		authenticateAs('9000000000000102');
		const tenant = createTenant({
			id: 'northstar',
			slug: 'northstar',
			guildId: '700000000000000005',
			botId: '710000000000000005'
		});
		mockTenantProvider.getBySlug.mockResolvedValue(tenant);

		const { event } = createEvent({
			path: '/northstar/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'northstar' },
			sessionCookie: 'valid-token'
		});

		await expect(handle({ event, resolve: okResolve })).rejects.toMatchObject({
			status: 403
		});
	});

	it('returns 403 when a guild member lacks a supported permission level', async () => {
		authenticateAs('9000000000000103');
		const tenant = createTenant({
			id: 'acme-no-perm',
			slug: 'acme-no-perm',
			guildId: '700000000000000001',
			botId: '810000000000000001'
		});
		const { database } = createDatabaseFor({
			[tenant.botId]: {
				MODERATOR: ['700000000000000001-moderator'],
				REGULAR: ['9000000000000103']
			}
		});
		mockTenantProvider.getBySlug.mockResolvedValue(tenant);
		mockTenantProvider.getDatabase.mockResolvedValue(database);

		const { event } = createEvent({
			path: '/acme-no-perm/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'acme-no-perm' },
			sessionCookie: 'valid-token'
		});

		await expect(handle({ event, resolve: okResolve })).rejects.toMatchObject({
			status: 403
		});
	});

	it('injects tenant context and effective permission for authorized explicit slug requests', async () => {
		authenticateAs('9000000000000102');
		const tenant = createTenant({
			id: 'acme-mod',
			slug: 'acme-mod',
			guildId: '700000000000000001',
			botId: '810000000000000002'
		});
		const { database } = createDatabaseFor({
			[tenant.botId]: {
				MODERATOR: ['700000000000000001-moderator']
			}
		});
		mockTenantProvider.getBySlug.mockResolvedValue(tenant);
		mockTenantProvider.getDatabase.mockResolvedValue(database);

		const { event } = createEvent({
			path: '/acme-mod/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'acme-mod' },
			sessionCookie: 'valid-token'
		});

		const response = await handle({ event, resolve: okResolve });

		expect(response.status).toBe(200);
		expect(event.locals.tenantContext).toEqual({
			tenant,
			permissionLevel: 'MODERATOR'
		});
	});

	it('selects the first authorized tenant on slugless routes', async () => {
		authenticateAs('9000000000000102');
		const unauthorizedTenant = createTenant({
			id: 'slugless-unauth',
			slug: 'slugless-unauth',
			guildId: '700000000000000001',
			botId: '810000000000000003'
		});
		const authorizedTenant = createTenant({
			id: 'slugless-auth',
			slug: 'slugless-auth',
			guildId: '700000000000000002',
			botId: '810000000000000004'
		});
		const { database } = createDatabaseFor({
			[unauthorizedTenant.botId]: {
				OWNER: ['9000000000000101']
			},
			[authorizedTenant.botId]: {
				SUPPORTER: ['700000000000000002-supporter']
			}
		});
		mockTenantProvider.listByGuildIds.mockResolvedValue([unauthorizedTenant, authorizedTenant]);
		mockTenantProvider.getDatabase.mockResolvedValue(database);

		const { event } = createEvent({
			path: '/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: {},
			sessionCookie: 'valid-token'
		});

		const response = await handle({ event, resolve: okResolve });

		expect(response.status).toBe(200);
		expect(event.locals.tenantContext?.tenant.id).toBe(authorizedTenant.id);
		expect(event.locals.tenantContext?.permissionLevel).toBe('SUPPORTER');
	});

	it('reuses cached tenant permissions across sequential requests', async () => {
		authenticateAs('9000000000000102');
		const tenant = createTenant({
			id: 'cache-test',
			slug: 'cache-test',
			guildId: '700000000000000001',
			botId: '810000000000000005'
		});
		const { database, findOne } = createDatabaseFor({
			[tenant.botId]: {
				MODERATOR: ['700000000000000001-moderator']
			}
		});
		mockTenantProvider.getBySlug.mockResolvedValue(tenant);
		mockTenantProvider.getDatabase.mockResolvedValue(database);

		const first = createEvent({
			path: '/cache-test/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'cache-test' },
			sessionCookie: 'valid-token'
		});
		const second = createEvent({
			path: '/cache-test/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'cache-test' },
			sessionCookie: 'valid-token'
		});

		expect((await handle({ event: first.event, resolve: okResolve })).status).toBe(200);
		expect((await handle({ event: second.event, resolve: okResolve })).status).toBe(200);
		expect(findOne).toHaveBeenCalledTimes(1);
	});

	it('grants ADMINISTRATOR to Discord guild admins not listed in level_permissions', async () => {
		// User 9000000000000102 has the Pixel Harbor admin role (permissions: "8")
		authenticateAs('9000000000000102');
		const tenant = createTenant({
			id: 'pixel-harbor-admin-bit',
			slug: 'pixel-harbor-admin-bit',
			guildId: '700000000000000004',
			botId: '810000000000000006'
		});
		const { database } = createDatabaseFor({
			[tenant.botId]: {
				REGULAR: [-1]
			}
		});
		mockTenantProvider.getBySlug.mockResolvedValue(tenant);
		mockTenantProvider.getDatabase.mockResolvedValue(database);

		const { event } = createEvent({
			path: '/pixel-harbor-admin-bit/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'pixel-harbor-admin-bit' },
			sessionCookie: 'valid-token'
		});

		const response = await handle({ event, resolve: okResolve });

		expect(response.status).toBe(200);
		expect(event.locals.tenantContext?.permissionLevel).toBe('ADMINISTRATOR');
	});

	it('grants ADMINISTRATOR to guild owners and preserves OWNER precedence when configured', async () => {
		// User 9000000000000101 owns Acme guild (700000000000000001)
		authenticateAs('9000000000000101');
		const adminTenant = createTenant({
			id: 'acme-owner-fallback',
			slug: 'acme-owner-fallback',
			guildId: '700000000000000001',
			botId: '810000000000000007'
		});
		const ownerTenant = createTenant({
			id: 'acme-owner-explicit',
			slug: 'acme-owner-explicit',
			guildId: '700000000000000001',
			botId: '810000000000000008'
		});
		const { database } = createDatabaseFor({
			[adminTenant.botId]: {},
			[ownerTenant.botId]: { OWNER: ['9000000000000101'] }
		});
		mockTenantProvider.getDatabase.mockResolvedValue(database);

		mockTenantProvider.getBySlug.mockResolvedValueOnce(adminTenant);
		const fallbackEvent = createEvent({
			path: '/acme-owner-fallback/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'acme-owner-fallback' },
			sessionCookie: 'valid-token'
		});
		expect((await handle({ event: fallbackEvent.event, resolve: okResolve })).status).toBe(200);
		expect(fallbackEvent.event.locals.tenantContext?.permissionLevel).toBe('ADMINISTRATOR');

		mockTenantProvider.getBySlug.mockResolvedValueOnce(ownerTenant);
		const explicitEvent = createEvent({
			path: '/acme-owner-explicit/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'acme-owner-explicit' },
			sessionCookie: 'valid-token'
		});
		expect((await handle({ event: explicitEvent.event, resolve: okResolve })).status).toBe(200);
		expect(explicitEvent.event.locals.tenantContext?.permissionLevel).toBe('OWNER');
	});

	it('clears the session cookie and redirects to login when token refresh throws OAuth2RequestError', async () => {
		authenticateAs('9000000000000102', new Date(Date.now() - 60_000));
		mockAuth.getDiscordRefreshToken.mockResolvedValue('stale-refresh');
		mockAuth.purgeRefreshToken.mockResolvedValue(undefined);
		mockAuth.discord.refreshAccessToken.mockRejectedValue(
			new OAuth2RequestError('invalid_grant', 'Invalid refresh token', null, null)
		);

		const { event, cookies } = createEvent({
			path: '/acme/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'acme' },
			sessionCookie: 'valid-token'
		});

		const response = await handle({ event, resolve: okResolve });

		expect(response.status).toBe(307);
		expect(response.headers.get('Location')).toMatch(
			/^\/auth\/login\?error=discord_oauth_error/
		);
		expect(response.headers.get('Set-Cookie')).toContain('auth-session=; Path=/; Max-Age=0');
		expect(cookies.delete).toHaveBeenCalledWith('auth-session', { path: '/' });
	});
});

describe('hooks.server handleError', () => {
	it('logs unknown errors at error level and returns requestId', () => {
		const { event } = createEvent({
			path: '/acme/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'acme' }
		});
		event.locals.requestId = 'req-unknown';
		const err = new Error('boom');

		const result = handleError({ kind: 'unknown', error: err, event });

		expect(silentLogger.error).toHaveBeenCalledWith({ err }, 'Unhandled server error');
		expect(silentLogger.warn).not.toHaveBeenCalled();
		expect(result).toEqual({ requestId: 'req-unknown' });
	});

	it('logs validation errors at warn level without error log and returns requestId', () => {
		const { event } = createEvent({
			path: '/acme/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'acme' }
		});
		event.locals.requestId = 'req-validation';
		const issues = [{ message: 'Invalid input' }];
		const remote = { name: 'getThreads', file: 'thread.remote.ts' };

		const result = handleError({
			kind: 'validation',
			error: { status: 400, message: 'Bad Request' },
			issues,
			remote,
			event
		});

		expect(silentLogger.warn).toHaveBeenCalledWith(
			{ issues, remote },
			'Remote function schema validation failed'
		);
		expect(silentLogger.error).not.toHaveBeenCalled();
		expect(result).toEqual({ requestId: 'req-validation' });
	});

	it('does not log expected app or framework errors and returns requestId', () => {
		const { event } = createEvent({
			path: '/acme/logs',
			routeId: '/(authenticated)/[[tenant]]/logs',
			params: { tenant: 'acme' }
		});
		event.locals.requestId = 'req-expected';

		const appResult = handleError({
			kind: 'app',
			error: { status: 403, message: 'Forbidden', requestId: 'req-expected' },
			event
		});
		const frameworkResult = handleError({
			kind: 'framework',
			error: { status: 404, message: 'Not Found' },
			event
		});

		expect(silentLogger.error).not.toHaveBeenCalled();
		expect(silentLogger.warn).not.toHaveBeenCalled();
		expect(appResult).toEqual({ requestId: 'req-expected' });
		expect(frameworkResult).toEqual({ requestId: 'req-expected' });
	});
});
