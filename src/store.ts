import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SQLOutputValue } from 'node:sqlite';
import { ensureAgentSchema } from './agent/schema.ts';

type Column = 'text' | 'number' | 'nullableNumber' | 'flag';
type ColumnValue<T extends Column> =
  T extends 'text' ? string :
  T extends 'nullableNumber' ? number | null :
  T extends 'flag' ? 0 | 1 : number;

export function readRow<const T extends Record<string, Column>>(
  row: Record<string, SQLOutputValue> | undefined,
  columns: T,
): { [K in keyof T]: ColumnValue<T[K]> } {
  const result = Object.entries(columns).map(([name, type]) => {
    const value = row?.[name];
    const valid = type === 'text' ? typeof value === 'string' :
      type === 'number' ? typeof value === 'number' :
      type === 'nullableNumber' ? typeof value === 'number' || value === null :
      value === 0 || value === 1;
    if (!valid) throw new Error('Unexpected database value for ' + name);
    return [name, value];
  });
  return Object.fromEntries(result) as { [K in keyof T]: ColumnValue<T[K]> };
}

export function openStore(dataDir: string) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dataDir, 'pitchmorgue.sqlite'));
  try {
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS decks (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        title TEXT NOT NULL,
        pages INTEGER NOT NULL,
        pdf BLOB NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS decks_owner_created ON decks(owner, created_at DESC);

      CREATE TABLE IF NOT EXISTS links (
        token TEXT PRIMARY KEY,
        deck_id TEXT NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        revoked_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS links_deck_created ON links(deck_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS readings (
        id TEXT PRIMARY KEY,
        token TEXT NOT NULL REFERENCES links(token) ON DELETE CASCADE,
        visitor TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        furthest INTEGER NOT NULL DEFAULT 0,
        depth INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS readings_link_started ON readings(token, started_at DESC);
      CREATE INDEX IF NOT EXISTS readings_visitor ON readings(token, visitor, started_at);

      CREATE TABLE IF NOT EXISTS attention (
        reading_id TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
        page INTEGER NOT NULL,
        milliseconds INTEGER NOT NULL,
        PRIMARY KEY (reading_id, page)
      );
    `);
    transaction(db, () => ensureAgentSchema(db));
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
