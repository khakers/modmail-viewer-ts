import type { PageServerLoad } from './$types';
import type pino from 'pino';
import {
	getUserPermissionLevel,
	isDiscordGuildAdministrator
} from '#lib/server/modmail/permissions.ts';
import { CacheableDiscordApi, type PartialGuild } from '#lib/server/discord.ts';
import { error } from '#lib/server/skUtils.ts';
import { tenantProvider } from '#lib/server/tenancy/createTenantProvider.ts';
import type { TenantDefinition, TenantPermissionLevel } from '#lib/server/tenancy/types.ts';
import { Long } from 'mongodb';

type PermissionConfig = {
	OWNER?: (string | number | Long)[];
	ADMINISTRATOR?: (string | number | Long)[];
	MODERATOR?: (string | number | Long)[];
	SUPPORTER?: (string | number | Long)[];
	REGULAR?: (string | number | Long)[];
};

type StoredPermissionConfig = {
	bot_id?: unknown;
	level_permissions?: PermissionConfig;
};

const permissionLevels = ['OWNER', 'ADMINISTRATOR', 'MODERATOR', 'SUPPORTER', 'REGULAR'] as const;

function toTenantPermissionLevel(
	level: ReturnType<typeof getUserPermissionLevel>
): TenantPermissionLevel {
	switch (level) {
		case 'OWNER':
			return 'OWNER';
		case 'ADMINISTRATOR':
			return 'ADMINISTRATOR';
		case 'MODERATOR':
			return 'MODERATOR';
		case 'SUPPORTER':
			return 'SUPPORTER';
		default:
			return undefined;
	}
}

function describeBotId(value: unknown) {
	if (Long.isLong(value)) return { botId: value.toString(), botIdType: 'Long', exact: true };
	if (typeof value === 'string') return { botId: value, botIdType: 'string', exact: true };
	if (typeof value === 'number') {
		const exact = Number.isSafeInteger(value);
		return {
			botId: String(value),
			botIdType: exact ? 'number' : 'number (precision may be lost)',
			exact
		};
	}
	return {
		botId: value === undefined ? '(missing)' : String(value),
		botIdType: value === undefined ? 'missing' : typeof value,
		exact: false
	};
}

async function loadPermissionConfigs(tenant: TenantDefinition) {
	const database = await tenantProvider.getDatabase(tenant);
	const documents = await database
		.collection<StoredPermissionConfig>('config')
		.find({}, { projection: { bot_id: 1, level_permissions: 1 } })
		.toArray();
	const configs = documents.map((document) => ({
		...describeBotId(document.bot_id),
		permissionConfig: document.level_permissions
			? Object.fromEntries(
					permissionLevels.map((level) => [
						level,
						(document.level_permissions?.[level] ?? []).map((entry) =>
							Long.isLong(entry) ? entry.toString() : entry
						)
					])
				)
			: undefined
	}));
	const match = configs.find((config) => config.exact && config.botId === tenant.botId);

	return {
		permissionConfig: match?.permissionConfig,
		availableConfigs: configs.map(({ botId, botIdType, permissionConfig }) => ({
			botId,
			botIdType,
			permissionConfig
		})),
		status: match ? 'loaded' : configs.length ? 'bot-id-mismatch' : 'missing'
	} as const;
}

async function inspectTenant(
	tenant: TenantDefinition,
	discordApi: CacheableDiscordApi,
	discordUserId: string,
	userGuild: PartialGuild | undefined,
	logger: pino.Logger
) {
	const [membershipResult, permissionsResult] = await Promise.allSettled([
		discordApi.getGuildUserInfo(tenant.guildId),
		loadPermissionConfigs(tenant)
	]);

	if (membershipResult.status === 'rejected') {
		logger.error(
			{ err: membershipResult.reason, tenant: tenant.slug },
			'Unable to inspect Discord guild membership on dev tenant diagnostics page'
		);
	}

	if (permissionsResult.status === 'rejected') {
		logger.error(
			{ err: permissionsResult.reason, tenant: tenant.slug },
			'Unable to inspect tenant permission configuration on dev tenant diagnostics page'
		);
	}

	const membership = membershipResult.status === 'fulfilled' ? membershipResult.value : undefined;
	const permissionInspection =
		permissionsResult.status === 'fulfilled' ? permissionsResult.value : undefined;
	const permissionConfig = permissionInspection?.permissionConfig;
	const roles = membership?.roles ?? [];
	const isGuildAdmin = isDiscordGuildAdministrator(userGuild);
	const matchedPermissionLevel =
		permissionsResult.status === 'fulfilled'
			? getUserPermissionLevel(permissionConfig ?? {}, discordUserId, roles, { isGuildAdmin })
			: undefined;
	const permissionLevel = matchedPermissionLevel
		? toTenantPermissionLevel(matchedPermissionLevel)
		: undefined;

	return {
		id: tenant.id,
		slug: tenant.slug,
		name: tenant.name,
		title: tenant.title,
		description: tenant.description,
		guildId: tenant.guildId,
		botId: tenant.botId,
		databaseName: tenant.databaseName,
		threadCollectionName: tenant.threadCollectionName,
		membership:
			membershipResult.status === 'rejected' ? 'error' : membership ? 'member' : 'not-member',
		roles,
		isGuildAdmin,
		permissionConfig,
		availableConfigs: permissionInspection?.availableConfigs ?? [],
		permissionConfigStatus:
			permissionsResult.status === 'rejected' ? 'error' : permissionsResult.value.status,
		matchedPermissionLevel,
		permissionLevel,
		authorized: Boolean(membership) && Boolean(permissionLevel),
		guildMembershipError:
			membershipResult.status === 'rejected'
				? 'Unable to retrieve membership. Check Discord API access and the configured guild ID.'
				: undefined,
		permissionConfigError:
			permissionsResult.status === 'rejected'
				? 'Unable to read the tenant config document. Check database connectivity and the configured bot ID.'
				: undefined
	};
}

export const load: PageServerLoad = async (event) => {
	if (!import.meta.env.DEV) error(404, 'Not found', event);

	const session = event.locals.session;
	const discordTokens = event.locals.discordAccessTokens;
	if (!session || !discordTokens) {
		error(401, 'Sign in to inspect tenant permissions', event);
	}

	const discordApi =
		event.locals.discordApiClient ?? CacheableDiscordApi.fromSession(discordTokens);
	const tenants = await tenantProvider.list();
	const guildsById = new Map((event.locals.user?.guilds ?? []).map((guild) => [guild.id, guild]));
	const diagnostics = await Promise.all(
		tenants.map((tenant) =>
			inspectTenant(
				tenant,
				discordApi,
				session.discordUserId,
				guildsById.get(tenant.guildId),
				event.locals.logger
			)
		)
	);

	return {
		discordUserId: session.discordUserId,
		userGuilds: event.locals.user?.guilds.map(({ id, name }) => ({ id, name })) ?? [],
		tenants: diagnostics
	};
};
