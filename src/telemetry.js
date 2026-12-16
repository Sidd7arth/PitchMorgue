import { empty, HttpError, json, missing, readJson } from './http.js';
import { digest, secret, validSecret } from './owner.js';
import { sharedDeck } from './reader-access.js';
import { SESSION_LIFETIME } from './config.js';
import { transaction } from './store.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bounded = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;

export async function readingsRoute({ req, res, db, path }) {
  const [, token, , id] = path;
  if (path.length === 3 && req.method === 'POST') {
    const { visitor } = await readJson(req, 1024);
    if (typeof visitor !== 'string' || !uuid.test(visitor)) {
      throw new HttpError(400, 'Invalid reader identifier.');
    }
    const readingId = secret();
    const now = Date.now();
    const result = db.prepare(`
      INSERT INTO readings (id, token, visitor, started_at, updated_at)
      SELECT ?, token, ?, ?, ? FROM links WHERE token = ? AND revoked_at IS NULL
    `).run(readingId, digest(token + visitor.toLowerCase()), now, now, token);
    if (!result.changes) throw missing();
    return json(res, { id: readingId }, 201);
  }

  if (path.length !== 4 || req.method !== 'POST' || !validSecret(id)) throw missing();
  const { furthest, depth, times } = await readJson(req);
  transaction(db, () => {
    const { pages } = sharedDeck(db, token);
    const reading = db.prepare('SELECT started_at FROM readings WHERE id = ? AND token = ?').get(id, token);
    const now = Date.now();
    if (!reading || now - reading.started_at > SESSION_LIFETIME) throw missing();
    if (!bounded(furthest, 1, pages) || !bounded(depth, 0, 100) ||
        !Array.isArray(times) || times.length > furthest ||
        !times.every((value) => bounded(value, 0, SESSION_LIFETIME))) {
      throw new HttpError(400, 'Invalid reading measurements.');
    }
    db.prepare(`
      UPDATE readings SET updated_at = ?, furthest = MAX(furthest, ?), depth = MAX(depth, ?) WHERE id = ?
    `).run(now, furthest, depth, id);
    const save = db.prepare(`
      INSERT INTO attention (reading_id, page, milliseconds) VALUES (?, ?, ?)
      ON CONFLICT (reading_id, page) DO UPDATE SET milliseconds = MAX(milliseconds, excluded.milliseconds)
    `);
    const elapsed = now - reading.started_at + 1000;
    times.forEach((ms, index) => {
      if (ms > 0) save.run(id, index + 1, Math.min(ms, elapsed));
    });
  });
  return empty(res);
}
