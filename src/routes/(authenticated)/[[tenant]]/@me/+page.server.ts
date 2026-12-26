import { error } from '$lib/server/skUtils';
import { CacheableDiscordApi } from '$lib/server/discord';
import { toPublicTenant } from '$lib/server/tenancy/publicTenant';
import type { PageServerLoad } from './$types';

export const load = (async (event) => {
    //return data for for the user within the context of the tenant

    // get tentant information
    const context = event.locals.tenantContext;
    // logger.trace({ tenant },'Loading page for tenant'); // Log the tenant slug for debugging

    if (!context) {
        // Handle the case where the tenant is not found
        error(500, 'Tenant not found', event);
    }
    if (event.locals.session === null ) {
        // Handle the case where the session is not found
        error(500, 'Session not found', event);
    }

    if (!event.locals.discordAccessTokens) {
        error(500, 'Discord user information not found', event);
    }
    const discordApi =
        event.locals.discordApiClient ??
        CacheableDiscordApi.fromSession(event.locals.discordAccessTokens);

    const discordServer = await discordApi.getGuildUserInfo(context.tenant.guildId);

    return {
        tenant: toPublicTenant(context.tenant),
        discordServer,
        role: context.permissionLevel
    };
}) satisfies PageServerLoad;