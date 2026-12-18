import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { atomic, connect, Postgres } from '../src/database.ts';
import { checksum, documentBytes, privateDocuments } from '../src/documents.ts';
import { secret } from '../src/owner.ts';
import { validatePdf } from '../src/pdf.ts';
import { readRow } from '../src/store.ts';

// Only these fixed SQL identifiers are allowed. Identity columns preserve SQLite insertion order.
const tables = {
  links: 'token,deck_id,label,created_at,revoked_at,recipient_name,recipient_firm',
  readings: 'id,token,visitor,started_at,updated_at,furthest,depth',
  attention: 'reading_id,page,milliseconds',
  agent_slides: 'deck_id,page,body',
  agent_insights: 'id,reading_id,input_hash,trace_json,status,revision_json,selected_version,final_email,decided_at,created_at',
};

export async function importSqlite(path: string, target: Postgres) {
  const source = new DatabaseSync(path, { readOnly: true });
  try {
    source.exec('BEGIN');
    if (source.prepare('PRAGMA foreign_key_check').get()) throw new Error('Invalid source relationships');
    const hash = createHash('sha256');
    const decks = source.prepare('SELECT * FROM decks ORDER BY rowid');
    for (const { pdf, ...fields } of decks.iterate()) {
      if (!(pdf instanceof Uint8Array)) throw new Error('Missing PDF');
      hash.update(JSON.stringify(fields)).update(checksum(pdf));
    }
    for (const [table, columns] of Object.entries(tables)) {
      for (const row of source.prepare('SELECT ' + columns + ' FROM ' + table + ' ORDER BY rowid').iterate()) {
        hash.update(table).update(JSON.stringify(row));
      }
    }
    const fingerprint = hash.digest('hex');
    if (await target.prepare('SELECT 1 FROM imports WHERE fingerprint = ?').get(fingerprint)) return false;

    // Reserve before writing. A failed or interrupted import leaves only expiring reservations.
    const staged: {
      deck: { id: string; owner: string; title: string; pages: number; created_at: number };
      key: string; ticket: string; sha: string; size: number;
    }[] = [];
    for (const row of decks.iterate()) {
      const deck = readRow(row, { id: 'text', owner: 'text', title: 'text', pages: 'number', created_at: 'number' });
      if (!(row.pdf instanceof Uint8Array)) throw new Error('Missing PDF');
      const { pages, bytes } = await validatePdf(Buffer.from(row.pdf));
      if (pages !== deck.pages) throw new Error('Slide count mismatch');
      const key = 'decks/' + secret() + '.pdf';
      const ticket = secret();
      await target.prepare('INSERT INTO uploads VALUES (?, ?, ?, ?, ?)').run(
        ticket, deck.owner, key, bytes.length, Date.now() + 3600_000,
      );
      await target.documents.save(key, bytes);
      const sha = checksum(bytes);
      if (checksum(await documentBytes(target.documents, key, bytes.length)) !== sha) throw new Error('Copy mismatch');
      staged.push({ deck, key, ticket, sha, size: bytes.length });
    }

    return await atomic(target, async tx => {
      const marker = await tx.prepare('INSERT INTO imports VALUES (?, ?) ON CONFLICT DO NOTHING')
        .run(fingerprint, Date.now());
      if (!marker.changes) return false;
      for (const { deck, key, ticket, sha, size } of staged) {
        if (!(await tx.prepare('DELETE FROM uploads WHERE id = ? AND object_key = ?').run(ticket, key)).changes) {
          throw new Error('Reservation expired');
        }
        await tx.prepare(`
          INSERT INTO decks (id,owner,title,pages,object_key,pdf_bytes,pdf_sha256,created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(deck.id, deck.owner, deck.title, deck.pages, key, size, sha, deck.created_at);
      }
      for (const [table, columns] of Object.entries(tables)) {
        const names = columns.split(',');
        const insert = tx.prepare('INSERT INTO ' + table + ' (' + columns + ') VALUES (' + names.map(() => '?') + ')');
        for (const row of source.prepare('SELECT ' + columns + ' FROM ' + table + ' ORDER BY rowid').iterate()) {
          await insert.run(...names.map(name => row[name] ?? null));
        }
      }
      return true;
    });
  } finally {
    source.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const path = process.argv[2];
    if (!path) throw new Error('Explicit SQLite source required');
    const pool = connect(process.env.DATABASE_URL);
    try {
      const imported = await importSqlite(path, new Postgres(pool, privateDocuments()));
      console.log(imported ? 'Import verified and committed.' : 'Snapshot already imported.');
    } finally {
      await pool.end();
    }
  } catch {
    console.error('Import failed. Check the explicit source file, schema, storage access and ID conflicts.');
    process.exitCode = 1;
  }
}
