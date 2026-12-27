import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	NO_MIGRATE: { schema: (input) => input },
	DATABASE_URL: { schema: (input) => input || 'local.db' },
	TENANT_JSON: { schema: (input) => input },
	MONGODB_URI: { schema: (input) => input },
	GUILD_ID: { schema: (input) => input },
	BOT_ID: { schema: (input) => input },
	TENANT_POSTGRES_URI: { schema: (input) => input },
	TENANT_SQLITE_PATH: { schema: (input) => input },
	TENANT_MONGO_CATALOG_URI: { schema: (input) => input },
	LOG_LEVEL: { schema: (input) => input },
	NODE_ENV: { schema: (input) => input },
	DISCORD_CLIENT_ID: { schema: (input) => input },
	DISCORD_CLIENT_SECRET: { schema: (input) => input },
	OAUTH_REDIRECT_URI: { schema: (input) => input },
	DISCORD_MOCK_ENABLED: { schema: (input) => input },
	DISCORD_MOCK_ALLOW_PRODUCTION: { schema: (input) => input },
	DISCORD_API_URL: { schema: (input) => input },
	DISCORD_API_CACHE_TTL: { schema: (input) => input },
	DISCORD_MOCK_STATE_FILE: { schema: (input) => input },
	S3_ACCESS_KEY: { schema: (input) => input },
	S3_SECRET_KEY: { schema: (input) => input },
	PUBLIC_S3_PRESIGNED: { public: true, schema: (input) => input },
	PUBLIC_S3_URL: { public: true, schema: (input) => input }
});
