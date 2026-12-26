import { building } from '$app/environment';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import Database from 'better-sqlite3';
import * as schema from './schema';
import { env } from '$env/dynamic/private';

export const db: BetterSQLite3Database<typeof schema> = building
	? (undefined as unknown as BetterSQLite3Database<typeof schema>)
	: drizzle(new Database(env.DATABASE_URL), { schema });
