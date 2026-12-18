import { empty, HttpError, json, missing, readJson } from './http.ts';
import { digest, secret, validSecret } from './owner.ts';
import { sharedDeck } from './reader-access.ts';
import { SESSION_LIFETIME } from './config.ts';
import { atomic, isPostgres } from './database.ts';
import type { ReadingMeasurements, ReadingSession } from './contracts.ts';
import type { RouteContext } from './http.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bounded = (value: unknown, low: number, high: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high;

function isMeasurement(body: Record<string, unknown>, pages: number): body is Record<string, unknown> & ReadingMeasurements {
  const { furthest, depth, times } = body;
  return bounded(furthest, 1, pages) && bounded(depth, 0, 100) &&
    Array.isArray(times) && times.length <= furthest &&
    times.every((value: unknown) => bounded(value, 0, SESSION_LIFETIME));
}

export async function readingsRoute({ req, res, db, path }: RouteContext) {
  const [, token, , id] = path;
  if (!validSecret(token)) throw missing();
  if (path.length === 3 && req.method === 'POST') {
    const { visitor } = await readJson(req, 1024);
    if (typeof visitor !== 'string' || !uuid.test(visitor)) {
      throw new HttpError(400, 'Invalid reader identifier.');
    }
    const readingId = secret();
    const now = Date.now();
    const result = await db.prepare(`
      INSERT INTO readings (id, token, visitor, started_at, updated_at)
      SELECT ?, token, ?, ?, ? FROM links WHERE token = ? AND revoked_at IS NULL
    `).run(readingId, digest(token + visitor.toLowerCase()), now, now, token);
    if (!result.changes) throw missing();
    return json<ReadingSession>(res, { id: readingId }, 201);
  }

  if (path.length !== 4 || req.method !== 'POST' || !validSecret(id)) throw missing();
  const body = await readJson(req);
  await atomic(db, async db => {
    const { pages } = await sharedDeck(db, token);
    const reading = await db.prepare('SELECT started_at FROM readings WHERE id = ? AND token = ?').get(id, token);
    const now = Date.now();
    if (typeof reading?.started_at !== 'number' || now - reading.started_at > SESSION_LIFETIME) throw missing();
    if (!isMeasurement(body, pages)) {
      throw new HttpError(400, 'Invalid reading measurements.');
    }
    const { furthest, depth, times } = body;
    const max = isPostgres(db) ? 'GREATEST' : 'MAX';
    await db.prepare(`
      UPDATE readings SET updated_at = ${max}(updated_at, ?), furthest = ${max}(furthest, ?),
        depth = ${max}(depth, ?) WHERE id = ?
    `).run(now, furthest, depth, id);
    const elapsed = now - reading.started_at + 1000;
    const rows = times.flatMap((ms, i) => ms > 0 ? [[id, i + 1, Math.min(ms, elapsed)]] : []);
    if (rows.length) await db.prepare(`
      INSERT INTO attention (reading_id, page, milliseconds) VALUES ${rows.map(() => '(?, ?, ?)').join(',')}
      ON CONFLICT (reading_id, page) DO UPDATE SET milliseconds = ${max}(attention.milliseconds, excluded.milliseconds)
    `).run(...rows.flat());
  });
  return empty(res);
}
