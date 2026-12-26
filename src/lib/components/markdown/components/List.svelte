<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<!-- ul children of this element should have ml-1 -->
<ul class="foo list-inside list-disc [&_ul]:ml-1 [&_ul]:list-[circle] [&>li]:leading-tight">
	{@render children()}
</ul>

<style>
</style>
