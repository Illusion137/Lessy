import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { mkdirSync } from 'fs';
import path from 'path';
import * as schema from './schema';

const DB_PATH = process.env.LESSY_DB_PATH ?? path.join(process.cwd(), 'data', 'lessy.db');

mkdirSync(path.dirname(DB_PATH), { recursive: true });
const sqlite = new Database(DB_PATH);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

export const db = drizzle(sqlite, { schema, casing: 'snake_case' });

export function migrate_db() {
    migrate(db, { migrationsFolder: path.join(__dirname, '..', '..', 'drizzle') });
}
