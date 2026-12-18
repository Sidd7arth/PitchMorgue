import { connect, Postgres } from '../src/database.ts';
import { privateDocuments } from '../src/documents.ts';
import { cleanup } from '../src/uploads.ts';

try {
  const pool = connect(process.env.DATABASE_URL);
  try {
    const db = new Postgres(pool, privateDocuments());
    do {
      await cleanup(db);
    } while (await db.prepare('SELECT 1 FROM deleted_objects UNION ALL SELECT 1 FROM uploads WHERE expires_at < ? LIMIT 1')
      .get(Date.now() - 15 * 60_000));
    await db.prepare('DELETE FROM generation_locks WHERE expires_at < ?').run(Date.now());
    await db.prepare('DELETE FROM rate_limits WHERE expires_at < ?').run(Date.now());
  } finally {
    await pool.end();
  }
} catch {
  console.error('Document cleanup failed. Retry with the same database and private store.');
  process.exitCode = 1;
}
