import type { PermissionLevel } from "../modmail/permissions";

export interface TenantRecord {
	id: string;
	slug: string;
	guildId: string;
	botId: string;

	name?: string;
	title?: string;
	description?: string;

	databaseName?: string;
	threadCollectionName: string;
}

/**
 * Internal configuration used by a tenant source.
 *
 * connectionUri should never be exposed to route data or the browser.
 */
export interface TenantDefinition extends TenantRecord {
	connectionUri?: string;
}

export interface TenantRef {
	id: string;
	slug: string;
}

export type TenantPermissionLevel = Exclude<PermissionLevel, "REGULAR" | "ANYONE">
	| undefined;