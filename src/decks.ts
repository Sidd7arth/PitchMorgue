import { currentOwner, secret } from './owner.ts';
import { empty, HttpError, json, missing } from './http.ts';
import { readDeckPdf } from './pdf.ts';
import { loadSlideTexts } from './agent/pdf.ts';
import { readRow } from './store.ts';
import type { DatabaseSync } from 'node:sqlite';
import type { Deck, DeckList } from './contracts.ts';
import type { RouteContext } from './http.ts';

const deckColumns = { id: 'text', title: 'text', pages: 'number', createdAt: 'number' } as const;

export function ownedDeck(db: DatabaseSync, owner: string, id: string): Deck {
  const deck = db.prepare(`
    SELECT id, title, pages, created_at AS createdAt FROM decks WHERE owner = ? AND id = ?
  `).get(owner, id);
  if (!deck) throw missing();
  return readRow(deck, deckColumns);
}

export async function decksRoute({ req, res, url, db, config, path }: RouteContext) {
  const [, id] = path;
  if (path.length === 1 && req.method === 'GET') {
    const owner = currentOwner(req, res, { create: true, secure: config.secureCookies });
    const decks = db.prepare(`
      SELECT d.id, d.title, d.pages, d.created_at AS createdAt,
        (SELECT COUNT(*) FROM links l JOIN readings r ON r.token = l.token WHERE l.deck_id = d.id) AS opens
      FROM decks d WHERE d.owner = ? ORDER BY d.created_at DESC
    `).all(owner).map((row) => readRow(row, { ...deckColumns, opens: 'number' }));
    return json<DeckList>(res, { decks });
  }
  const owner = currentOwner(req, res);
  if (path.length === 1 && req.method === 'POST') {
    const title = url.searchParams.get('title')?.trim();
    if (!title || title.length > 120) throw new HttpError(400, 'Enter a title of 1 to 120 characters.');
    const { bytes, pages } = await readDeckPdf(req);
    const deck: Deck = { id: secret(), title, pages, createdAt: Date.now() };
    db.prepare('INSERT INTO decks VALUES (?, ?, ?, ?, ?, ?)').run(
      deck.id, owner, title, pages, bytes, deck.createdAt,
    );
    try {
      await loadSlideTexts(db, owner, deck.id, bytes);
    } catch {
      // The PDF is already saved. Analysis can rebuild missing slide rows later.
    }
    return json(res, deck, 201);
  }
  if (path.length !== 2 || !id) throw missing();
  if (req.method === 'GET') return json(res, ownedDeck(db, owner, id));
  if (req.method === 'DELETE') {
    const result = db.prepare('DELETE FROM decks WHERE owner = ? AND id = ?').run(owner, id);
    if (!result.changes) throw missing();
    return empty(res);
  }
  throw missing();
}
