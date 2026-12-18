import { atomic } from './database.ts';
import type { Postgres } from './database.ts';
import { checksum, documentBytes } from './documents.ts';
import { MAX_UPLOAD_BYTES } from './config.ts';
import { HttpError, json, missing, readJson } from './http.ts';
import type { RouteContext } from './http.ts';
import { secret, validSecret } from './owner.ts';
import { validatePdf } from './pdf.ts';
import { readRow } from './store.ts';

// Retain expired reservations until Blob acknowledges deletion. Never use a URL from the client.
export async function cleanup(db: Postgres) {
  const expired = await db.prepare(`
    WITH expired AS (
      DELETE FROM uploads WHERE id IN (
        SELECT id FROM uploads WHERE expires_at < ? ORDER BY expires_at LIMIT 20 FOR UPDATE SKIP LOCKED
      ) RETURNING object_key
    ) INSERT INTO deleted_objects SELECT object_key FROM expired ON CONFLICT DO NOTHING
  `).run(Date.now() - 15 * 60_000);
  const queued = await db.prepare('SELECT object_key FROM deleted_objects LIMIT 20').all();
  for (const row of queued) {
    const { object_key } = readRow(row, { object_key: 'text' });
    await purge(db, object_key);
  }
  return expired.changes;
}

async function purge(db: Postgres, key: string) {
  await db.documents.remove(key);
  await db.prepare('DELETE FROM deleted_objects WHERE object_key = ?').run(key);
}

export async function reserve(context: RouteContext, db: Postgres, owner: string) {
  const { size, type } = await readJson(context.req, 1024);
  if (type !== 'application/pdf') throw new HttpError(415, 'Choose a PDF file.');
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0 || size > MAX_UPLOAD_BYTES) {
    throw new HttpError(413, 'Choose a PDF of 30 MiB or less.');
  }
  await cleanup(db);
  const id = secret();
  const key = 'decks/' + secret() + '.pdf';
  const expires = Date.now() + 10 * 60_000;
  await db.prepare('INSERT INTO uploads VALUES (?, ?, ?, ?, ?)').run(id, owner, key, size, expires);
  const token = await db.documents.authorize(key, size, expires);
  return json(context.res, { id, key, token }, 201);
}

export async function uploaded(context: RouteContext, db: Postgres, owner: string) {
  const { uploadId } = await readJson(context.req, 1024);
  if (!validSecret(uploadId)) throw missing();
  const reservation = await db.prepare(`
    SELECT object_key, bytes FROM uploads WHERE id = ? AND owner = ? AND expires_at > ?
  `).get(uploadId, owner, Date.now());
  if (!reservation) throw missing();
  const { object_key: key, bytes: size } = readRow(reservation, { object_key: 'text', bytes: 'number' });
  const bytes = await documentBytes(db.documents, key, size);
  const pdf = await validatePdf(bytes);
  return { ...pdf, uploadId, key };
}

export async function persist(db: Postgres, owner: string, deck: import('./contracts.ts').Deck,
  bytes: Buffer, reservation?: { uploadId: string; key: string }) {
  const key = reservation?.key ?? 'decks/' + secret() + '.pdf';
  if (!reservation) {
    // Track legacy API writes before touching storage so interrupted requests are collectable.
    reservation = { uploadId: secret(), key };
    await db.prepare('INSERT INTO uploads VALUES (?, ?, ?, ?, ?)').run(
      reservation.uploadId, owner, key, bytes.length, Date.now() + 600_000,
    );
    await db.documents.save(key, bytes);
  }
  const { uploadId } = reservation;
  await atomic(db, async tx => {
    const claimed = await tx.prepare(`
      DELETE FROM uploads WHERE id = ? AND owner = ? AND object_key = ? AND expires_at > ?
    `).run(uploadId, owner, key, Date.now());
    if (!claimed.changes) throw missing();
    await tx.prepare(`
      INSERT INTO decks (id, owner, title, pages, object_key, pdf_bytes, pdf_sha256, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(deck.id, owner, deck.title, deck.pages, key, bytes.length, checksum(bytes), deck.createdAt);
  });
}

export async function deleteDocument(db: Postgres, owner: string, id: string) {
  const row = await db.prepare(`
    WITH removed AS (DELETE FROM decks WHERE id = ? AND owner = ? RETURNING object_key)
    INSERT INTO deleted_objects SELECT object_key FROM removed RETURNING object_key
  `).get(id, owner);
  if (!row) throw missing();
  const { object_key } = readRow(row, { object_key: 'text' });
  await purge(db, object_key).catch(() => console.error('Private document cleanup pending'));
}
