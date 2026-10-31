Use a **three-layer tenancy model**:

1. **Tenant catalog** — discovers tenant metadata from JSON, MongoDB, environment variables, etc.
2. **Tenant runtime/connection layer** — provides MongoDB access for a resolved tenant.
3. **Request/session layer** — resolves the tenant from the URL and authorizes the current user.

Routes should depend on a `TenantContext` and repositories, not on `MongoClient` or a concrete `Tenant` class.

## 1. Define the core tenant types

Separate public tenant metadata from connection details.

````typescript name=src/lib/server/tenancy/types.ts
export interface TenantRecord {
	id: string;
	slug: string;
	guildId: string;
	botId: string;

	name?: string;
	title?: string;
	description?: string;

	databaseName?: string;
	threadCollectionName: string;
}

/**
 * Internal configuration used by a tenant source.
 *
 * connectionUri should never be exposed to route data or the browser.
 */
export interface TenantDefinition extends TenantRecord {
	connectionUri?: string;
}

export interface TenantRef {
	id: string;
	slug: string;
}

export type TenantPermissionLevel =
	| 'OWNER'
	| 'ADMIN'
	| 'MODERATOR'
	| 'SUPPORTER'
	| undefined;
````

This replaces the current `TenantConfig & { mongoClient: MongoClient }` pattern.

The `MongoClient` is a runtime resource, not part of tenant metadata.

## 2. Define the catalog interface

This abstracts where tenant definitions come from.

````typescript name=src/lib/server/tenancy/TenantCatalog.ts
import type { TenantDefinition } from './types';

export interface TenantCatalog {
	getBySlug(slug: string): Promise<TenantDefinition | undefined>;
	getById(id: string): Promise<TenantDefinition | undefined>;

	list(): Promise<readonly TenantDefinition[]>;
	listByGuildIds(guildIds: readonly string[]): Promise<readonly TenantDefinition[]>;
}
````

Implementations would include:

```text
SingleTenantCatalog
JsonTenantCatalog
MongoTenantCatalog
```

### Single-tenant catalog

```typescript
class SingleTenantCatalog implements TenantCatalog {
	// Produces one TenantDefinition from MONGODB_URI,
	// GUILD_ID, BOT_ID, etc.
}
```

### JSON catalog

The current `jsonSource.ts` should become something like `JsonTenantCatalog`.

It should:

- read the file,
- parse JSON,
- validate with Zod,
- index definitions by ID and slug,
- return metadata.

It should **not** construct `MongoClient` instances.

```typescript
export class JsonTenantCatalog implements TenantCatalog {
	private readonly bySlug = new Map<string, TenantDefinition>();
	private readonly byId = new Map<string, TenantDefinition>();

	constructor(definitions: readonly TenantDefinition[]) {
		for (const definition of definitions) {
			if (this.bySlug.has(definition.slug)) {
				throw new Error(`Duplicate tenant slug: ${definition.slug}`);
			}

			if (this.byId.has(definition.id)) {
				throw new Error(`Duplicate tenant ID: ${definition.id}`);
			}

			this.bySlug.set(definition.slug, definition);
			this.byId.set(definition.id, definition);
		}
	}

	async getBySlug(slug: string) {
		return this.bySlug.get(slug);
	}

	async getById(id: string) {
		return this.byId.get(id);
	}

	async list() {
		return [...this.bySlug.values()];
	}

	async listByGuildIds(guildIds: readonly string[]) {
		const allowed = new Set(guildIds);

		return [...this.bySlug.values()].filter((tenant) =>
			allowed.has(tenant.guildId)
		);
	}
}
```

## 3. Define a connection manager

This is responsible for MongoDB clients and nothing else.

````typescript name=src/lib/server/tenancy/tenantConnectionManager.ts
import type { Db, MongoClient } from 'mongodb';
import type { TenantDefinition } from './types';

export interface TenantConnectionManager {
	getClient(tenant: TenantDefinition): Promise<MongoClient>;
	getDatabase(tenant: TenantDefinition): Promise<Db>;
	close(): Promise<void>;
}
````

MongoDB implementation:

````typescript name=src/lib/server/tenancy/mongoTenantConnectionManager.ts
import { MongoClient, type Db } from 'mongodb';
import type { TenantDefinition } from './types';

export class MongoTenantConnectionManager {
	private readonly clients = new Map<string, MongoClient>();

	async getClient(tenant: TenantDefinition): Promise<MongoClient> {
		const existing = this.clients.get(tenant.id);

		if (existing) {
			return existing;
		}

		if (!tenant.connectionUri) {
			throw new Error(`Tenant "${tenant.slug}" has no MongoDB connection URI`);
		}

		const client = new MongoClient(tenant.connectionUri);
		this.clients.set(tenant.id, client);

		return client;
	}

	async getDatabase(tenant: TenantDefinition): Promise<Db> {
		const client = await this.getClient(tenant);
		return client.db(tenant.databaseName);
	}

	async close(): Promise<void> {
		await Promise.all(
			[...this.clients.values()].map((client) => client.close())
		);

		this.clients.clear();
	}
}
````

This fixes the original architectural issue:

- single-tenant mode creates one client lazily;
- JSON multitenant mode creates clients lazily per tenant;
- multitenant mode never initializes the mono-tenant client;
- tenant metadata loading does not have MongoDB side effects.

## 4. Compose both into a provider

The application-facing provider can combine the catalog and connection manager.

````typescript name=src/lib/server/tenancy/tenantProvider.ts
import type { Db, MongoClient } from 'mongodb';
import type { TenantCatalog } from './TenantCatalog';
import type { TenantConnectionManager } from './TenantConnectionManager';
import type { TenantDefinition } from './types';

export interface TenantProvider {
	getBySlug(slug: string): Promise<TenantDefinition | undefined>;
	getById(id: string): Promise<TenantDefinition | undefined>;

	list(): Promise<readonly TenantDefinition[]>;
	listByGuildIds(guildIds: readonly string[]): Promise<readonly TenantDefinition[]>;

	getClient(tenant: TenantDefinition): Promise<MongoClient>;
	getDatabase(tenant: TenantDefinition): Promise<Db>;
}
````

````typescript name=src/lib/server/tenancy/defaultTenantProvider.ts
import type { TenantCatalog } from './TenantCatalog';
import type { TenantConnectionManager } from './TenantConnectionManager';
import type { TenantProvider } from './TenantProvider';
import type { TenantDefinition } from './types';

export class DefaultTenantProvider implements TenantProvider {
	constructor(
		private readonly catalog: TenantCatalog,
		private readonly connections: TenantConnectionManager
	) {}

	getBySlug(slug: string) {
		return this.catalog.getBySlug(slug);
	}

	getById(id: string) {
		return this.catalog.getById(id);
	}

	list() {
		return this.catalog.list();
	}

	listByGuildIds(guildIds: readonly string[]) {
		return this.catalog.listByGuildIds(guildIds);
	}

	getClient(tenant: TenantDefinition) {
		return this.connections.getClient(tenant);
	}

	getDatabase(tenant: TenantDefinition) {
		return this.connections.getDatabase(tenant);
	}
}
````

Create exactly one provider at startup:

````typescript name=src/lib/server/tenancy/createTenantProvider.ts
import { env } from '$env/dynamic/private';
import { JsonTenantCatalog } from './sources/jsonTenantCatalog';
import { SingleTenantCatalog } from './sources/singleTenantCatalog';
import { MongoTenantConnectionManager } from './MongoTenantConnectionManager';
import { DefaultTenantProvider } from './DefaultTenantProvider';
import type { TenantProvider } from './TenantProvider';

export function createTenantProvider(): TenantProvider {
	const catalog = env.TENANT_JSON
		? new JsonTenantCatalog(env.TENANT_JSON)
		: new SingleTenantCatalog({
				connectionUri: env.MONGODB_URI,
				guildId: env.GUILD_ID,
				botId: env.BOT_ID
			});

	return new DefaultTenantProvider(
		catalog,
		new MongoTenantConnectionManager()
	);
}

export const tenantProvider = createTenantProvider();
````

No other module should inspect `TENANT_JSON`.

## 5. Introduce a request-level `TenantContext`

The request should contain the resolved tenant and authorization result.

````typescript name=src/lib/server/tenancy/tenantContext
import type { TenantDefinition, TenantPermissionLevel } from './types';

export interface TenantContext {
	tenant: TenantDefinition;
	permissionLevel: TenantPermissionLevel;
}
````

For runtime request data, you may want to expose only safe fields:

````typescript name=src/lib/server/tenancy/publicTenant.ts
import type { TenantRecord } from './types';

export type PublicTenant = Omit<TenantRecord, 'botId'>;
````

Update `app.d.ts`:

````diff name=src/app.d.ts url=https://github.com/khakers/modmail-viewer-ts/blob/216dcce548f5fa6a3138f3df91e131ef0b960da6/src/app.d.ts
-import type { Tenant } from '$lib/server/tenancy/tenant';
+import type { TenantContext } from '$lib/server/tenancy/tenantContext';

 // ...

-			Tenant?: Tenant; // The tenant information for the current request, if applicable
+			tenantContext?: TenantContext;
````

Use lower camel case for `tenantContext` to distinguish request state from a class or domain type.

## 6. Separate tenant resolution from authorization

Currently `handleInjectTenant` does both tenant selection and object construction, while `handleTenancyAuthorization` reaches into the `Tenant` class to calculate permissions.

Split those concerns.

### Tenant resolver

````typescript name=src/lib/server/tenancy/tenantResolver.ts
import type { TenantProvider } from './TenantProvider';
import type { TenantDefinition } from './types';

export class TenantResolver {
	constructor(private readonly provider: TenantProvider) {}

	async resolve(
		slug: string | undefined,
		userGuildIds: readonly string[]
	): Promise<TenantDefinition | undefined> {
		if (slug) {
			return this.provider.getBySlug(slug);
		}

		const tenants = await this.provider.listByGuildIds(userGuildIds);
		return tenants[0];
	}
}
````

### Permission service

Move `getPermissionsLevel()` out of the `Tenant` class.

````typescript name=src/lib/server/tenancy/tenantAuthorizationService.ts
import type { TenantDefinition, TenantPermissionLevel } from './types';

export interface TenantAuthorizationService {
	getPermissionLevel(
		tenant: TenantDefinition,
		discordUserId: string,
		discordRoles: readonly string[]
	): Promise<TenantPermissionLevel>;

	authorize(
		tenant: TenantDefinition,
		discordUserId: string,
		discordRoles: readonly string[]
	): Promise<TenantPermissionLevel>;
}
````

The implementation can continue using the existing `getModmailPermissions()` logic and cache, but that logic no longer belongs on the tenant metadata object.

## 7. Revised hook flow

The sequence should conceptually be:

```text
request ID
→ logging
→ session authentication
→ user/Discord guild loading
→ tenant resolution
→ tenant authorization
→ route
```

A revised `handleInjectTenant` would look like:

```typescript
const tenant = await tenantResolver.resolve(
	event.params.tenant,
	event.locals.user.guilds.map((guild) => guild.id)
);

if (!tenant) {
	return error(404, 'Tenant not found', event);
}

event.locals.tenantContext = {
	tenant,
	permissionLevel: undefined
};

event.locals.logger = event.locals.logger.child({
	tenantId: tenant.id,
	tenantSlug: tenant.slug
});
```

Then authorization:

```typescript
const context = event.locals.tenantContext;

if (!context) {
	return resolve(event);
}

const userGuildInfo = await discordApi.getGuildUserInfo(
	context.tenant.guildId
);

if (!userGuildInfo) {
	return error(403, 'You do not have access to this tenant', event);
}

const permissionLevel = await tenantAuthorization.authorize(
	context.tenant,
	event.locals.session.discordUserId,
	userGuildInfo.roles
);

event.locals.tenantContext = {
	...context,
	permissionLevel
};
```

This makes it impossible for a route to accidentally use a tenant that has not passed authorization.

## 8. Add a thread repository

Routes and remote functions should not access `MongoClient`, `Db`, or collections directly.

````typescript name=src/lib/server/repositories/threadRepository.ts
import type { Filter } from 'mongodb';
import type { ModmailThread } from '$lib/modmail';
import type { TenantDefinition } from '$lib/server/tenancy/types';

export interface ThreadListParams {
	filter?: Filter<ModmailThread>;
	page: number;
	pageSize: number;
}

export interface ThreadPage {
	threads: ModmailThread[];
	threadCount: number;
}

export interface ThreadRepository {
	findById(
		tenant: TenantDefinition,
		threadId: string
	): Promise<ModmailThread | null>;

	list(
		tenant: TenantDefinition,
		params: ThreadListParams
	): Promise<ThreadPage>;

	findForUser(
		tenant: TenantDefinition,
		userId: string
	): Promise<ModmailThread[]>;

	findRelatedUsers(
		tenant: TenantDefinition,
		userId: string
	): Promise<string[]>;
}
````

Mongo implementation:

```typescript
export class MongoThreadRepository implements ThreadRepository {
	constructor(private readonly provider: TenantProvider) {}

	async findById(tenant: TenantDefinition, threadId: string) {
		const db = await this.provider.getDatabase(tenant);

		return db
			.collection<ModmailThread>(
				tenant.threadCollectionName || 'logs'
			)
			.findOne({ _id: threadId });
	}
}
```

The important detail is that `TenantDefinition` is passed to the repository, not a client. The repository chooses the correct database and collection.

## 9. Migrate `thread.remote.ts`

The current code has a shared `guard()` that returns a MongoDB collection:

```typescript
const client = req.locals.Tenant.mongoThreadCollection;
```

Change it to return the request tenant and repository.

```typescript
function guard() {
	const req = getRequestEvent();
	const context = req.locals.tenantContext;

	if (!context) {
		logger.error('Tenant context is missing');
		error(401, 'No tenant found', req);
	}

	return {
		req,
		tenant: context.tenant,
		threads: threadRepository
	};
}
```

Then:

```typescript
export const getThread = query(z.string(), async (threadId) => {
	const { req, tenant, threads } = guard();

	const modmailThread = await threads.findById(tenant, threadId);

	if (!modmailThread) {
		error(404, 'Not Found', req);
	}

	const thread = convertBSONtoJS(modmailThread) as ModmailThread;

	for (const message of thread.messages) {
		message.attachments = await hydrateS3AttachmentURLs(message.attachments);
	}

	return thread;
});
```

For `getThreads`:

```typescript
const result = await threads.list(tenant, {
	filter,
	page: params.page,
	pageSize: params.pageSize
});
```

The route no longer knows that the data comes from MongoDB.

## 10. Migrate page server routes

### Current pattern

```typescript
const client = event.locals.Tenant?.mongoClient;
client.db().collection('logs').find(...)
```

### Target pattern

```typescript
const context = event.locals.tenantContext;

if (!context) {
	error(404, 'Tenant not found', event);
}

const result = await threadRepository.list(context.tenant, {
	filter,
	page: params.page,
	pageSize: params.pageSize
});
```

For `@me/+page.server.ts`, replace:

```typescript
const tenant = event.locals.Tenant;
const client = event.locals.Tenant?.mongoClient;
const role = await tenant.getPermissionsLevel(...);
```

with:

```typescript
const context = event.locals.tenantContext;

if (!context) {
	error(404, 'Tenant not found', event);
}

return {
	tenant: toPublicTenant(context.tenant),
	discordServer: await discordApi.getGuildUserInfo(context.tenant.guildId),
	role: context.permissionLevel
};
```

The route should consume the authorization result rather than recomputing permissions.

## 11. Migrate shared-thread access

The share route is a special case because it has a tenant ID but no tenant URL parameter.

Current flow:

```typescript
const client = getMongodbClientFromId(shareSettings.tenantId);
```

Target flow:

```typescript
const tenant = await tenantProvider.getById(shareSettings.tenantId);

if (!tenant) {
	logger.error(
		{ shareId: id, tenantId: shareSettings.tenantId },
		'Shared thread references an unknown tenant'
	);
	error(500, 'failed to retrieve thread');
}

const modmailThread = await threadRepository.findById(
	tenant,
	shareSettings.threadId
);
```

This is much clearer than exposing a global `getMongodbClientFromId()` function.

The share route may intentionally allow unauthenticated access, so it should not use the normal authenticated tenant hook. It should resolve the tenant directly from the share record and then apply the share’s access rules.

## 12. Session model changes

The session layer should remain responsible for identity only:

```typescript
event.locals.session
event.locals.user
event.locals.discordAccessTokens
event.locals.discordApiClient
```

It should not load or authorize a tenant.

The tenancy middleware should consume the authenticated session:

```typescript
interface AuthenticatedUser {
	discordUserId: string;
	guilds: PartialGuild[];
}
```

A useful split is:

```text
handleAuthentication
  validates session token
  loads Discord identity
  loads Discord guild list

handleTenantResolution
  chooses tenant by slug or default selection

handleTenantAuthorization
  verifies guild membership
  computes application permission level
  stores TenantContext
```

That keeps session identity and tenant authorization separate.

## 13. Migration plan

### Phase 1: Introduce types without changing routes

Add:

```text
tenancy/types.ts
tenancy/TenantCatalog.ts
tenancy/tenantConnectionManager.ts
tenancy/tenantProvider.ts
tenancy/tenantContext
```

Keep the existing `Tenant` class temporarily.

Create adapters so the existing JSON and mono-tenant code implement `TenantCatalog`.

### Phase 2: Stop creating clients in sources

Refactor `jsonSource.ts` first:

- remove `MongoClient` imports;
- remove `TenantMongodbInstances`;
- store only validated tenant definitions;
- move client creation to `MongoTenantConnectionManager`.

Refactor `monoTenantMongodb.ts` similarly:

- remove top-level `new MongoClient(...)`;
- expose one `TenantDefinition`;
- create the client only through the connection manager.

At this point, multitenant mode will no longer touch the mono-tenant client.

### Phase 3: Create the provider singleton

Add:

```typescript
export const tenantProvider = createTenantProvider();
```

Use it in new code while leaving old APIs in place.

### Phase 4: Add request context

Update `app.d.ts` with:

```typescript
tenantContext?: TenantContext;
```

Update hooks to populate `tenantContext`.

For one migration cycle, you can populate both:

```typescript
event.locals.Tenant = legacyTenant;
event.locals.tenantContext = newContext;
```

This allows routes to migrate individually.

### Phase 5: Extract authorization

Move permission calculation from `Tenant.getPermissionsLevel()` into `TenantAuthorizationService`.

Change `handleTenancyAuthorization` to populate:

```typescript
event.locals.tenantContext.permissionLevel
```

Then migrate `@me/+page.server.ts` to read that value.

### Phase 6: Introduce repositories

Start with:

```text
ThreadRepository
MongoThreadRepository
```

Migrate in this order:

1. `logs/thread.remote.ts`
2. `logs/+page.server.ts`
3. `logs/[id]/+page.server.ts`
4. `@me/+page.server.ts`
5. `share/[id]/+page.server.ts`

The remote functions are the highest-value first target because they currently duplicate MongoDB access and tenant guards.

### Phase 7: Migrate share records

Keep storing `tenantId` in shared-thread records.

Replace:

```typescript
getMongodbClientFromId(tenantId)
```

with:

```typescript
tenantProvider.getById(tenantId)
threadRepository.findById(tenant, threadId)
```

This also gives you a clear place to handle deleted or migrated tenants.

### Phase 8: Remove legacy APIs

After all callers are migrated, remove:

```text
src/lib/server/mongodb.ts
src/lib/server/tenancy/multitenantMongodb.ts
src/lib/server/tenancy/monoTenantMongodb.ts
Tenant.mongoClient
Tenant.mongoThreadCollection
Tenant.getPermissionsLevel()
```

The final route-level dependency should look like:

```text
route
 ├── event.locals.tenantContext
 └── threadRepository
       └── tenantProvider
             ├── tenantCatalog
             └── connectionManager
```

## Recommended final request flow

For an authenticated tenant route:

```text
1. Validate session
2. Load Discord user and guilds
3. Resolve slug or default tenant
4. Verify Discord guild membership
5. Calculate application permission
6. Store TenantContext
7. Route calls ThreadRepository
8. Repository asks TenantProvider for database
9. TenantProvider uses the selected catalog and connection manager
```

For a shared-thread route:

```text
1. Load share record
2. Validate share expiration and authentication rules
3. Resolve tenant by persisted tenant ID
4. Load thread through ThreadRepository
5. Apply share-specific redaction
6. Return thread
```

The key migration rule is:

> **Routes should receive a tenant context; repositories should receive a tenant definition; only the tenant provider should know how MongoDB connections are created.**

The code-search results used to map the existing callers are limited to the first 10 matches, so additional tenant or session references may exist beyond those listed. You can view the broader repository search in GitHub’s code-search interface.

## Implementation review and corrections

The current branch contains the beginnings of this design, but it is not yet on the new runtime path. The following items are required before the migration is considered complete:

- `SingleTenantCatalog` is still a stub and must be exported, imported by `createTenantProvider`, and implemented.
- `createTenantProvider` currently passes the `TENANT_JSON` path to `JsonTenantCatalog`, while the catalog constructor accepts definitions. Choose one explicit boundary, preferably `JsonTenantCatalog.fromFile(path)` or a separate loader that reads, parses, validates, normalizes, and then constructs the catalog.
- Normalize the existing snake_case JSON/schema fields at the catalog boundary: `connection_uri` to `connectionUri`, `guild_id` to `guildId`, `bot_id` to `botId`, `database_name` to `databaseName`, and `thread_collection_name` to `threadCollectionName`.
- Decide and document the canonical single-tenant slug. `default` is preferable to an empty slug because it makes `getBySlug()` and persisted share records unambiguous.
- `JsonTenantCatalog` and `SingleTenantCatalog` must not construct MongoDB clients. The legacy `jsonSource.ts` and `monoTenantMongodb.ts` still do so and must be removed from the active import graph.
- `handleInjectTenant` and `handleTenancyAuthorization` still use `locals.Tenant` and `Tenant.getPermissionsLevel()`. They must populate and consume `locals.tenantContext` instead.
- `MongoThreadRepository` currently implements only `findById`; implement the remaining methods before migrating remote functions and page loads.
- The authorization service currently contains only an interface. Add the concrete implementation and move the existing permission cache/database lookup into it.
- Migrate all direct MongoDB callers, including the logs routes, sharing remote functions, `@me`, authenticated layout/tenancy remotes, and the share route.
- Fix path casing for `TenantContext` and remove any stale `Tenant` declaration from `app.d.ts`. Keep server-only connection details out of serialized page data by using `PublicTenant`.
- Make client caching concurrency-safe. Concurrent `getClient()` calls for the same tenant must not create multiple clients. Define application shutdown behavior for the provider/connection manager.

The migration should have a compile-clean checkpoint after provider construction, another after hook/context migration, and a final checkpoint after legacy API removal. Do not remove compatibility modules until a repository-wide search finds no imports of `Tenant`, `mongoClient`, `mongoThreadCollection`, `getMongodbClientFromId`, or direct tenant collection access in routes.

## Future catalog providers

The catalog abstraction is intentionally independent of MongoDB. Future providers may load tenant metadata from SQLite, PostgreSQL, MongoDB, an HTTP service, or another configuration store without changing request hooks or repositories.

All catalog providers implement the same contract:

```typescript
export interface TenantCatalog {
	getBySlug(slug: string): Promise<TenantDefinition | undefined>;
	getById(id: string): Promise<TenantDefinition | undefined>;
	list(): Promise<readonly TenantDefinition[]>;
	listByGuildIds(guildIds: readonly string[]): Promise<readonly TenantDefinition[]>;
}
```

Recommended provider responsibilities:

- `JsonTenantCatalog`: read one configured file at startup, validate with Zod, normalize field names, and index by ID and slug.
- `SingleTenantCatalog`: expose one normalized definition from environment variables. It must not instantiate a MongoDB client.
- `SqliteTenantCatalog`: query a local SQLite catalog database. Use prepared statements, map rows to `TenantDefinition`, and close the SQLite handle during shutdown.
- `PostgresTenantCatalog`: query a PostgreSQL catalog database through a small catalog-specific pool. Parameterize queries, map rows to `TenantDefinition`, and close the pool during shutdown.
- `MongoTenantCatalog`: use a separate catalog MongoDB connection if tenant metadata is stored in MongoDB. Do not reuse tenant data connections implicitly.

Catalog database credentials belong to the catalog provider configuration. Tenant `connectionUri` values may be stored as raw connection URIs in catalog records, but they are runtime connection details and must remain server-only. They must never be returned to routes as public data or serialized to the browser.

Add a provider factory that infers the catalog implementation from the configured environment variables in one place. For example, `TENANT_JSON` selects `JsonTenantCatalog`, `TENANT_POSTGRES_URI` selects `PostgresTenantCatalog`, and the absence of multitenant catalog variables selects `SingleTenantCatalog`. Define and validate precedence if more than one catalog variable is set. The factory should make the catalog provider and its lifecycle explicit, for example:

```typescript
interface ManagedTenantCatalog extends TenantCatalog {
	close(): Promise<void>;
}
```

The tenant catalog connection and the per-tenant MongoDB connection manager are separate resources. A PostgreSQL catalog pool must not be confused with a tenant MongoDB client, and catalog lookup must not open every tenant database.

Refresh semantics depend on the catalog implementation:

- `JsonTenantCatalog` reads and validates its file once at startup. It does not reread the file during requests.
- `SingleTenantCatalog` resolves its environment-based definition once at startup. Environment changes require an application restart.
- Database-backed catalogs query their catalog database on lookup. They may use a bounded cache for performance, but the cache must have an explicit TTL or invalidation policy and must not become an implicit startup snapshot.

Tests must cover startup-only loading for JSON and single-tenant catalogs, database lookup behavior, cache hits and expiry/invalidation, unavailable catalog databases, malformed rows, duplicate IDs/slugs, and graceful shutdown.

## Test plan

### Unit tests

- Validate and normalize JSON, environment, SQLite-row, and PostgreSQL-row inputs.
- Reject duplicate tenant IDs and slugs consistently across all catalog providers.
- Verify `getById`, `getBySlug`, `list`, and `listByGuildIds`, including empty input and unknown values.
- Verify the single-tenant provider's canonical slug and required defaults such as the thread collection.
- Verify that catalog construction performs no tenant MongoDB client creation.
- Verify `MongoTenantConnectionManager` lazily creates one client per tenant, reuses it, handles missing connection URIs, does not create duplicate clients under concurrent calls, and closes all clients.
- Verify `TenantResolver` handles explicit slugs, unknown slugs, default candidates, and candidate ordering.
- Verify JSON and single-tenant catalogs do not reread their sources after construction, while database-backed catalogs query according to their configured cache policy.
- Verify authorization for guild membership, owner/admin/moderator/supporter roles, missing permission mappings, cache hits, and cache misses.
- Verify `MongoThreadRepository` selects the database and collection from the supplied tenant definition and implements every repository method.
- Verify public tenant conversion excludes `botId`, `connectionUri`, and other private configuration.

### Integration tests

- Build a provider with an in-memory or temporary catalog and a mocked connection manager.
- Exercise the complete authenticated flow: session identity, guild loading, tenant resolution, authorization, `TenantContext`, repository call, and response.
- Exercise single-tenant and JSON multitenant startup independently and confirm that only the selected catalog is initialized.
- Exercise SQLite and PostgreSQL catalog providers against temporary databases or containers, including migrations, duplicate data, refresh, unavailable database, and shutdown behavior.
- Verify that tenant A cannot read tenant B's thread when both tenants are configured.
- Verify that a missing tenant referenced by a share record returns the intended error without creating a client for another tenant.

### Route and end-to-end tests

- Authenticated tenant URL with valid membership and sufficient permission.
- Unknown tenant slug returns `404`.
- Known tenant without guild membership returns `403`.
- Known tenant with insufficient application permission returns `403`.
- URL without a tenant selects the first authorized tenant, not merely the first guild match.
- Logs, thread detail, user search, sharing, and `@me` routes use `tenantContext` and repositories rather than direct MongoDB access.
- Shared thread access works with and without authentication according to the share record, enforces expiration, applies message redaction, and resolves the tenant by persisted tenant ID.
- Serialized page data contains public tenant fields only.

### Static and regression checks

- `pnpm check`
- `pnpm lint`
- `pnpm test`
- Repository-wide search for legacy symbols and direct collection access after each migration phase.
- Verify application shutdown closes catalog database handles and tenant MongoDB clients.

## New system flow diagram

```mermaid
flowchart TD
	A[Application startup] --> B{Catalog configuration}
	B -->|JSON file| C[JsonTenantCatalog]
	B -->|Environment| D[SingleTenantCatalog]
	B -->|SQLite| E[SqliteTenantCatalog]
	B -->|PostgreSQL| F[PostgresTenantCatalog]
	B -->|MongoDB| G[MongoTenantCatalog]
	C --> H[TenantProvider]
	D --> H
	E --> H
	F --> H
	G --> H
	H --> I[TenantConnectionManager]
	I --> J[Lazy per-tenant MongoDB clients]

	K[Incoming request] --> L[Request ID and logging]
	L --> M[Session authentication]
	M --> N[Discord identity and guilds]
	N --> O{Shared route?}
	O -->|No| P[Resolve by URL slug or authorized default]
	P --> Q[Verify guild membership]
	Q --> R[Calculate application permission]
	R --> S[Store TenantContext]
	O -->|Yes| T[Load share record and access rules]
	T --> U[Resolve tenant by persisted tenant ID]
	S --> V[Route or remote function]
	U --> V
	V --> W[ThreadRepository]
	W --> H
	H --> X[Resolve tenant database and collection]
	X --> Y[MongoDB query]
	Y --> Z[Redact, hydrate, and serialize response]
```

The final dependency rule remains:

> Routes receive `TenantContext`; repositories receive `TenantDefinition`; catalog providers discover metadata; the connection manager owns MongoDB clients; no route constructs or retrieves a MongoDB client directly.

## Confirmed implementation decisions

- Retain a temporary legacy `Tenant` adapter during migration checkpoints; remove it and all legacy APIs after every caller has moved to `TenantContext` and repositories.
- `TenantProvider` owns lifecycle shutdown through `close()`, closing both catalog resources and tenant MongoDB clients.
- Tenant connection creation coalesces concurrent requests by tenant ID so only one client is created for a tenant at a time.
- Catalog selection is explicit: configured catalog sources are mutually exclusive and startup fails with a clear error when multiple valid catalog variables are present.
- All route and remote MongoDB access moves behind repositories, including sharing and `@me` flows.
- Server-side library filenames use camelCase; Svelte component filenames continue using kebab-case.
- Catalog definitions normalize snake_case and camelCase input to camelCase output; single-tenant mode uses `id: "default"`, `slug: "default"`, and `threadCollectionName: "logs"`.

## Remaining architectural decisions

These decisions affect the runtime contract and should be confirmed before implementing the corresponding phase:

1. **Catalog refresh:** JSON and single-tenant catalogs load once at startup. Database-backed catalogs query on lookup and may use a bounded cache with an explicit TTL or invalidation mechanism.
2. **Catalog credential storage:** Catalog rows may contain raw tenant `connectionUri` values. Keep them server-only and exclude them from public tenant conversion and serialized route data.

The current implementation covers JSON and single-tenant catalogs. Database-backed catalogs remain future adapters behind the same `TenantCatalog` interface. The empty `sqliteSource.ts` is scaffolding only; it is not an existing tenant catalog implementation.

## Integration testing and live development with Testcontainers

### Goals

- Exercise the real MongoDB driver, catalog/provider, authorization service, and repositories against MongoDB rather than replacing database behavior with mocks.
- Keep integration tests isolated, repeatable, and safe to run in parallel.
- Reuse the checked-in fixtures without loading `test/mv-export-logs.json` into memory.
- Make local development start from a known MongoDB state while keeping the SvelteKit process hot-reloadable outside the container.

### Phase 1: Add the testcontainers foundation

Add the project dependencies through Mise-managed pnpm:

```text
testcontainers
@testcontainers/mongodb
```

Create a server-test helper under `src/lib/server/testing/` or `test/support/` that:

1. Starts one MongoDB container for the integration test project.
2. Uses the dynamically mapped host and port from the container, never `localhost:27017` or the Compose service name.
3. Creates a unique database name for each test file or test worker.
4. Exposes a typed connection URI, database name, and cleanup method.
5. Stops the container in Vitest global teardown even when setup or a test fails.

Prefer one container per Vitest worker and isolated databases per suite. If the testcontainers Vitest lifecycle cannot safely share a container between workers, disable parallelism for the integration project rather than sharing mutable databases.

### Phase 2: Make fixture seeding reusable

Extract the parsing and batching logic currently in `test/seed-mongodb.mjs` into a reusable test-support module. Keep the executable seed script as a thin command-line wrapper around it.

The reusable seeder should:

- stream balanced JSON objects from `mv-export-logs.json`;
- insert logs in bounded batches;
- insert `example-config.json` into the `config` collection;
- accept a target `Db` or connection details instead of hard-coding Compose hostnames;
- return inserted document counts for assertions;
- fail on malformed or incomplete documents;
- clear only the test database it owns.

Add fixture validation tests for document count, config insertion, log insertion, and rerunning the seed operation. Do not assert on the entire large export or print its contents in test output.

### Phase 3: Add a Vitest integration project

Extend `vite.config.ts` with a separate `integration` project or a dedicated config that:

- uses the Node environment;
- includes `src/**/*.integration.test.ts` or `test/integration/**/*.test.ts`;
- runs setup and teardown through the Testcontainers helper;
- does not run as part of the fast unit suite by default unless explicitly selected;
- supports a serial mode for local debugging and a worker-isolated mode in CI.

Recommended commands:

```text
pnpm test                 # unit and existing server tests
pnpm test:integration     # Testcontainers-backed integration tests
pnpm test:all             # unit plus integration tests
```

Use Vitest 5 APIs (`describe`, `it`, `beforeAll`, `afterAll`, `beforeEach`, `afterEach`, and `expect`). Avoid `vi.mock()` for MongoDB, repositories, catalogs, or authorization behavior in integration tests. Use fakes only for unrelated external systems such as Discord OAuth or S3 when the test does not target those systems.

### Phase 4: Test the tenant and repository runtime path

Build a real provider with:

- `JsonTenantCatalog` or an explicit in-memory catalog containing the test tenant;
- `MongoTenantConnectionManager` pointed at the Testcontainers URI;
- `DefaultTenantProvider`;
- `DefaultTenantAuthorizationService`;
- `MongoThreadRepository`.

Cover these integration scenarios:

- seeded config permissions produce OWNER, ADMIN, MODERATOR, and SUPPORTER access;
- REGULAR, ANYONE, empty roles, unknown roles, and owner IDs supplied only as roles do not grant tenant access;
- permission lookup uses the correct tenant database and bot ID;
- tenant A cannot read tenant B data;
- custom database and collection names are honored;
- thread list filters, counts, sorting, pagination, missing IDs, user lookups, and related-user deduplication work against real MongoDB;
- missing connection URIs and unavailable databases fail with explicit errors;
- concurrent permission and connection requests do not create duplicate clients or inconsistent results.

### Phase 5: Test request and shared-thread integration

Add request-level integration coverage around the hooks and route-facing contracts. Prefer calling the real resolver, authorization service, and repository with constructed request locals over mocking those modules.

Cover:

- valid tenant slug plus guild membership creates an authorized `TenantContext`;
- unknown slug returns `404`;
- known tenant without guild membership returns `403`;
- insufficient permission returns `403`;
- an omitted slug selects only an authorized tenant, not merely the first guild match;
- public tenant data excludes `botId`, `connectionUri`, and other private fields;
- shared-thread access resolves the persisted tenant ID and cannot fall back to another tenant;
- missing, disabled, expired, and unauthenticated-required shares return the intended errors;
- message redaction rules are applied after the repository returns the thread.

Discord API calls may use a small deterministic test adapter because they require an external service. The MongoDB path, tenant resolution, permission calculation, and repository calls should remain real.

### Phase 6: Separate live development from integration infrastructure

Refactor `dev.docker-compose.yml` into an infrastructure workflow:

- keep `mongo` persistent with a healthcheck;
- keep `mongo-seed` as an explicit repeatable reset command, not an always-required app dependency during every hot reload;
- mount `test/` read-only for fixture access;
- use `mongodb://mongo:27017/modmail_bot` only inside Compose;
- run SvelteKit through the host Mise toolchain with `pnpm dev`, or use a dedicated Node 26 dev container with the source tree and pnpm store mounted;
- preserve the app’s `TENANT_JSON`, SQLite, and OAuth development environment values in a documented `.env.development` file rather than embedding secrets in the Compose file.

Recommended local workflow:

```text
docker compose -f dev.docker-compose.yml up -d mongo
docker compose -f dev.docker-compose.yml run --rm mongo-seed
mise exec -- pnpm dev -- --host 0.0.0.0
```

Add a separate `mongo-reset` command or Compose profile that removes and reseeds only the development database. The normal live-development command must not destroy the persistent volume unexpectedly.

Investigate the current `docker compose -f dev.docker-compose.yml up` exit before changing application behavior. Capture the failing service logs, then validate in order: Compose config parsing, Mongo healthcheck, seed script connection/import, seed exit status, and app startup. A failed one-shot seed must prevent the app from starting with a misleading empty database.

### Phase 7: CI and validation checkpoints

Add CI jobs or scripts in this order:

1. `pnpm check` and focused unit tests.
2. Testcontainers integration tests with Docker available.
3. `pnpm lint` and `pnpm test:all`.

Use deterministic cleanup and collect container logs on failure. Do not depend on a developer’s local MongoDB, Compose volume, host port, or environment file in CI.

The implementation is complete when:

- the integration suite passes with no MongoDB service running before the test command;
- the same suite can run repeatedly without data leaking between tests;
- the large fixture is streamed rather than fully loaded;
- live development supports hot reload without rebuilding the production image;
- the Compose seed flow is explicit, observable, and repeatable;
- tenant isolation and authorization bypass tests pass against real MongoDB.