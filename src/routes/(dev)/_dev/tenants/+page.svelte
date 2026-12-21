<script lang="ts">
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>Tenant diagnostics</title></svelte:head>

<main class="mx-auto max-w-6xl space-y-8 p-8">
	<header class="space-y-2">
		<h1 class="text-3xl font-bold">Tenant diagnostics</h1>
		<p class="text-muted-foreground">
			Development-only view of configured tenants and how your Discord roles map to Modmail
			permissions. Connection strings are never displayed.
		</p>
		<p class="text-sm">Signed-in Discord user: <code>{data.discordUserId}</code></p>
	</header>

	<section class="space-y-3">
		<h2 class="text-xl font-semibold">Discord guilds on your account</h2>
		{#if data.userGuilds.length}
			<ul class="grid gap-2 md:grid-cols-2">
				{#each data.userGuilds as guild (guild.id)}
					<li class="rounded border p-3">
						<strong>{guild.name}</strong>
						<div class="text-sm">{guild.id}</div>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="rounded border p-3">No guilds were returned for this account.</p>
		{/if}
	</section>

	<section class="space-y-4">
		<h2 class="text-xl font-semibold">Configured tenants ({data.tenants.length})</h2>
		{#if data.tenants.length === 0}
			<p class="rounded border p-4">No tenants are configured.</p>
		{/if}

		{#each data.tenants as tenant (tenant.id)}
			<article class="space-y-5 rounded border p-5">
				<header class="flex flex-wrap items-start justify-between gap-3">
					<div>
						<h3 class="text-lg font-semibold">
							{tenant.title ?? tenant.name ?? tenant.slug}
						</h3>
						<p class="text-sm">{tenant.description ?? tenant.slug}</p>
					</div>
					<p class="rounded border px-3 py-1 text-sm font-medium">
						{#if tenant.authorized}
							Authorized: {tenant.permissionLevel}
						{:else}
							Not authorized
						{/if}
					</p>
				</header>

				<dl class="grid gap-x-6 gap-y-2 text-sm md:grid-cols-2">
					<div>
						<dt class="font-semibold">Tenant ID</dt>
						<dd>{tenant.id}</dd>
					</div>
					<div>
						<dt class="font-semibold">Slug</dt>
						<dd>{tenant.slug}</dd>
					</div>
					<div>
						<dt class="font-semibold">Guild ID</dt>
						<dd>{tenant.guildId}</dd>
					</div>
					<div>
						<dt class="font-semibold">Bot ID</dt>
						<dd>{tenant.botId}</dd>
					</div>
					<div>
						<dt class="font-semibold">Database</dt>
						<dd>{tenant.databaseName ?? '(default database)'}</dd>
					</div>
					<div>
						<dt class="font-semibold">Thread collection</dt>
						<dd>{tenant.threadCollectionName}</dd>
					</div>
				</dl>

				<section class="space-y-2 border-t pt-4">
					<h4 class="font-semibold">Discord membership</h4>
					{#if tenant.membership === 'member'}
						<p>Membership found. Discord roles IDs returned:</p>
						{#if tenant.roles.length}
							<ul class="flex flex-wrap gap-2">
								{#each tenant.roles as role (role)}
									<li class="rounded border px-2 py-1 text-sm">{role}</li>
								{/each}
							</ul>
						{:else}
							<p class="text-sm">No roles returned for this guild membership.</p>
						{/if}
					{:else if tenant.membership === 'not-member'}
						<p>The Discord API did not find your account in this tenant's guild.</p>
					{:else}
						<p class="text-destructive">{tenant.guildMembershipError}</p>
					{/if}
				</section>

				<section class="space-y-2 border-t pt-4">
					<h4 class="font-semibold">Configured permission IDs</h4>
					{#if tenant.permissionConfigStatus === 'error'}
						<p class="text-destructive">{tenant.permissionConfigError}</p>
					{:else if tenant.permissionConfigStatus === 'missing'}
						<p>No config documents were found in this tenant database.</p>
					{:else if tenant.permissionConfigStatus === 'bot-id-mismatch'}
						<p class="text-destructive">
							No config document matches the tenant bot ID <code>{tenant.botId}</code
							>.
						</p>
						<p class="text-sm">
							The config documents below are not used to resolve this tenant's
							permissions. Check the configured bot ID and the document's <code
								>bot_id</code
							>.
						</p>
						{#each tenant.availableConfigs as config, index (`${config.botId}-${index}`)}
							<div class="space-y-2 rounded border p-3">
								<p class="text-sm">
									Config bot ID: <code>{config.botId}</code> ({config.botIdType})
								</p>
								{#if config.permissionConfig}
									<dl class="grid gap-2 md:grid-cols-2">
										{#each Object.entries(config.permissionConfig) as [level, ids] (level)}
											<div class="rounded bg-muted/40 p-3">
												<dt class="font-medium">{level}</dt>
												<dd class="break-words text-sm">
													{ids.length ? ids.join(', ') : '(none)'}
												</dd>
											</div>
										{/each}
									</dl>
								{:else}
									<p class="text-sm">
										This config document has no level_permissions.
									</p>
								{/if}
							</div>
						{/each}
					{:else if tenant.permissionConfig}
						<dl class="grid gap-2 md:grid-cols-2">
							{#each Object.entries(tenant.permissionConfig) as [level, ids] (level)}
								<div class="rounded bg-muted/40 p-3">
									<dt class="font-medium">{level}</dt>
									<dd class="break-words text-sm">
										{ids.length ? ids.join(', ') : '(none)'}
									</dd>
								</div>
							{/each}
						</dl>
						<p class="text-sm">
							Matched rule:
							<strong>{tenant.matchedPermissionLevel ?? 'unknown'}</strong>
						</p>
						<p class="text-sm">
							Effective tenant permission:
							<strong>{tenant.permissionLevel ?? 'not authorized'}</strong>
						</p>
					{:else}
						<p>
							A matching config document was found, but it has no level_permissions
							field.
						</p>
					{/if}
				</section>
			</article>
		{/each}
	</section>
</main>
