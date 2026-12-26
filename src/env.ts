import { defineEnvVars } from '@sveltejs/kit/env';

// @migration-task Review dynamic environment variables. They accept missing values (`undefined`), add stricter validation where a value is required.
export const variables = defineEnvVars({
	NO_MIGRATE: { schema: (input) => input },
	DATABASE_URL: { schema: (input) => input },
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
