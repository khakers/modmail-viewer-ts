import { Long, ObjectId, type Db } from 'mongodb';
import type { PartialGuild } from '#lib/server/discord.ts';

export type PermissionLevel =
	'OWNER' | 'ADMINISTRATOR' | 'MODERATOR' | 'SUPPORTER' | 'REGULAR' | 'ANYONE';

type RawPermissionEntry = string | number | Long;

export type config = {
	_id: ObjectId;
	bot_id: Long;
	log_channel_id: Long;
	main_category_id: Long;
	plugins?: string[];
	level_permissions: {
		OWNER?: RawPermissionEntry[];
		ADMINISTRATOR?: RawPermissionEntry[];
		MODERATOR?: RawPermissionEntry[];
		SUPPORTER?: RawPermissionEntry[];
		REGULAR?: RawPermissionEntry[];
	};
};

export const DISCORD_ADMINISTRATOR_PERMISSION = 0x8n;

const permissionOrder: Record<PermissionLevel, number> = {
	OWNER: 5,
	ADMINISTRATOR: 4,
	MODERATOR: 3,
	SUPPORTER: 2,
	REGULAR: 1,
	ANYONE: 0
};

export function getPermisionOrdinal(level: PermissionLevel): number {
	return permissionOrder[level];
}

export function isDiscordGuildAdministrator(
	guild: Pick<PartialGuild, 'owner' | 'permissions'> | undefined
): boolean {
	if (!guild) return false;
	if (guild.owner === true) return true;
	if (!guild.permissions) return false;
	try {
		return (BigInt(guild.permissions) & DISCORD_ADMINISTRATOR_PERMISSION) !== 0n;
	} catch {
		return false;
	}
}

function isEveryoneEntry(entry: RawPermissionEntry): boolean {
	return entry === -1 || entry === '-1' || (Long.isLong(entry) && entry.equals(Long.NEG_ONE));
}

function normalizeIdEntry(entry: RawPermissionEntry): string {
	return Long.isLong(entry) ? entry.toString() : String(entry);
}

function normalizePermissionMap(
	raw: Partial<config['level_permissions']> | undefined
): Partial<config['level_permissions']> {
	if (!raw) return {};
	const normalized: Partial<config['level_permissions']> = {};
	for (const level of ['OWNER', 'ADMINISTRATOR', 'MODERATOR', 'SUPPORTER', 'REGULAR'] as const) {
		const entries = raw[level];
		if (!Array.isArray(entries)) continue;
		normalized[level] = entries.map((entry) =>
			isEveryoneEntry(entry) ? -1 : normalizeIdEntry(entry)
		);
	}
	return normalized;
}

export async function getModmailPermissions(
	client: Db,
	botId: string
): Promise<config['level_permissions']> {
	const collection = client.collection('config');
	const configDoc = await collection.findOne<config>({ bot_id: Long.fromString(botId) });

	if (!configDoc) {
		return {};
	}

	return normalizePermissionMap(configDoc.level_permissions);
}

export function getUserPermissionLevel(
	permissions: Partial<config['level_permissions']>,
	userId: string,
	roles: string[] | undefined,
	options: { isGuildAdmin?: boolean } = {}
): PermissionLevel {
	// Check OWNER strictly against direct user IDs (never roles or @everyone wildcard)
	if (
		Array.isArray(permissions.OWNER) &&
		permissions.OWNER.some(
			(entry) => !isEveryoneEntry(entry) && normalizeIdEntry(entry) === userId
		)
	) {
		return 'OWNER';
	}

	if (options.isGuildAdmin === true) {
		return 'ADMINISTRATOR';
	}

	for (const level of ['ADMINISTRATOR', 'MODERATOR', 'SUPPORTER', 'REGULAR'] as const) {
		const levelPermissions = permissions[level];
		if (!Array.isArray(levelPermissions)) continue;
		if (levelPermissions.some(isEveryoneEntry)) {
			return level;
		}
		if (levelPermissions.some((entry) => normalizeIdEntry(entry) === userId)) {
			return level;
		}
		if (
			roles &&
			roles.some((role) => levelPermissions.some((entry) => normalizeIdEntry(entry) === role))
		) {
			return level;
		}
	}

	return 'ANYONE';
}
