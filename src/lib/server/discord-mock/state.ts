import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import baseline from '../../../../test/fixtures/discord/state.json';
import { discordConfig } from '#lib/server/discord-config.ts';
import type {
	MockDiscordState,
	MockDiscordStateStore,
	MockDiscordUser,
	MockGuildMembership
} from './types';

const baselineState = baseline as MockDiscordState;

function clone<T>(value: T): T {
	return structuredClone(value);
}

function stateFilePath(file: string): string {
	return isAbsolute(file) ? file : resolve(process.cwd(), file);
}

function validateState(state: MockDiscordState): void {
	if (!state.users[state.defaultLoginUserId]) {
		throw new Error(`Mock default login user does not exist: ${state.defaultLoginUserId}`);
	}

	for (const [guildId, guild] of Object.entries(state.guilds)) {
		if (guild.guild.id !== guildId) {
			throw new Error(`Mock guild key does not match guild ID: ${guildId}`);
		}
		const roleIds = new Set(guild.roles.map((role) => role.id));
		for (const [userId, membership] of Object.entries(state.memberships)) {
			const guildMembership = membership[guildId];
			if (!guildMembership) continue;
			if (!state.users[userId]) throw new Error(`Unknown mock user in membership: ${userId}`);
			for (const roleId of guildMembership.roles) {
				if (!roleIds.has(roleId)) {
					throw new Error(`Unknown mock role ${roleId} in guild ${guildId}`);
				}
			}
		}
	}
}

export class DiscordMockStateStore implements MockDiscordStateStore {
	private state: MockDiscordState = clone(baselineState);
	private readonly persistencePath?: string;
	private mutationChain: Promise<void> = Promise.resolve();
	readonly ready: Promise<void>;

	constructor(options: { stateFile?: string; persist?: boolean } = {}) {
		const shouldPersist =
			options.persist ?? Boolean(options.stateFile ?? discordConfig.mockStateFile);
		const configuredPath = options.stateFile ?? discordConfig.mockStateFile;
		this.persistencePath =
			shouldPersist && configuredPath ? stateFilePath(configuredPath) : undefined;
		this.ready = this.initialize();
	}

	private async initialize(): Promise<void> {
		if (this.persistencePath) {
			try {
				const stored = JSON.parse(
					await readFile(this.persistencePath, 'utf8')
				) as MockDiscordState;
				validateState(stored);
				this.state = clone(stored);
				return;
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
			}
			await this.persist(this.state);
		}
	}

	getSnapshot(): MockDiscordState {
		return clone(this.state);
	}

	async reset(): Promise<void> {
		await this.ready;
		await this.commit(clone(baselineState));
	}

	async getUser(userId: string): Promise<MockDiscordUser | undefined> {
		await this.ready;
		const user = this.state.users[userId];
		return user ? clone(user) : undefined;
	}

	async listUsers(): Promise<MockDiscordUser[]> {
		await this.ready;
		return Object.values(this.state.users).map(clone);
	}

	async listGuilds() {
		await this.ready;
		return Object.values(this.state.guilds).map(clone);
	}

	async setUser(userId: string, patch: Partial<MockDiscordUser>): Promise<void> {
		await this.ready;
		await this.commit((state) => {
			const user = state.users[userId];
			if (!user) throw new Error(`Unknown mock user: ${userId}`);
			return {
				...state,
				users: { ...state.users, [userId]: { ...user, ...patch, id: userId } }
			};
		});
	}

	async listGuildsForUser(userId: string) {
		await this.ready;
		if (!this.state.users[userId]) throw new Error(`Unknown mock user: ${userId}`);
		const memberships = this.state.memberships[userId] ?? {};
		return Object.keys(memberships)
			.filter((guildId) => this.state.guilds[guildId])
			.map((guildId) => {
				const guildEntry = this.state.guilds[guildId];
				const membership = memberships[guildId];
				const isOwner = guildEntry.ownerId === userId || membership.owner === true;
				const rolePermissionsById = new Map(
					guildEntry.roles.map((role) => [role.id, BigInt(role.permissions ?? '0')])
				);
				let permissions = BigInt(guildEntry.guild.permissions ?? '0');
				for (const roleId of membership.roles) {
					permissions |= rolePermissionsById.get(roleId) ?? 0n;
				}
				return {
					...clone(guildEntry.guild),
					owner: isOwner,
					permissions: permissions.toString()
				};
			});
	}

	async getMembership(userId: string, guildId: string): Promise<MockGuildMembership | undefined> {
		await this.ready;
		return this.state.memberships[userId]?.[guildId]
			? clone(this.state.memberships[userId][guildId])
			: undefined;
	}

	async setMembership(
		userId: string,
		guildId: string,
		membership: MockGuildMembership
	): Promise<void> {
		await this.ready;
		await this.commit((state) => {
			if (!state.users[userId]) throw new Error(`Unknown mock user: ${userId}`);
			const guild = state.guilds[guildId];
			if (!guild) throw new Error(`Unknown mock guild: ${guildId}`);
			const roleIds = new Set(guild.roles.map((role) => role.id));
			const invalidRole = membership.roles.find((roleId) => !roleIds.has(roleId));
			if (invalidRole)
				throw new Error(`Unknown mock role ${invalidRole} in guild ${guildId}`);
			return {
				...state,
				memberships: {
					...state.memberships,
					[userId]: {
						...state.memberships[userId],
						[guildId]: { ...membership, roles: [...membership.roles] }
					}
				}
			};
		});
	}

	async removeMembership(userId: string, guildId: string): Promise<void> {
		await this.ready;
		await this.commit((state) => {
			if (!state.users[userId]) throw new Error(`Unknown mock user: ${userId}`);
			if (!state.guilds[guildId]) throw new Error(`Unknown mock guild: ${guildId}`);
			const memberships = { ...(state.memberships[userId] ?? {}) };
			delete memberships[guildId];
			return {
				...state,
				memberships: { ...state.memberships, [userId]: memberships }
			};
		});
	}

	async setDefaultLoginUser(userId: string): Promise<void> {
		await this.ready;
		await this.commit((state) => {
			if (!state.users[userId]) throw new Error(`Unknown mock user: ${userId}`);
			return { ...state, defaultLoginUserId: userId };
		});
	}

	private async commit(
		next: MockDiscordState | ((state: MockDiscordState) => MockDiscordState)
	): Promise<void> {
		const operation = this.mutationChain.then(async () => {
			const resolved = typeof next === 'function' ? next(this.state) : next;
			validateState(resolved);
			if (this.persistencePath) await this.persist(resolved);
			this.state = clone(resolved);
		});
		this.mutationChain = operation.catch(() => undefined);
		return operation;
	}

	private async persist(state: MockDiscordState): Promise<void> {
		if (!this.persistencePath) return;
		await mkdir(dirname(this.persistencePath), { recursive: true });
		const temporaryPath = `${this.persistencePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
		await writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
		await rename(temporaryPath, this.persistencePath);
	}
}

export const discordMockState = new DiscordMockStateStore();
