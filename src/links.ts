import { currentOwner, secret } from './owner.ts';
import { ownedDeck } from './decks.ts';
import { empty, HttpError, json, missing, readJson } from './http.ts';
import { readRow } from './store.ts';
import { parseRecipient, readRecipient } from './agent/recipient.ts';
import type { LinkList, ShareLink } from './contracts.ts';
import type { RouteContext } from './http.ts';

export async function linksRoute({ req, res, db, path }: RouteContext) {
  const [, deckId, , token] = path;
  const owner = currentOwner(req, res);
  if (!deckId) throw missing();
  await ownedDeck(db, owner, deckId);

  if (path.length === 3 && req.method === 'GET') {
    const links = (await db.prepare(`
      SELECT l.token, l.label, l.created_at AS "createdAt", l.revoked_at AS "revokedAt",
        l.recipient_name AS "recipientName", l.recipient_firm AS "recipientFirm",
        (SELECT COUNT(*) FROM readings r WHERE r.token = l.token) AS opens
      FROM links l WHERE l.deck_id = ? ORDER BY l.created_at DESC
    `).all(deckId)).map((row) => ({
      ...readRow(row, {
        token: 'text', label: 'text', createdAt: 'number', revokedAt: 'nullableNumber', opens: 'number',
      }),
      ...readRecipient(row),
    }));
    return json<LinkList>(res, { links });
  }
  if (path.length === 3 && req.method === 'POST') {
    const body = await readJson(req);
    const name = typeof body.label === 'string' ? body.label.trim() : '';
    if (!name || name.length > 100) throw new HttpError(400, 'Enter a link label of 1 to 100 characters.');
    const link: ShareLink = {
      token: secret(), label: name, createdAt: Date.now(), revokedAt: null, opens: 0,
      ...parseRecipient(body),
    };
    const result = await db.prepare(`
      INSERT INTO links (token, deck_id, label, created_at, recipient_name, recipient_firm)
      SELECT ?, id, ?, ?, ?, ? FROM decks WHERE id = ? AND owner = ?
    `).run(link.token, name, link.createdAt, link.recipientName, link.recipientFirm, deckId, owner);
    if (!result.changes) throw missing();
    return json(res, link, 201);
  }
  if (path.length === 4 && token && req.method === 'DELETE') {
    const result = await db.prepare(`
      UPDATE links SET revoked_at = COALESCE(revoked_at, ?) WHERE token = ? AND deck_id = ?
    `).run(Date.now(), token, deckId);
    if (!result.changes) throw missing();
    return empty(res);
  }
  throw missing();
}
