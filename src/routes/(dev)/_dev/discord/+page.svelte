<script lang="ts">
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>Discord mock controls</title></svelte:head>

<main class="mx-auto max-w-6xl space-y-8 p-8">
	<div>
		<h1 class="text-3xl font-bold">Discord mock controls</h1>
		<p class="text-muted-foreground">
			Changes apply to the next server-side Discord request. Mock bearer tokens are
			local-only.
		</p>
		<a class="text-sm underline" href={resolve('/_dev/tenants')}>Open tenant diagnostics</a>
	</div>

	<form method="POST" action="?/reset">
		<button class="rounded border px-3 py-2" type="submit">Reset fixtures</button>
	</form>

	<section class="space-y-4">
		<h2 class="text-xl font-semibold">Users</h2>
		<div class="grid gap-4 md:grid-cols-2">
			{#each data.users as user (user.id)}
				<article class="space-y-3 rounded border p-4">
					<div class="flex items-center justify-between gap-3">
						<div>
							<strong>{user.global_name ?? user.username}</strong>
							<div class="text-sm">{user.id}</div>
						</div>
						<a
							class="rounded border px-3 py-2"
							href={resolve(`/_dev/discord/login?user=${user.id}`)}>Log in</a
						>
					</div>
					<form class="space-y-2" method="POST" action="?/setUser">
						<input type="hidden" name="userId" value={user.id} />
						<label class="block"
							>Username <input
								class="w-full rounded border p-2"
								name="username"
								value={user.username}
							/></label
						>
						<label class="block"
							>Global name <input
								class="w-full rounded border p-2"
								name="globalName"
								value={user.global_name ?? ''}
							/></label
						>
						<button class="rounded border px-3 py-2" type="submit">Save user</button>
					</form>
					<form method="POST" action="?/setDefault">
						<input type="hidden" name="userId" value={user.id} />
						<button class="rounded border px-3 py-2" type="submit"
							>Use as default login</button
						>
					</form>
				</article>
			{/each}
		</div>
	</section>

	<section class="space-y-4">
		<h2 class="text-xl font-semibold">Guild memberships and roles</h2>
		{#each data.users as user (user.id)}
			<div class="space-y-3 rounded border p-4">
				<h3 class="font-semibold">{user.global_name ?? user.username}</h3>
				{#each data.guilds as guild (`${user.id}-${guild.guild.id}`)}
					{@const membership = data.memberships[user.id]?.[guild.guild.id]}
					<div
						class="grid gap-3 border-t pt-3 md:grid-cols-[1fr_2fr_auto] md:items-center"
					>
						<div>
							<strong>{guild.guild.name}</strong>
							<div class="text-sm">{guild.guild.id}</div>
						</div>
						<form class="space-y-2" method="POST" action="?/setMembership">
							<input type="hidden" name="userId" value={user.id} />
							<input type="hidden" name="guildId" value={guild.guild.id} />
							<label class="block"
								>Role IDs (comma-separated)
								<input
									class="w-full rounded border p-2"
									name="roles"
									value={membership?.roles.join(',') ?? ''}
									placeholder="No roles"
								/>
							</label>
							<button class="rounded border px-3 py-2" type="submit"
								>{membership ? 'Save roles' : 'Add membership'}</button
							>
						</form>
						{#if membership}
							<form method="POST" action="?/removeMembership">
								<input type="hidden" name="userId" value={user.id} />
								<input type="hidden" name="guildId" value={guild.guild.id} />
								<button class="rounded border px-3 py-2" type="submit"
									>Remove</button
								>
							</form>
						{/if}
					</div>
				{/each}
			</div>
		{/each}
	</section>
</main>
