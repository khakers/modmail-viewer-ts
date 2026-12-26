import { building } from '$app/env';

import {
	DISCORD_MOCK_ENABLED,
	DISCORD_MOCK_ALLOW_PRODUCTION,
	DISCORD_API_URL,
	DISCORD_API_CACHE_TTL,
	DISCORD_MOCK_STATE_FILE
} from '$app/env/private';

const DEFAULT_DISCORD_API_URL = 'https://discord.com/api/v10';
const DEFAULT_CACHE_TTL = '10m';

export type DiscordCacheTtl = string | number;

function normalizeApiUrl(value: string | undefined): string {
	const candidate = value?.trim() || DEFAULT_DISCORD_API_URL;
	return candidate.replace(/\/+$/, '');
}

function normalizeCacheTtl(value: string | undefined): DiscordCacheTtl {
	const candidate = value?.trim();
	if (!candidate) return DEFAULT_CACHE_TTL;
	if (candidate === '0') return 0;
	if (/^\d+(?:ms|s|m|h|d)?$/i.test(candidate)) return candidate;

	throw new Error(
		`Invalid DISCORD_API_CACHE_TTL "${candidate}". Use 0 or a duration such as 1s, 5m, or 1h.`
	);
}

const mockEnabled = DISCORD_MOCK_ENABLED?.toLowerCase() === 'true';
const isProduction = process.env.NODE_ENV === 'production';

if (!building && mockEnabled && isProduction && DISCORD_MOCK_ALLOW_PRODUCTION !== 'true') {
	throw new Error(
		'DISCORD_MOCK_ENABLED cannot be used in production. Set DISCORD_MOCK_ALLOW_PRODUCTION=true only for an explicitly isolated test deployment.'
	);
}

export const discordConfig = {
	apiUrl: normalizeApiUrl(DISCORD_API_URL),
	cacheTtl: normalizeCacheTtl(DISCORD_API_CACHE_TTL),
	mockEnabled,
	mockStateFile: DISCORD_MOCK_STATE_FILE?.trim() || undefined
} as const;

export { DEFAULT_DISCORD_API_URL };
