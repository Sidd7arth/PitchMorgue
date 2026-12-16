import { currentOwner, secret } from './owner.js';
import { ownedDeck } from './decks.js';
import { empty, HttpError, json, missing, readJson } from './http.js';

export async function linksRoute({ req, res, db, path }) {
  const [, deckId, , token] = path;
  const owner = currentOwner(req, res);
  ownedDeck(db, owner, deckId);

  if (path.length === 3 && req.method === 'GET') {
    const links = db.prepare(`
      SELECT l.token, l.label, l.created_at AS createdAt, l.revoked_at AS revokedAt,
        (SELECT COUNT(*) FROM readings r WHERE r.token = l.token) AS opens
      FROM links l WHERE l.deck_id = ? ORDER BY l.created_at DESC
    `).all(deckId);
    return json(res, { links });
  }
  if (path.length === 3 && req.method === 'POST') {
    const { label } = await readJson(req);
    const name = typeof label === 'string' ? label.trim() : '';
    if (!name || name.length > 100) throw new HttpError(400, 'Enter a link label of 1 to 100 characters.');
    const link = { token: secret(), label: name, createdAt: Date.now(), revokedAt: null, opens: 0 };
    const result = db.prepare(`
      INSERT INTO links (token, deck_id, label, created_at)
      SELECT ?, id, ?, ? FROM decks WHERE id = ? AND owner = ?
    `).run(link.token, name, link.createdAt, deckId, owner);
    if (!result.changes) throw missing();
    return json(res, link, 201);
  }
  if (path.length === 4 && req.method === 'DELETE') {
    const result = db.prepare(`
      UPDATE links SET revoked_at = COALESCE(revoked_at, ?) WHERE token = ? AND deck_id = ?
    `).run(Date.now(), token, deckId);
    if (!result.changes) throw missing();
    return empty(res);
  }
  throw missing();
}
