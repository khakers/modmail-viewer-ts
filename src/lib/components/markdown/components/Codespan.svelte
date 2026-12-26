<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Tokens } from 'marked';

	let { children, node }: { children: Snippet; node: Tokens.Codespan } = $props();
</script>

<span class="bg-primary-foreground text-primary rounded-md border px-1 py-0.5 font-mono text-sm">
	<code>
		{node.text}
	</code>
</span>

<style>
</style>
