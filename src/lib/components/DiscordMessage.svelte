<script lang="ts">
	import Markdown from '#lib/components/markdown/markdown.svelte';
	import * as Avatar from '#lib/components/ui/avatar/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import type { Message } from '#lib/modmail';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { CircleQuestionMark, ShieldUserIcon, StickyNote } from '@lucide/svelte';
	import BotMessageSquare from '@lucide/svelte/icons/bot-message-square';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import VenetianMask from '@lucide/svelte/icons/venetian-mask';
	import { isToday } from 'date-fns';
	import MessageAttachments from './MessageAttachments.svelte';
	import ProfileHoverCard from './modmail/profile-hover-card.svelte';

	const {
		message,
		showUserProfile
	}: { message: Omit<Message, 'timestamp'> & { timestamp: Date }; showUserProfile: boolean } =
		$props();

	const messageDateFormatterLong = $derived(
		new Intl.DateTimeFormat(getLocale(), {
			dateStyle: isToday(message.timestamp) ? undefined : 'short',
			timeStyle: 'short'
		})
	);

	const messageTimeFormatter = $derived(
		new Intl.DateTimeFormat(getLocale(), {
			timeStyle: 'short'
		})
	);
</script>

<div class="group/message hover:bg-accent flex flex-col items-start ps-16 pt-1 text-sm">
	<!-- Show if the previous message was sent more than 5 minutes ago -->
	<!-- current message minus 5 minutes is after the previous message -->
	<!-- User profile  -->
	{#if showUserProfile}
		<div class="flex items-baseline gap-2">
			<ProfileHoverCard user={message.author}>
				<div class="absolute left-8">
					<Avatar.Root>
						<Avatar.Image
							src={message.author.avatar_url ?? undefined}
							alt={message.author.name?.[0] ?? '?'}
						/>
						<Avatar.Fallback>{message.author.name?.[0] ?? '?'}</Avatar.Fallback>
					</Avatar.Root>
				</div>
				<span class="text-xl font-semibold">{message.author.name}</span>
			</ProfileHoverCard>
			<time datetime={message.timestamp.toISOString()}>
				{messageDateFormatterLong.format(message.timestamp)}
			</time>
			<!-- message type badges -->
			<div class="flex flex-row gap-x-1 align-baseline">
				{#if message.author.mod}
					<Badge variant="destructive">
						<ShieldUserIcon />{m.salty_game_jaguar_slurp()}
					</Badge>
				{/if}
				{#if message.type === 'system'}
					<Badge variant="secondary">
						<BotMessageSquare />{m.basic_calm_tuna_flip()}
					</Badge>
				{:else if message.type === 'internal'}
					<Badge variant="secondary">
						<EyeOff />{m.tidy_such_mole_dance()}
					</Badge>
				{:else if message.type === 'anonymous'}
					<Badge variant="secondary">
						<VenetianMask />{m.broad_active_pony_savor()}
					</Badge>
				{:else if message.type === 'note'}
					<Badge variant="secondary">
						<StickyNote /> Note
					</Badge>
				{/if}
			</div>
		</div>
	{:else}
		<div class="invisible absolute left-5 group-hover/message:visible">
			<time datetime={message.timestamp.toISOString()} class="text-xs">
				{messageTimeFormatter.format(message.timestamp)}
			</time>
		</div>
	{/if}
	<div class="">
		<div class="text-base">
			{#if message.content.length === 0}
				<span class="flex gap-1">
					<CircleQuestionMark />
					<em class="text-muted-foreground">{m.round_teal_jan_bump()}</em>
				</span>
			{:else}
				<Markdown content={message.content} type="extended" />
			{/if}
		</div>
	</div>
	{#if message.attachments}
		<div class="max-w-150">
			<MessageAttachments attachments={message.attachments} />
		</div>
	{/if}
</div>
