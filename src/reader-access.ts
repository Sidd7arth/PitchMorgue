import type { DatabaseSync } from 'node:sqlite';
import { json, missing } from './http.ts';
import type { RouteContext } from './http.ts';
import type { SharedDeck } from './contracts.ts';
import { validSecret } from './owner.ts';
import { readRow } from './store.ts';

export function sharedDeck(db: DatabaseSync, token: string): SharedDeck {
  if (!validSecret(token)) throw missing();
  const deck = db.prepare(`
    SELECT d.title, d.pages
    FROM decks d JOIN links l ON d.id = l.deck_id WHERE l.token = ? AND l.revoked_at IS NULL
  `).get(token);
  if (!deck) throw missing();
  return readRow(deck, { title: 'text', pages: 'number' });
}

export function readerRoute({ req, res, db, path }: RouteContext) {
  const [, token, action] = path;
  if (req.method !== 'GET' || !token) throw missing();
  if (path.length === 2) {
    const { title, pages } = sharedDeck(db, token);
    return json<SharedDeck>(res, { title, pages });
  }
  if (path.length === 3 && action === 'pdf') {
    if (!validSecret(token)) throw missing();
    const row = db.prepare(`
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
