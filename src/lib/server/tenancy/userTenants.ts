import type pino from 'pino';
import type { CacheableDiscordApi } from '#lib/server/discord.ts';
import { isDiscordGuildAdministrator } from '#lib/server/modmail/permissions.ts';
import { tenantProvider } from './createTenantProvider';
import {
	tenantAuthorizationService,
	type TenantAuthorizationService
} from './tenantAuthorizationService';
import type { TenantProvider } from './tenantProvider';

export async function listAuthorizedTenantsForUser({
	discordApi,
	discordUserId,
	logger,
	provider = tenantProvider,
	authorization = tenantAuthorizationService
}: {
	discordApi: CacheableDiscordApi;
	discordUserId: string;
	logger: pino.Logger;
	provider?: TenantProvider;
	authorization?: TenantAuthorizationService;
}) {
	const guilds = await discordApi.getUserGuilds();
	const guildsById = new Map(guilds.map((guild) => [guild.id, guild]));
	const tenants = await provider.listByGuildIds(guilds.map((guild) => guild.id));

	const guildRoles = await Promise.all(
		tenants.map((tenant) =>
			discordApi.getGuildUserInfo(tenant.guildId).then((guildUserInfo) => ({
				guildId: tenant.guildId,
				roles: guildUserInfo?.roles ?? [],
				tenant
			}))
		)
	);

	const permissionLevels = await Promise.all(
		guildRoles.map((entry) =>
			authorization
				.authorize(entry.tenant, discordUserId, entry.roles, {
					isGuildAdmin: isDiscordGuildAdministrator(guildsById.get(entry.tenant.guildId))
				})
				.then((permissionLevel) => ({ tenant: entry.tenant, permissionLevel }))
				.catch((err) => {
					logger.error(
						{ err, tenant: entry.tenant.slug },
						'encountered an error getting permissions for tenant'
					);
					return { tenant: entry.tenant, permissionLevel: undefined };
				})
		)
	);

	const filteredTenants = permissionLevels
		.filter((item) => item.permissionLevel !== undefined)
		.map((item) => ({
			id: item.tenant.id,
			slug: item.tenant.slug,
			name: item.tenant.name,
			guildId: item.tenant.guildId,
			permissionLevel: item.permissionLevel,
			description: item.tenant.description
		}));

	const tenantInfo = filteredTenants
		.map((tenant) => ({
			tenant,
			guild: guilds.find((server) => server.id === tenant.guildId)
		}))
		.filter((item) => item.guild !== undefined);

	return {
		tenants: filteredTenants,
		tenantInfo
	};
}
