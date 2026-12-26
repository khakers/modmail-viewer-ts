import { building } from '$app/env';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import Database from 'better-sqlite3';
import * as schema from './schema';
import { DATABASE_URL } from '$app/env/private';

export const db: BetterSQLite3Database<typeof schema> = building
	? (undefined as unknown as BetterSQLite3Database<typeof schema>)
	: drizzle(new Database(DATABASE_URL), { schema });
