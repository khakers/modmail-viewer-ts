import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { TenantCatalog } from '../tenantCatalog';
import type { TenantDefinition } from '../types';
import { logger } from '#lib/logger.ts';

const tenantInputSchema = z.object({
	id: z.string().min(1),
	slug: z.string().min(1),
	name: z.string().optional(),
	title: z.string().optional(),
	description: z.string().optional(),
	connection_uri: z.string().min(1).optional(),
	connectionUri: z.string().min(1).optional(),
	guild_id: z.string().min(1).optional(),
	guildId: z.string().min(1).optional(),
	bot_id: z.string().min(1).optional(),
	botId: z.string().min(1).optional(),
	database_name: z.string().min(1).optional(),
	databaseName: z.string().min(1).optional(),
	thread_collection_name: z.string().min(1).optional(),
	threadCollectionName: z.string().min(1).optional()
});

type TenantInput = z.infer<typeof tenantInputSchema>;

function selectField(
	input: TenantInput,
	snakeCase: keyof TenantInput,
	camelCase: keyof TenantInput,
	field: string
) {
	const snakeValue = input[snakeCase];
	const camelValue = input[camelCase];
	if (snakeValue !== undefined && camelValue !== undefined && snakeValue !== camelValue) {
		throw new Error(`Conflicting tenant fields: ${field}`);
	}
	return camelValue ?? snakeValue;
}

function normalizeTenant(input: TenantInput): TenantDefinition {
	const connectionUri = selectField(input, 'connection_uri', 'connectionUri', 'connectionUri');
	const guildId = selectField(input, 'guild_id', 'guildId', 'guildId');
	const botId = selectField(input, 'bot_id', 'botId', 'botId');

	if (!connectionUri || !guildId || !botId) {
		throw new Error(`Tenant "${input.slug}" is missing required connection or identity fields`);
	}

	return {
		id: input.id,
		slug: input.slug,
		name: input.name,
		title: input.title,
		description: input.description,
		connectionUri,
		guildId,
		botId,
		databaseName: selectField(input, 'database_name', 'databaseName', 'databaseName'),
		threadCollectionName:
			selectField(
				input,
				'thread_collection_name',
				'threadCollectionName',
				'threadCollectionName'
			) ?? 'logs'
	};
}

export class JsonTenantCatalog implements TenantCatalog {
	private readonly bySlug = new Map<string, TenantDefinition>();
	private readonly byId = new Map<string, TenantDefinition>();

	constructor(definitions: readonly TenantDefinition[]) {
		for (const definition of definitions) {
			if (this.bySlug.has(definition.slug)) {
				throw new Error(`Duplicate tenant slug: ${definition.slug}`);
			}

			if (this.byId.has(definition.id)) {
				throw new Error(`Duplicate tenant ID: ${definition.id}`);
			}

			this.bySlug.set(definition.slug, definition);
			this.byId.set(definition.id, definition);
		}
	}

	static fromFile(path: string) {
		const contents = readFileSync(path, 'utf8');
		const parsed = z.array(tenantInputSchema).parse(JSON.parse(contents));
		const normalized = parsed.map(normalizeTenant);
		logger.trace(
			{ count: normalized.length, slugs: normalized.map((tenant) => tenant.slug) },
			'Parsed tenant definitions'
		);
		return new JsonTenantCatalog(normalized);
	}

	async getBySlug(slug: string) {
		return this.bySlug.get(slug);
	}

	async getById(id: string) {
		return this.byId.get(id);
	}

	async list() {
		return [...this.bySlug.values()];
	}

	async listByGuildIds(guildIds: readonly string[]) {
		const allowed = new Set(guildIds);

		return [...this.bySlug.values()].filter((tenant) => allowed.has(tenant.guildId));
	}

	async close() {}
}
