import type { Database } from './database.ts';
import { pipeline } from 'node:stream/promises';
import { isPostgres } from './database.ts';
import { json, missing } from './http.ts';
import type { RouteContext } from './http.ts';
import type { SharedDeck } from './contracts.ts';
import { validSecret } from './owner.ts';
import { readRow } from './store.ts';

export async function sharedDeck(db: Database, token: string): Promise<SharedDeck> {
  if (!validSecret(token)) throw missing();
  const deck = await db.prepare(`
    SELECT d.title, d.pages
    FROM decks d JOIN links l ON d.id = l.deck_id WHERE l.token = ? AND l.revoked_at IS NULL
  `).get(token);
  if (!deck) throw missing();
  return readRow(deck, { title: 'text', pages: 'number' });
}

export async function readerRoute({ req, res, db, path }: RouteContext) {
  const [, token, action] = path;
  if (req.method !== 'GET' || !token) throw missing();
  if (path.length === 2) {
    const { title, pages } = await sharedDeck(db, token);
    return json<SharedDeck>(res, { title, pages });
  }
  if (path.length === 3 && action === 'pdf') {
    if (!validSecret(token)) throw missing();
    if (isPostgres(db)) {
      const match = await db.prepare(`
        SELECT d.object_key, d.pdf_bytes FROM decks d JOIN links l ON d.id = l.deck_id
        WHERE l.token = ? AND l.revoked_at IS NULL
      `).get(token);
      if (!match) throw missing();
      const { object_key, pdf_bytes } = readRow(match, { object_key: 'text', pdf_bytes: 'number' });
      const stream = await db.documents.open(object_key, pdf_bytes);
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="deck.pdf"',
      });
      return pipeline(stream, res);
    }
    const row = await db.prepare(`
      SELECT d.pdf FROM decks d JOIN links l ON d.id = l.deck_id
      WHERE l.token = ? AND l.revoked_at IS NULL
    `).get(token);
    if (!(row?.pdf instanceof Uint8Array)) throw missing();
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Length': row.pdf.byteLength,
      'Content-Disposition': 'inline; filename="deck.pdf"',
    });
    return res.end(row.pdf);
  }
  throw missing();
}
