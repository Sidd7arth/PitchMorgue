import type { DatabaseSync, SQLOutputValue, SQLInputValue } from 'node:sqlite';
import { Pool, types } from 'pg';
import type { PoolClient } from 'pg';
import type { Documents } from './documents.ts';

export type Database = DatabaseSync | Postgres;
type Row = Record<string, SQLOutputValue>;

export function connect(url: string | undefined) {
  if (!url) throw new Error('Missing database configuration');
  const target = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(target.protocol)) throw new Error('Expected PostgreSQL');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
  if (local && process.env.VERCEL) throw new Error('Remote database required');
  // Never let connection-string options weaken remote certificate checks.
  for (const key of [...target.searchParams.keys()]) {
    if (/^ssl|^host|^service|^options/i.test(key)) target.searchParams.delete(key);
  }
  const pool = new Pool({
    connectionString: target.href, ssl: local ? false : { rejectUnauthorized: true },
    max: 4, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000, allowExitOnIdle: true,
    types: {
      getTypeParser(oid, format) {
        if (oid === types.builtins.INT8 || oid === types.builtins.NUMERIC) {
          return (value: string) => {
            const n = Number(value);
            if (!Number.isSafeInteger(n)) throw new Error('Unsafe integer');
            return n;
          };
        }
        if (oid === types.builtins.BOOL) return (value: string) => Number(value === 't');
        return types.getTypeParser(oid, format);
      },
    },
  });
  pool.on('error', () => console.error('Database connection interrupted'));
  return pool;
}

export class Postgres {
  readonly sql: Pool | PoolClient;
  readonly documents: Documents;

  constructor(sql: Pool | PoolClient, documents: Documents) {
    this.sql = sql;
    this.documents = documents;
  }

  // Application statements use ? for values only. Identifiers are fixed in source.
  prepare(statement: string) {
    let index = 0;
    const text = statement.replaceAll('?', () => '$' + ++index);
    const query = (params: SQLInputValue[]) => this.sql.query<Row>(text, params);
    return {
      all: async (...params: SQLInputValue[]) => (await query(params)).rows,
      get: async (...params: SQLInputValue[]) => (await query(params)).rows[0],
      run: async (...params: SQLInputValue[]) => ({ changes: (await query(params)).rowCount ?? 0 }),
    };
  }
}

export function isPostgres(db: Database): db is Postgres {
  return db instanceof Postgres;
}

const writes = new WeakMap<DatabaseSync, Promise<void>>();

export async function atomic<T>(db: Database, work: (tx: Database) => Promise<T>): Promise<T> {
  if (isPostgres(db)) {
    if (!('totalCount' in db.sql)) throw new Error('Nested transaction');
    const connection = await db.sql.connect();
    try {
      await connection.query('BEGIN');
      const value = await work(new Postgres(connection, db.documents));
      await connection.query('COMMIT');
      return value;
    } catch (error) {
      await connection.query('ROLLBACK');
      throw error;
    } finally {
      connection.release();
    }
  }
  // A single SQLite connection must never interleave two async write transactions.
  const before = writes.get(db);
  const next = Promise.withResolvers<void>();
  writes.set(db, next.promise);
  await before;
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = await work(db);
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    next.resolve();
  }
}
