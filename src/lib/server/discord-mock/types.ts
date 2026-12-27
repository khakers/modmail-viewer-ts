import type { DiscordUser, PartialGuild } from '#lib/server/discord.ts';

export type MockDiscordUser = DiscordUser & {
	global_name: string | undefined;
	avatar: string | undefined;
};

export type MockDiscordRole = {
	id: string;
	name: string;
	color?: number;
	hoist?: boolean;
	position: number;
	permissions?: string;
	managed?: boolean;
};

export type MockDiscordGuild = {
	guild: PartialGuild;
	roles: MockDiscordRole[];
	ownerId?: string;
};

export type MockGuildMembership = {
	roles: string[];
	nick?: string;
	joined_at?: string;
	owner?: boolean;
};

export type MockDiscordState = {
	users: Record<string, MockDiscordUser>;
	guilds: Record<string, MockDiscordGuild>;
	memberships: Record<string, Record<string, MockGuildMembership>>;
	defaultLoginUserId: string;
};

export type MockDiscordStateStore = {
	readonly ready: Promise<void>;
	getSnapshot(): MockDiscordState;
	reset(): Promise<void>;
	getUser(userId: string): Promise<MockDiscordUser | undefined>;
	setUser(userId: string, patch: Partial<MockDiscordUser>): Promise<void>;
	listUsers(): Promise<MockDiscordUser[]>;
	listGuilds(): Promise<MockDiscordGuild[]>;
	listGuildsForUser(userId: string): Promise<PartialGuild[]>;
	getMembership(userId: string, guildId: string): Promise<MockGuildMembership | undefined>;
	setMembership(userId: string, guildId: string, membership: MockGuildMembership): Promise<void>;
	removeMembership(userId: string, guildId: string): Promise<void>;
	setDefaultLoginUser(userId: string): Promise<void>;
};
