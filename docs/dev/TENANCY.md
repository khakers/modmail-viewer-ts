# Tenancy implementation

This document describes the current server-side tenancy design. It is for developers
and system administrators. Tenant identity selects a Modmail configuration and
database. Discord membership and the tenant's Modmail permission configuration
decide whether a signed-in user can access it.

## Summary

- Tenant definitions come from `TENANT_JSON`, or from the single-tenant environment
  settings when `TENANT_JSON` is not set.
- The tenant slug is the optional `[[tenant]]` URL segment. For example,
  `/acme/logs` selects the tenant with slug `acme`.
- A user must be a member of the tenant's Discord guild and have a supported
  Modmail permission level: `OWNER`, `ADMINISTRATOR`, `MODERATOR`, or `SUPPORTER`.
- Tenant route data uses the tenant definition in server locals. MongoDB access
  then uses that definition's connection, database, and thread collection.
- Public thread-share links use a separate access check. They resolve their tenant
  from the share record, not from the current URL tenant segment.

## Configuration and tenant records

`src/lib/server/tenancy/createTenantProvider.ts` creates the process-wide provider.
If `TENANT_JSON` is set, it loads a JSON catalog. Otherwise it creates a
single-tenant catalog from `MONGODB_URI`, `GUILD_ID`, and `BOT_ID`. The
single-tenant catalog uses the ID and slug `default`.

The JSON catalog is a top-level array. Every item requires `id`, `slug`, a MongoDB
connection URI, a Discord `guild_id`, and a Modmail `bot_id`. It accepts either
snake_case or camelCase for connection, guild, bot, database, and thread
collection fields. If both forms are present, their values must match. `name`,
`title`, `description`, `database_name`, and `thread_collection_name` are optional.
The thread collection defaults to `logs`.

`src/lib/server/tenancy/sources/jsonTenantCatalog.ts` validates and normalizes
these entries. Duplicate IDs or slugs, conflicting field names, invalid JSON, and
missing required values cause catalog creation to fail. The
`TENANT_POSTGRES_URI`, `TENANT_SQLITE_PATH`, and `TENANT_MONGO_CATALOG_URI`
catalog options are not implemented. Setting one causes provider creation to
fail. Configuring more than one catalog also causes provider creation to fail.

The catalog and provider are separated so tenant lookup and MongoDB connections
can be replaced independently:

| File                                                     | Purpose                                                                                                |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `src/lib/server/tenancy/types.ts`                        | Defines the tenant record, private tenant definition, tenant reference, and supported permission type. |
| `src/lib/server/tenancy/tenantCatalog.ts`                | Defines lookups over tenant definitions, including filtering by Discord guild IDs.                     |
| `src/lib/server/tenancy/sources/jsonTenantCatalog.ts`    | Loads and validates the configured JSON tenant array.                                                  |
| `src/lib/server/tenancy/sources/singleTenantCatalog.ts`  | Builds the `default` tenant from `MONGODB_URI`, `GUILD_ID`, and `BOT_ID`.                              |
| `src/lib/server/tenancy/tenantProvider.ts`               | Defines the application-facing tenant lookup and database interface.                                   |
| `src/lib/server/tenancy/defaultTenantProvider.ts`        | Combines a catalog and a connection manager to implement that interface.                               |
| `src/lib/server/tenancy/createTenantProvider.ts`         | Selects the supported catalog from environment settings and creates the shared provider.               |
| `src/lib/server/tenancy/tenantConnectionManager.ts`      | Defines the MongoDB client and database connection interface.                                          |
| `src/lib/server/tenancy/mongoTenantConnectionManager.ts` | Reuses clients by tenant ID and closes them on shutdown.                                               |
| `src/lib/server/tenancy/tenantResolver.ts`               | Resolves an explicit slug or selects the first authorized tenant when no slug is set.                  |
| `src/lib/server/tenancy/tenantContext.ts`                | Defines the tenant and effective permission carried by request locals.                                 |
| `src/lib/server/tenancy/tenantAuthorizationService.ts`   | Loads and caches Modmail permissions and maps them to tenant access levels.                            |
| `src/lib/server/tenancy/publicTenant.ts`                 | Removes private fields before tenant data is returned to the browser.                                  |

The connection URI and bot ID are server-side values. Do not send them to the
browser. `src/lib/server/tenancy/publicTenant.ts` removes both when it creates a
public tenant object. Routes that return tenant lists also select only fields
needed by the interface.

### Example JSON entry

```json
[
	{
		"id": "acme-support",
		"slug": "acme",
		"name": "Acme Support",
		"connection_uri": "mongodb://mongo.example:27017/modmail_acme",
		"guild_id": "700000000000000001",
		"bot_id": "710000000000000001",
		"database_name": "modmail_acme",
		"thread_collection_name": "logs"
	}
]
```

`TENANT_JSON` is shown in `.env.development.example`. The environment variables and
URL behavior are also summarized in `README.md`.

## Request authorization flow

The request hooks in `src/hooks.server.ts` run in this order:

1. Assign a request ID, set localization, and create request logging context.
2. Validate the session cookie. For a valid session, fetch the Discord user and
   guild list and put them in request locals.
3. For a `/(authenticated)/[[tenant]]` route, resolve a tenant and put it in
   `event.locals.tenantContext`.
4. For the same tenant route, verify guild membership and the tenant's Modmail
   permission. Store the resulting permission level in tenant context.
5. Continue to the route handler. Tenant data handlers use the tenant from locals.

The build does not run the tenant injection or authorization hooks. At runtime,
the tenant hooks apply only to routes whose route ID starts with
`/(authenticated)/[[tenant]]`.

The authentication hook allows unauthenticated access to authentication routes,
share links, the favicon, and the development Discord mock routes. Other
protected routes redirect to login.

`src/routes/auth/login/discord/callback/+page.server.ts` validates the OAuth
callback and creates the signed-in session. `src/lib/server/auth.ts` stores and
validates sessions. `src/hooks.server.ts` uses those helpers before tenant
authorization. `src/lib/server/discord.ts` supplies the Discord user, guild, and
guild-membership data used by authorization.

```mermaid
flowchart TD
    A[Incoming request] --> B{Valid session?}
    B -- No cookie --> C[Redirect to login for protected routes]
    B -- Invalid cookie --> D[Delete cookie and redirect to login]
    B -- Yes --> E[Fetch Discord user and guilds]
    E --> F{Tenant route?}
    F -- No --> G[Continue to route]
    F -- Yes --> H{Slug supplied?}
    H -- Yes --> I[Look up tenant by slug]
    H -- No --> J[Find configured tenants for user's guilds]
    J --> K[Choose first tenant with supported permission]
    I --> L{Tenant found?}
    K --> L
    L -- No --> M[404 Tenant not found]
    L -- Yes --> N[Fetch membership and roles for tenant guild]
    N --> O{Guild membership found?}
    O -- No --> P[403 Forbidden]
    O -- Yes --> Q[Read tenant Modmail permission map]
    Q --> R{Supported permission?}
    R -- No --> P
    R -- Yes --> S[Set tenant context and continue]
```

### Tenant selection

`src/lib/server/tenancy/tenantResolver.ts` handles selection:

- With a URL slug, it looks up that slug. It does not authorize the tenant by
  itself; the later authorization hook does that.
- Without a slug, it first asks the catalog for tenants whose guild IDs appear in
  the user's Discord guild list. It checks each candidate's current guild roles
  and Modmail permission, in catalog order, and returns the first authorized
  tenant.
- If no candidate passes, no tenant is resolved and the hook returns a 404.

For a selected tenant, the authorization hook independently fetches the user's
membership and roles for the tenant guild. If Discord does not return the user as
a member, the request gets 403, even if a Modmail config lists that user directly.
If the user is a member, the hook reads the tenant's permission configuration and
stores the accepted level in `event.locals.tenantContext`.

### Permission levels

`src/lib/server/modmail/permissions.ts` reads the `config` document whose `bot_id`
matches the tenant's configured bot ID. The document's `level_permissions` maps
permission levels to Discord user IDs, role IDs, and the OpenModmail `-1`
(`@everyone`) wildcard. Legacy numeric and BSON `Long` IDs stored in
`level_permissions` are normalized to strings when loaded. Matching uses this
order:

1. `OWNER` matches the user's Discord ID only. An `OWNER` role or `-1` wildcard
   does not grant owner access.
2. Discord guild administrators (guild `owner === true` or the `ADMINISTRATOR`
   permission bit `0x8`) receive `ADMINISTRATOR` access, even if they are not
   listed in `level_permissions`.
3. `ADMINISTRATOR`, `MODERATOR`, `SUPPORTER`, and `REGULAR` match the `-1`
   (`@everyone`) wildcard, the user ID, or any of the user's guild role IDs. The
   highest matching level wins.
4. No match defaults to `ANYONE` in the permission helper (internal fallback
   only; `ANYONE` is not an OpenModmail MongoDB permission level).

`PermissionLevel`, defined in `src/lib/server/modmail/permissions.ts`, is used
for Modmail permissions and tenant authorization. The tenant permission type in
`src/lib/server/tenancy/types.ts` allows `OWNER`, `ADMINISTRATOR`, `MODERATOR`,
`SUPPORTER`, or `undefined`. `src/lib/server/tenancy/tenantAuthorizationService.ts`
returns the matching supported level. `REGULAR`, `ANYONE`, and no match return
`undefined`, which means no tenant access. Permission maps are cached for five
minutes. Concurrent loads for the same key are coalesced with
`src/lib/server/coaleseAsync.ts`; `src/lib/server/hash.ts` builds the cache key.

OpenModmail's `oauth_whitelist` / OAuth commands, `command_permissions`, and
`override_command_level` are intentionally not used by `modmail-viewer-ts`.

This check grants tenant access; some operations have a higher minimum level.
Thread sharing in `src/routes/(authenticated)/[[tenant]]/logs/[id]/sharing.remote.ts`
requires `SUPPORTER` to view or create shares. A share creator can disable their
own share; another user needs `MODERATOR`.

## Tenant-scoped data and UI

`src/lib/server/tenancy/tenantContext.ts` defines the tenant and permission stored
on request locals. `src/app.d.ts` adds this context and Discord/session data to
SvelteKit's typed locals.

`src/lib/server/tenancy/tenantProvider.ts` and `tenantCatalog.ts` define the
provider and catalog interfaces. `defaultTenantProvider.ts` joins a catalog to a
connection manager. `mongoTenantConnectionManager.ts` reuses MongoDB clients by
tenant ID, opens each tenant's configured database, and closes clients during
server shutdown. `tenantConnectionManager.ts` defines its interface.

`src/lib/server/repositories/mongoThreadRepository.ts` receives a tenant
definition for every operation. It selects that tenant's database and configured
thread collection. `src/lib/server/repositories/threadRepository.ts` defines the
repository interface. This keeps thread reads scoped to the selected tenant.

The main route consumers are:

| File                                                                | Purpose                                                                                                                                                  |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/routes/(authenticated)/+layout.server.ts`                      | Builds the user's authorized tenant list and guild details for navigation. A permission lookup error is logged and that tenant is omitted from the list. |
| `src/routes/(authenticated)/+page.server.ts`                        | Provides the authenticated landing page with the tenant list from the parent layout.                                                                     |
| `src/routes/(authenticated)/tenancy.remote.ts`                      | Provides the authorized tenant list, active public tenant, and active tenant's Discord guild to the client.                                              |
| `src/routes/(authenticated)/[[tenant]]/logs/+page.server.ts`        | Reads the tenant's paginated thread list.                                                                                                                |
| `src/routes/(authenticated)/[[tenant]]/logs/[id]/+page.server.ts`   | Reads a thread from that tenant and hydrates attachment URLs.                                                                                            |
| `src/routes/(authenticated)/[[tenant]]/logs/thread.remote.ts`       | Provides tenant-scoped thread queries and user-thread lookups. Its guard requires tenant context.                                                        |
| `src/routes/(authenticated)/[[tenant]]/logs/[id]/sharing.remote.ts` | Creates, lists, and disables tenant-scoped shares; also enforces the additional permission minimums.                                                     |
| `src/routes/(authenticated)/[[tenant]]/@me/+page.server.ts`         | Returns the active tenant, the user's Discord guild data, and effective role.                                                                            |
| `src/routes/(authenticated)/[[tenant]]/+layout.svelte`              | Displays tenant-aware breadcrumbs for tenant routes.                                                                                                     |
| `src/lib/components/nav/app-sidebar.svelte`                         | Shows the tenant switcher when the user has authorized tenants and a current tenant.                                                                     |
| `src/lib/components/nav/tenant-switcher.svelte`                     | Lets the user switch between tenants returned by the tenancy remote functions.                                                                           |
| `src/lib/components/nav/nav.ts`                                     | Defines the tenant and guild data shape used by navigation.                                                                                              |
| `src/routes/(authenticated)/+page.svelte`                           | Shows the authenticated user's tenant list and links to each tenant's logs.                                                                              |

`src/routes/(authenticated)/+layout.svelte` supplies the current tenant slug to
navigation. Tenant route handlers must use `event.locals.tenantContext.tenant`,
not a client-supplied tenant ID, to select data.

## Shared thread links

`src/routes/share/[id]/+page.server.ts` is a separate access path. It decodes the
share ID, loads its settings from the local SQLite store, and checks whether the
share is enabled, expired, or requires authentication. It then finds the tenant
by the tenant ID in the share record and reads the thread from that tenant's
MongoDB collection. `src/lib/server/sharedThreadAccess.ts` contains the enabled,
expiry, and authentication checks and removes message content that the share
settings do not allow.

`src/lib/server/thread-sharing.ts` creates and reads share records.
`src/lib/server/db/schema.ts` defines the SQLite session, user-token, and
`shared_threads` tables. The SQLite database stores share metadata and
authentication state; tenant thread data stays in MongoDB.

This route does not use the normal `[[tenant]]` hook authorization. The share
settings provide the access rule instead. The share ID is therefore a sensitive
access link when authentication is not required.

## Errors and results

| Condition                                                                                              | Result                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| No session cookie on a protected route                                                                 | Redirect to `/auth/login` (307).                                                                                                                   |
| Invalid or expired session on a protected route                                                        | Delete the session cookie and redirect to login (307). The login route itself can continue without another redirect.                               |
| Discord OAuth API error while loading session details                                                  | Clear the cookie and redirect to login with `discord_oauth_error`.                                                                                 |
| Other Discord user or guild API failure in authentication middleware                                   | HTTP 500.                                                                                                                                          |
| Tenant slug is unknown, or no default tenant passes selection                                          | HTTP 404, `Tenant not found`.                                                                                                                      |
| User is not in the tenant guild                                                                        | HTTP 403, `You do not have access to this tenant`.                                                                                                 |
| User is a guild member but has only `REGULAR`, `ANYONE`, or no supported level                         | HTTP 403, `You do not have access to this tenant`.                                                                                                 |
| Tenant has no guild ID, or required Discord tokens are missing in the authorization hook               | HTTP 500. The error is logged.                                                                                                                     |
| Tenant configuration file is invalid, duplicate, incomplete, or conflicts with another catalog setting | Provider creation fails. The application cannot start normally.                                                                                    |
| Tenant permission config document is missing or has no matching bot ID                                 | No permissions are loaded; the user is denied tenant access with HTTP 403.                                                                         |
| MongoDB permission lookup fails during tenant authorization                                            | The request fails rather than granting access. In the authenticated layout's tenant-list lookup, the failure is logged and that tenant is omitted. |
| Tenant thread does not exist                                                                           | HTTP 404.                                                                                                                                          |
| Thread-share link is disabled or expired                                                               | HTTP 404.                                                                                                                                          |
| Thread-share link requires a session and the visitor has none                                          | HTTP 401.                                                                                                                                          |
| Share points to a tenant that no longer exists                                                         | HTTP 500; the error is logged.                                                                                                                     |
| Share management action lacks its required permission                                                  | HTTP 403.                                                                                                                                          |

The session is authenticated before tenant checks. A tenant 404 does not mean that
the user lacks permission; it can also mean that the slug is not configured or no
default tenant could be selected.

## Development diagnostics and tests

`src/routes/(dev)/_dev/tenants/+page.server.ts` and
`src/routes/(dev)/_dev/tenants/+page.svelte` provide a development-only diagnostic
view. It compares configured tenant IDs with the signed-in user's guild
membership and the tenant's `config` document. It does not display MongoDB
connection strings.

The tenancy tests cover catalog parsing and validation, default tenant selection,
permission mapping and caching, public tenant field removal, Mongo client reuse,
and tenant-isolated database access:

- `src/lib/server/tenancy/catalogs.test.ts`
- `src/lib/server/tenancy/tenantResolver.test.ts`
- `src/lib/server/tenancy/tenantAuthorizationService.test.ts`
- `src/lib/server/tenancy/publicTenant.test.ts`
- `src/lib/server/tenancy/mongoTenantConnectionManager.test.ts`
- `test/integration/tenant-runtime.integration.test.ts`
- `src/lib/server/repositories/mongoThreadRepository.test.ts`

The multi-tenant development data is under `test/fixtures/multi-tenant/`.
`tenant-catalog.json` and `tenant-catalog-host.json` define the same tenants for
different MongoDB network locations. `manifest.json` and
`tenants/<slug>/config.json` plus `tenants/<slug>/logs.jsonl` provide seeded
database data for the `acme`, `short`, `experimental-society`, `pixel-harbor`,
and `northstar-enterprise` tenants. `test/seed-multi-tenant.mjs` imports these
fixtures, and `scripts/generate-multi-tenant-fixtures.mjs` generates them.
`test/dev-tenants-host.json` is another single-tenant catalog example; the current
development environment example selects the multi-tenant host catalog instead.
