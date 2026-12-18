import { readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import type { Pool } from 'pg';
import { connect } from '../src/database.ts';
import { digest } from '../src/owner.ts';

export async function migrate(pool: Pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('pitchmorgue:migrations'))");
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL)');
    const root = new URL('../migrations/', import.meta.url);
    for (const name of (await readdir(root)).filter(n => /^\d+_\w+\.sql$/.test(n)).sort()) {
      const sql = (await readFile(new URL(name, root), 'utf8')).replaceAll('\r\n', '\n');
      const previous = await client.query('SELECT checksum FROM schema_migrations WHERE name = $1', [name]);
      if (previous.rowCount) {
        if (previous.rows[0].checksum !== digest(sql)) throw new Error('Applied migration changed');
        continue;
      }
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations VALUES ($1, $2)', [name, digest(sql)]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const pool = connect(process.env.DATABASE_URL);
    try { await migrate(pool); } finally { await pool.end(); }
    console.log('PostgreSQL migrations verified.');
  } catch {
    console.error('Migration failed. Check database connectivity, schema privileges and migration checksums.');
    process.exitCode = 1;
  }
}
