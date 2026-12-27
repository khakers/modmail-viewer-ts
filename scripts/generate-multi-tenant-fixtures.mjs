import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(
	dirname(fileURLToPath(import.meta.url)),
	'..',
	'test',
	'fixtures',
	'multi-tenant'
);
const tenantRoot = join(root, 'tenants');

const tenantSpecs = [
	{
		id: 'acme-support',
		slug: 'acme',
		name: 'Acme & Sons Support',
		title: 'Acme Support',
		description: 'A compact support queue for a small fictional software company.',
		guildId: '700000000000000001',
		botId: '710000000000000001',
		databaseName: 'modmail_fixture_acme',
		threadCount: 8
	},
	{
		id: 'short',
		slug: 'short',
		name: 'Q',
		title: 'Q',
		description: 'The intentionally short-name tenant.',
		guildId: '700000000000000002',
		botId: '710000000000000002',
		databaseName: 'modmail_fixture_short',
		threadCount: 14
	},
	{
		id: 'international-society',
		slug: 'experimental-society',
		name: 'The International Society for Experimental Cartography, Language, and Tea',
		title: 'ISECLT Member Services',
		description:
			'A long-name tenant used to exercise navigation, truncation, search, and tenant switching.',
		guildId: '700000000000000003',
		botId: '710000000000000003',
		databaseName: 'modmail_fixture_society',
		threadCount: 36
	},
	{
		id: 'pixel-harbor',
		slug: 'pixel-harbor',
		name: 'Pixel Harbor Community',
		title: 'Pixel Harbor',
		description:
			'A busy community queue with recurring users and a broad mix of conversations.',
		guildId: '700000000000000004',
		botId: '710000000000000004',
		databaseName: 'modmail_fixture_pixel_harbor',
		threadCount: 120
	},
	{
		id: 'northstar-enterprise',
		slug: 'northstar-enterprise',
		name: 'Northstar Enterprise Customer Operations',
		title: 'Northstar Enterprise Operations',
		description:
			'A large synthetic tenant for pagination, dashboards, filtering, and performance-oriented development.',
		guildId: '700000000000000005',
		botId: '710000000000000005',
		databaseName: 'modmail_fixture_northstar',
		threadCount: 320
	}
];

const staffNames = [
	{ name: 'Mara Support', idOffset: '01', discriminator: '0', role: 'owner' },
	{ name: 'Devon Queue', idOffset: '02', discriminator: '0', role: 'admin' },
	{ name: 'Priya Moderator', idOffset: '05', discriminator: '0', role: 'moderator' },
	{ name: 'Sam Helper', idOffset: '06', discriminator: '1004', role: 'supporter' }
];

const userNames = [
	'Alex Rivera',
	'Bea Okafor',
	'Casey Nguyen',
	'Drew Sinclair',
	'Emi Watanabe',
	"Finn O'Rourke",
	'Gray Morgan',
	'Harper Singh',
	'Indigo Chen',
	'Jordan Bell',
	'Kai Petrov',
	'Lee Santos'
];

await mkdir(tenantRoot, { recursive: true });

const tenants = [];
const manifest = [];

for (const [tenantIndex, spec] of tenantSpecs.entries()) {
	const directory = join(tenantRoot, spec.slug);
	await mkdir(directory, { recursive: true });

	const t = BigInt(tenantIndex + 1);
	const adminRoleId = String(760000000000000000n + t * 1000n + 1n);
	const moderatorRoleId = String(760000000000000000n + t * 1000n + 2n);
	const supporterRoleId = String(760000000000000000n + t * 1000n + 3n);
	const logChannelId = String(720000000000000000n + t);
	const mainCategoryId = String(730000000000000000n + t);

	const staff = staffNames.map((entry) =>
		user(
			`${tenantIndex + 1}${entry.idOffset}`,
			entry.name,
			entry.discriminator,
			true,
			`https://example.invalid/avatars/${tenantIndex + 1}${entry.idOffset}.png`
		)
	);
	const users = userNames.map((name, index) => {
		const idSuffix = `${tenantIndex + 1}9${String(index + 1).padStart(2, '0')}`;
		return user(
			idSuffix,
			name,
			index === 1 ? '2001' : '0',
			false,
			index === 2 ? null : `https://example.invalid/avatars/${idSuffix}.png`
		);
	});

	const config = {
		_id: { $oid: `65${String(tenantIndex + 1).padStart(22, '0')}` },
		bot_id: { $numberLong: spec.botId },
		log_channel_id: { $numberLong: logChannelId },
		main_category_id: { $numberLong: mainCategoryId },
		level_permissions: {
			OWNER: [staff[0].id],
			ADMINISTRATOR: [adminRoleId],
			MODERATOR: [moderatorRoleId],
			SUPPORTER: [supporterRoleId],
			REGULAR: [-1]
		},
		snippets: {
			welcome: `Welcome to ${spec.title}!`,
			status: 'Thanks for contacting the fictional support team. We will follow up shortly.'
		},
		aliases: {
			close: '"close Resolved by the support team"'
		}
	};

	const logs = Array.from({ length: spec.threadCount }, (_, threadIndex) =>
		createThread(spec, tenantIndex, threadIndex, mainCategoryId, staff, users)
	);

	await writeFile(join(directory, 'config.json'), `${JSON.stringify(config, null, 2)}\n`);
	await writeFile(
		join(directory, 'logs.jsonl'),
		`${logs.map((log) => JSON.stringify(log)).join('\n')}\n`
	);

	const relativeDirectory = `tenants/${spec.slug}`;
	manifest.push({
		id: spec.id,
		slug: spec.slug,
		database_name: spec.databaseName,
		config_path: `${relativeDirectory}/config.json`,
		logs_path: `${relativeDirectory}/logs.jsonl`,
		thread_count: spec.threadCount
	});
	tenants.push({
		id: spec.id,
		slug: spec.slug,
		name: spec.name,
		title: spec.title,
		description: spec.description,
		connection_uri: `mongodb://localhost:27017/${spec.databaseName}`,
		guild_id: spec.guildId,
		bot_id: spec.botId,
		database_name: spec.databaseName,
		thread_collection_name: 'logs'
	});
}

await writeFile(join(root, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
await writeFile(join(root, 'tenant-catalog.json'), `${JSON.stringify(tenants, null, 2)}\n`);
await writeFile(
	join(root, 'tenant-catalog-host.json'),
	`${JSON.stringify(
		tenants.map((tenant) => ({
			...tenant,
			connection_uri: tenant.connection_uri.replace(
				'mongodb://localhost',
				'mongodb://host.docker.internal'
			)
		})),
		null,
		2
	)}\n`
);

function createThread(spec, tenantIndex, threadIndex, mainCategoryId, staff, users) {
	const userIndex = (threadIndex + tenantIndex) % users.length;
	const userAccount = users[userIndex];
	const isStaffOpened = threadIndex % 3 === 1;
	const creator = isStaffOpened ? staff[threadIndex % staff.length] : userAccount;
	const messageCount =
		threadIndex === 0 || threadIndex % 17 === 0
			? 0
			: threadIndex % 9 === 0
				? 18
				: threadIndex === 1 || threadIndex === 4
					? 6
					: 2 + (threadIndex % 5);
	const open = threadIndex % 4 !== 0;
	const timestampMode = threadIndex === 6 ? 'seconds' : threadIndex === 7 ? 'iso' : 'micros';
	const createdMs = Date.UTC(
		2025,
		tenantIndex,
		1 + (threadIndex % 27),
		8 + (threadIndex % 10),
		threadIndex % 60
	);
	const created = new Date(createdMs);
	const threadId = `${spec.slug}-${String(threadIndex + 1).padStart(4, '0')}`;
	const channelId = String(
		740000000000000000n + BigInt(tenantIndex) * 10000n + BigInt(threadIndex + 1)
	);
	const dmChannelId = String(
		750000000000000000n + BigInt(tenantIndex) * 10000n + BigInt(userIndex + 1)
	);
	const firstMessageId = messageSnowflake(tenantIndex, threadIndex, 0);

	const messages = Array.from({ length: messageCount }, (_, messageIndex) =>
		createMessage(
			spec,
			tenantIndex,
			threadIndex,
			messageIndex,
			threadId,
			channelId,
			firstMessageId,
			createdMs,
			timestampMode,
			staff,
			userAccount
		)
	);

	const thread = {
		_id: threadId,
		key: threadId,
		open,
		created_at: formatTimestamp(created, timestampMode, microsFor(threadIndex, 0)),
		closed_at: open
			? null
			: formatTimestamp(
					new Date(createdMs + (messageCount + 2) * 5 * 60_000 + 3_600_000),
					timestampMode,
					microsFor(threadIndex, messageCount + 1)
				),
		channel_id: channelId,
		dm_channel_id: dmChannelId,
		guild_id: spec.guildId,
		bot_id: spec.botId,
		recipient: userAccount,
		creator,
		closer: open ? null : staff[(threadIndex + 1) % staff.length],
		messages
	};

	if (open) {
		if (threadIndex === 1 || threadIndex % 29 === 1) {
			thread.nsfw = true;
			thread.title = threadTitle(spec, threadIndex, userAccount);
		}
		if (threadIndex === 2 || threadIndex % 23 === 2) {
			const snoozeStartMs = createdMs + messageCount * 5 * 60_000 + 60_000;
			const snoozeForSeconds = 3600;
			thread.snoozed = true;
			thread.snooze_start = { $date: new Date(snoozeStartMs).toISOString() };
			thread.snooze_for = snoozeForSeconds;
			thread.snooze_until = {
				$date: new Date(snoozeStartMs + snoozeForSeconds * 1000).toISOString()
			};
			thread.snooze_data = {
				category_id: mainCategoryId,
				channel_name: userAccount.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
				snoozed_by: staff[0].name,
				snooze_command: '?snooze 1h'
			};
		}
	} else {
		thread.title = threadTitle(spec, threadIndex, userAccount);
		thread.close_message =
			threadIndex === 0
				? null
				: threadIndex % 3 === 0
					? 'Resolved after confirming the account change.'
					: 'Thanks for reaching out; this has been resolved.';
		thread.silent_close = threadIndex % 8 === 0;
		thread.scheduled_close = threadIndex % 8 === 4;
	}

	return thread;
}

function createMessage(
	spec,
	tenantIndex,
	threadIndex,
	messageIndex,
	threadId,
	channelId,
	firstMessageId,
	createdMs,
	timestampMode,
	staff,
	userAccount
) {
	const isUser = messageIndex === 0 || (messageIndex >= 6 && messageIndex % 4 === 2);
	const author = isUser ? userAccount : staff[(threadIndex + messageIndex) % staff.length];
	const type = isUser ? 'thread_message' : staffMessageType(messageIndex);
	const msgDate = new Date(createdMs + (messageIndex + 1) * 5 * 60_000);
	const messageId = messageSnowflake(tenantIndex, threadIndex, messageIndex);
	const content = isUser
		? userMessage(threadIndex, messageIndex)
		: staffMessage(spec, threadIndex, messageIndex, type);

	const attachments = createAttachments(
		spec,
		tenantIndex,
		threadIndex,
		messageIndex,
		threadId,
		messageId,
		msgDate
	);

	const hasReplyContext = threadIndex === 2 && messageIndex === 1;
	const message = {
		timestamp: formatTimestamp(
			msgDate,
			timestampMode,
			microsFor(threadIndex, messageIndex + 1)
		),
		message_id: messageId,
		author,
		content,
		type,
		attachments,
		messageReference: hasReplyContext
			? {
					message_id: { $numberLong: firstMessageId },
					channel_id: { $numberLong: channelId },
					guild_id: { $numberLong: spec.guildId },
					type: 'default'
				}
			: null,
		messageSnapshots: hasReplyContext
			? [
					{
						type: 'default',
						content: 'Forwarded user context from guild channel.',
						attachments: [],
						timestamp: { $date: new Date(createdMs - 3_600_000).toISOString() },
						editedTimestamp: null
					}
				]
			: []
	};

	if (type === 'anonymous' && (threadIndex === 1 || threadIndex % 5 === 1)) {
		message.edited = true;
	}

	return message;
}

function staffMessageType(messageIndex) {
	if (messageIndex === 1) return 'thread_message';
	if (messageIndex === 2) return 'internal';
	if (messageIndex === 3) return 'note';
	if (messageIndex === 4) return 'anonymous';
	if (messageIndex === 5) return 'system';
	const cycle = ['thread_message', 'internal', 'note', 'anonymous'];
	return cycle[messageIndex % cycle.length];
}

function createAttachments(
	spec,
	tenantIndex,
	threadIndex,
	messageIndex,
	threadId,
	messageId,
	msgDate
) {
	if (messageIndex !== 1) return [];

	const attachments = [];
	const pushId = () => ({
		$numberLong: attachmentSnowflake(tenantIndex, threadIndex, messageIndex, attachments.length)
	});

	if (threadIndex === 1 || threadIndex % 6 === 4) {
		const filename = `${spec.slug}-screenshot-${threadIndex + 1}.png`;
		attachments.push({
			id: pushId(),
			filename,
			is_image: true,
			size: 2048 + threadIndex,
			url: `https://example.invalid/fixtures/${spec.slug}/${threadIndex + 1}.png`,
			content_type: 'image/png',
			description: 'Synthetic S3 archived screenshot',
			type: 'openmodmail_s3_v1',
			width: 1280,
			height: 720,
			s3: {
				archived: true,
				bucket: 'modmail-attachments',
				key: `modmail/${spec.botId}/attachments/${threadId}/${messageId}_${filename}`,
				archived_at: { $date: new Date(msgDate.getTime() + 1_000).toISOString() }
			}
		});
		if (threadIndex === 1) {
			attachments.push({
				id: pushId(),
				filename: `${spec.slug}-receipt-${threadIndex + 1}.pdf`,
				is_image: false,
				size: 4096 + threadIndex,
				url: `https://example.invalid/fixtures/${spec.slug}/${threadIndex + 1}.pdf`,
				content_type: 'application/pdf',
				description: null,
				type: 'openmodmail_discord_v1',
				width: null,
				height: null
			});
		}
	} else if (threadIndex === 2 || (threadIndex % 13 === 0 && threadIndex > 0)) {
		attachments.push({
			id: pushId(),
			filename: `${spec.slug}-legacy-${threadIndex + 1}.png`,
			is_image: true,
			size: 1536 + threadIndex,
			url: `https://example.invalid/fixtures/${spec.slug}/legacy-${threadIndex + 1}.png`,
			content_type: 'image/png'
		});
		if (threadIndex === 2) {
			attachments.push({
				id: pushId(),
				filename: `${spec.slug}-legacy-${threadIndex + 1}.bin`,
				is_image: false,
				url: `https://example.invalid/fixtures/${spec.slug}/legacy-${threadIndex + 1}.bin`
			});
		}
	} else if (threadIndex === 3 || threadIndex % 6 === 3) {
		attachments.push({
			id: pushId(),
			filename: `${spec.slug}-discord-${threadIndex + 1}.png`,
			is_image: true,
			size: 3072 + threadIndex,
			url: `https://example.invalid/fixtures/${spec.slug}/discord-${threadIndex + 1}.png`,
			content_type: 'image/png',
			description: 'Synthetic Discord attachment',
			type: 'openmodmail_discord_v1',
			width: 1280,
			height: 720
		});
	}

	return attachments;
}

function messageSnowflake(tenantIndex, threadIndex, messageIndex) {
	return String(
		810000000000000000n +
			BigInt(tenantIndex) * 1000000n +
			BigInt(threadIndex + 1) * 100n +
			BigInt(messageIndex + 1)
	);
}

function attachmentSnowflake(tenantIndex, threadIndex, messageIndex, attachmentIndex) {
	return String(
		800000000000000000n +
			BigInt(tenantIndex) * 1000000n +
			BigInt(threadIndex + 1) * 100n +
			BigInt(messageIndex + 1) * 10n +
			BigInt(attachmentIndex + 1)
	);
}

function microsFor(threadIndex, step) {
	return String((threadIndex * 7331 + step * 1013 + 12345) % 1_000_000).padStart(6, '0');
}

function formatTimestamp(date, mode, micros) {
	if (mode === 'iso') return date.toISOString();
	const base = date.toISOString().slice(0, 19).replace('T', ' ');
	if (mode === 'seconds') return `${base}+00:00`;
	return `${base}.${micros}+00:00`;
}

function threadTitle(spec, threadIndex, userAccount) {
	if (threadIndex % 17 === 0) return null;
	if (threadIndex % 11 === 0)
		return `${spec.title} account access and a very long searchable request title for ${userAccount.name}`;
	return [
		'Login help',
		'Billing question',
		'Bug report',
		'Feature suggestion',
		'Account settings'
	][threadIndex % 5];
}

function user(idSuffix, name, discriminator, mod, avatarUrl) {
	return {
		id: `9000000000000${idSuffix}`,
		name,
		discriminator,
		avatar_url: avatarUrl,
		mod
	};
}

function userMessage(threadIndex, messageIndex) {
	return [
		`Hello, I need help with request ${threadIndex + 1}.`,
		'I tried the suggested steps and the issue is still reproducible.',
		'Could you explain what changed and what I should do next?',
		'Here are the extra details from my side. Thanks for taking a look.'
	][(threadIndex + messageIndex) % 4];
}

function staffMessage(spec, threadIndex, messageIndex, type) {
	if (type === 'internal') {
		return 'Internal message: verify the same behavior in the next dashboard refresh.';
	}
	if (type === 'note') {
		return 'Staff note: escalated synthetic ticket for follow-up.';
	}
	if (type === 'system') {
		return 'Legacy system notice: thread metadata updated.';
	}
	if (type === 'anonymous') {
		return 'Anonymous reply: we have applied the safe test fix on your account.';
	}
	return [
		`Thanks for contacting ${spec.title}; we are investigating this now.`,
		'We found the relevant account record and have applied the safe test fix.',
		'Please let us know if you continue to see this issue.',
		'This is a synthetic staff response used by the fixture generator.'
	][(threadIndex + messageIndex) % 4];
}
