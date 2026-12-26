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
	{ name: 'Mara Support', discriminator: '1001', role: 'owner' },
	{ name: 'Devon Queue', discriminator: '1002', role: 'admin' },
	{ name: 'Priya Moderator', discriminator: '1003', role: 'moderator' },
	{ name: 'Sam Helper', discriminator: '1004', role: 'supporter' }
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

	const staff = staffNames.map((entry, index) =>
		user(
			`${tenantIndex + 1}${String(index + 1).padStart(2, '0')}`,
			entry.name,
			entry.discriminator,
			true
		)
	);
	const users = userNames.map((name, index) =>
		user(
			`${tenantIndex + 1}9${String(index + 1).padStart(2, '0')}`,
			name,
			String(2000 + index),
			false
		)
	);

	const config = {
		_id: { $oid: `65${String(tenantIndex + 1).padStart(22, '0')}` },
		bot_id: { $numberLong: spec.botId },
		log_channel_id: { $numberLong: `72000000000000000${tenantIndex + 1}` },
		main_category_id: { $numberLong: `73000000000000000${tenantIndex + 1}` },
		level_permissions: {
			OWNER: [staff[0].id],
			ADMINISTRATOR: [`${spec.guildId}-admin`],
			MODERATOR: [`${spec.guildId}-moderator`],
			SUPPORTER: [`${spec.guildId}-supporter`],
			REGULAR: [-1]
		},
		snippets: {
			welcome: `Welcome to ${spec.title}!`,
			status: 'Thanks for contacting the fictional support team. We will follow up shortly.'
		},
		aliases: {
			close: '"close Resolved by the support team"'
		},
		blocked: {}
	};

	const logs = Array.from({ length: spec.threadCount }, (_, threadIndex) =>
		createThread(spec, tenantIndex, threadIndex, staff, users)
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

function createThread(spec, tenantIndex, threadIndex, staff, users) {
	const userAccount = users[(threadIndex + tenantIndex) % users.length];
	const opener = staff[threadIndex % staff.length];
	const messageCount =
		threadIndex % 17 === 0 ? 0 : threadIndex % 9 === 0 ? 18 : 2 + (threadIndex % 5);
	const open = threadIndex % 4 !== 0;
	const created = new Date(
		Date.UTC(
			2025,
			tenantIndex,
			1 + (threadIndex % 27),
			8 + (threadIndex % 10),
			threadIndex % 60
		)
	);
	const threadId = `${spec.slug}-${String(threadIndex + 1).padStart(4, '0')}`;
	const messages = Array.from({ length: messageCount }, (_, messageIndex) =>
		createMessage(spec, tenantIndex, threadIndex, messageIndex, staff, userAccount)
	);

	return {
		_id: threadId,
		key: threadId,
		open,
		created_at: created.toISOString(),
		closed_at: open ? null : new Date(created.getTime() + 86_400_000).toISOString(),
		channel_id: `${74000000000000000 + tenantIndex * 1000 + threadIndex}`,
		dm_channel_id: `${75000000000000000 + tenantIndex * 1000 + threadIndex}`,
		guild_id: spec.guildId,
		bot_id: spec.botId,
		recipient: userAccount,
		creator: userAccount,
		closer: open ? null : staff[(threadIndex + 1) % staff.length],
		messages,
		close_message: open
			? null
			: threadIndex % 3 === 0
				? 'Resolved after confirming the account change.'
				: 'Thanks for reaching out; this has been resolved.',
		nsfw: threadIndex % 29 === 0,
		title: threadTitle(spec, threadIndex, userAccount)
	};
}

function createMessage(spec, tenantIndex, threadIndex, messageIndex, staff, userAccount) {
	const isUser = messageIndex % 4 === 0;
	const author = isUser ? userAccount : staff[(threadIndex + messageIndex) % staff.length];
	const type =
		messageIndex === 2 && messageIndex % 3 === 2
			? 'internal'
			: messageIndex === 3
				? 'system'
				: messageIndex === 4
					? 'anonymous'
					: 'thread_message';
	const content = isUser
		? userMessage(threadIndex, messageIndex)
		: staffMessage(spec, threadIndex, messageIndex);

	return {
		timestamp: new Date(
			Date.UTC(2025, tenantIndex, 1 + (threadIndex % 27), 8 + messageIndex, messageIndex)
		).toISOString(),
		message_id: `${spec.slug}-message-${threadIndex + 1}-${messageIndex + 1}`,
		author,
		recipient: userAccount,
		content,
		type,
		attachments:
			messageIndex === 1 && threadIndex % 13 === 0 ? [attachment(spec, threadIndex)] : [],
		open: threadIndex % 4 !== 0,
		nsfw: false
	};
}

function attachment(spec, threadIndex) {
	return {
		id: 80000000000000000 + threadIndex,
		filename: `${spec.slug}-screenshot-${threadIndex + 1}.png`,
		is_image: true,
		url: `https://example.invalid/fixtures/${spec.slug}/${threadIndex + 1}.png`,
		content_type: 'image/png',
		type: 'openmodmail_discord_v1',
		description: 'Synthetic fixture attachment',
		size: 2048 + threadIndex,
		width: 1280,
		height: 720,
		uploaded_at: '2025-01-01T00:00:00.000Z'
	};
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

function user(idSuffix, name, discriminator, mod) {
	return {
		id: `9000000000000${idSuffix}`,
		name,
		discriminator,
		avatar_url: `https://example.invalid/avatars/${idSuffix}.png`,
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

function staffMessage(spec, threadIndex, messageIndex) {
	return [
		`Thanks for contacting ${spec.title}; we are investigating this now.`,
		'We found the relevant account record and have applied the safe test fix.',
		'Internal note: verify the same behavior in the next dashboard refresh.',
		'This is a synthetic staff response used by the fixture generator.'
	][(threadIndex + messageIndex) % 4];
}
