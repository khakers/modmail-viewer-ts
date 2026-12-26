<script lang="ts">
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>Mock Discord login</title></svelte:head>

<main class="mx-auto max-w-xl space-y-6 p-8">
	<h1 class="text-3xl font-bold">Mock Discord login</h1>
	<p>Select a checked-in fixture user to create a normal application session.</p>
	<div class="space-y-3">
		{#each data.users as user (user.id)}
			<form method="POST">
				<input type="hidden" name="userId" value={user.id} />
				<button
					class="flex w-full items-center justify-between rounded border p-4 text-left"
					type="submit"
				>
					<span
						><strong>{user.global_name ?? user.username}</strong><br /><small
							>{user.username} · {user.id}</small
						></span
					>
					<span>Log in</span>
				</button>
			</form>
		{/each}
	</div>
	<a class="underline" href={resolve('/_dev/discord')}>Open mock controls</a>
</main>
