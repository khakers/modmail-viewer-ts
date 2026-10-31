# modmail-viewer-ts

A full rewrite of modmail-viewer in Typescript and SvelteKit, built with full support for multi-tenancy.

> [!IMPORTANT]
> This project is in its very early stages and subject to breaking changes in minor releases as more work is done. It's name and location are also not final.

Requires a local SQLite database for storage of sessions.
Discord tokens are encrypted at rest using a provided secret key

Tenants are currently specified via a JSON file.

The slug is the field used in the URL to access resources belonging to that tenant.

For example, in `logs.example.com/tenant/logs` the tenant slug is `tenant`.

> [!NOTE]
> Tenant schema is not final.

```json
[
  {
    "id": "1",
    "slug": "tenant1",
    "name": "Test Modmail Server",
    "title": "Tenant1",
    "description": "Tenant 1 description",
    "connection_uri": "mongodb://localhost:27017/modmail_bot",
    "guild_id": "896746579527886918",
    "bot_id": "465564886976778762"
  },
]
```

## Multi-Tenancy

Support for Multi-Tenancy means you can have log viewing for as many modmail bots as you want with only one server.
Authentication is shared by all users of the app, but a user can only view a modmail instance they have the correct permissions for.
Tenants are determined by the tenant slug right before the '/log' portion of the url, and configured in the tenant JSON file.

If you don't specify a tenant in the URL, the server will attempt to guess which tenant the user might be looking for on a best effort basis. IT does this by looking at the discord servers the user is in and returning the first tenant found that the user is in. Permissions are not checked at this step so its possible for the user to get an unauthorized error from this.
The server checks tenant permissions while selecting the default, so it only chooses a tenant the user can access.

## Environment variables

`?` indicates that setting this is optional
> [!WARNING]
> `ENCRYPTION_SECRET_KEY` should be a long securely generated random string.
> You can generate one with `openssl rand -hex 32`

| Environment Variable  | Default            | Description                                                                                                                                                      |
|-----------------------|--------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| TENANT_JSON           |                    | File path to JSON file containing valid tenant information                                                                                                       |
| DATABASE_URL?         | /var/data/local.db | SQLite database URL                                                                                                                                              |
| DISCORD_CLIENT_ID     |                    | Discord OAuth client ID.                                                                                                                                         |
| DISCORD_CLIENT_SECRET |                    | Discord OAuth Client secret.                                                                                                                                     |
| OAUTH_REDIRECT_URI    |                    | You must set this to the intended reachable URL of your application, plus the callback path. For example: `https://logs.example.com/auth/login/discord/callback` |
| ENCRYPTION_SECRET_KEY |                    | Key used for encryption at rest of discord API tokens                                                                                                            |
| PUBLIC_S3_URL?        |                    | URL that S3 files can be accessed at.                                                                                                                            |
| PUBLIC_S3_PRESIGNED?  | `false`            | `true` use pre-signed s3 URLs for serving assets                                                                                                                 |
| S3_ACCESS_KEY?        |                    | required for generating pre-signed s3 URL                                                                                                                        |
| S3_SECRET_KEY?        |                    | required for generating pre-signed s3 URL                                                                                                                        |

> [!NOTE]
> Additional environment variable configuration options can be found in the [SvelteKit adapter-node documentation.](https://svelte.dev/docs/kit/adapter-node#Environment-variables-PORT-HOST-and-SOCKET_PATH)

## Developing

```bash
pnpm run dev

# or start the server and open the app in a new browser tab
pnpm run dev -- --open
```

For local MongoDB-backed development, keep MongoDB persistent and seed it explicitly:

```bash
docker compose -f dev.docker-compose.yml up -d mongo
docker compose -f dev.docker-compose.yml run --rm mongo-seed
pnpm dev -- --host 0.0.0.0
```

To intentionally reset only the development MongoDB database and reseed the checked-in fixtures:

```bash
docker compose -f dev.docker-compose.yml --profile reset run --rm mongo-reset
```

The normal development command does not remove the MongoDB volume or run a reset.

### HTTP/2 & TLS

Vite is set to use a local certificate set in ./dev/certificates/
Use mkcert or a tool of your choice to generate these certificates.

```
./dev/certificates/localhost-key.pem
./dev/certificates/localhost.pem
```


### Logging

Documentation of Pino footguns

To properly log errors, you must name the error object err. It isn't serialized otherwise

```ts
logger.error({err: e}, "Error message");
// or
logger.error({err}, "Error message");
```

Do not reverse the order of the arguments, as this does an entirely different type of operation and will fail to do what you actually want.

```ts
logger.error("Error message", {err: e}); // This will not work as expected or at all
```

## Building

To create a production version of your app:

```bash
pnpm run build
```

You can preview the production build with `pnpm run preview`.

## Database

Generate migrations with

```bash
pnpm db:generate
```

You can push schema changes to a local database with `db:push`

## Implementation details

### Markdown

The project uses marked.js for markdown parsing. Instead of using a marked renderer, we implement our own in svelte using snippets. The tokenizer has been slightly modified from whats present in Marked to better reflect discord markdown and our needs. You can finder the tokenizer in marked.ts and the markdown implementation in markdown.svelte.
