import { json, missing } from './http.js';
import { validSecret } from './owner.js';

export function sharedDeck(db, token) {
  if (!validSecret(token)) throw missing();
  const deck = db.prepare(`
    SELECT d.title, d.pages, d.id
    FROM decks d JOIN links l ON d.id = l.deck_id WHERE l.token = ? AND l.revoked_at IS NULL
  `).get(token);
  if (!deck) throw missing();
  return deck;
}

export function readerRoute({ req, res, db, path }) {
  const [, token, action] = path;
  if (req.method !== 'GET') throw missing();
  if (path.length === 2) {
    const { title, pages } = sharedDeck(db, token);
    return json(res, { title, pages });
  }
  if (path.length === 3 && action === 'pdf') {
    if (!validSecret(token)) throw missing();
    const row = db.prepare(`
      SELECT d.pdf FROM decks d JOIN links l ON d.id = l.deck_id
      WHERE l.token = ? AND l.revoked_at IS NULL
    `).get(token);
    if (!row) throw missing();
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Length': row.pdf.byteLength,
      'Content-Disposition': 'inline; filename="deck.pdf"',
    });
    return res.end(row.pdf);
  }
  throw missing();
}
