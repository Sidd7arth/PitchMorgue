import { currentOwner } from './owner.ts';
import { ownedDeck } from './decks.ts';
import { json, missing } from './http.ts';
import { readRow } from './store.ts';
import { rankPriorities } from './agent/priority.ts';
import type { DeckReport } from './contracts.ts';
import type { RouteContext } from './http.ts';

export async function reportRoute({ req, res, db, path }: RouteContext) {
  const [, id] = path;
  if (req.method !== 'GET' || path.length !== 3 || !id) throw missing();
  const deck = await ownedDeck(db, currentOwner(req, res), id);
  const summaryRow = await db.prepare(`
    SELECT COUNT(*) AS opens, COUNT(DISTINCT r.visitor) AS readers,
      COUNT(*) - COUNT(DISTINCT r.visitor) AS reopens,
      COALESCE(ROUND(AVG(r.depth)), 0) AS "averageDepth",
      COALESCE(SUM(CASE WHEN r.furthest = ? THEN 1 ELSE 0 END), 0) AS completed
    FROM readings r JOIN links l ON l.token = r.token WHERE l.deck_id = ?
  `).get(deck.pages, id);
  const summary = readRow(summaryRow, {
    opens: 'number', readers: 'number', reopens: 'number', averageDepth: 'number', completed: 'number',
  });
  const attention = (await db.prepare(`
    SELECT a.page, ROUND(AVG(a.milliseconds)) AS "averageMs"
    FROM attention a JOIN readings r ON r.id = a.reading_id
    JOIN links l ON l.token = r.token WHERE l.deck_id = ? GROUP BY a.page
  `).all(id)).map((row) => readRow(row, { page: 'number', averageMs: 'number' }));
  const dropOffs = (await db.prepare(`
    SELECT r.furthest AS page, COUNT(*) AS count
    FROM readings r JOIN links l ON l.token = r.token
    WHERE l.deck_id = ? AND r.furthest > 0 GROUP BY r.furthest
  `).all(id)).map((row) => readRow(row, { page: 'number', count: 'number' }));
  const visits = (await db.prepare(`
    SELECT r.id, r.started_at AS "startedAt", l.label, r.furthest, r.depth,
      l.token, l.revoked_at AS "revokedAt",
      EXISTS (SELECT 1 FROM agent_insights i
        WHERE i.reading_id = r.id AND i.status <> 'pending') AS decided,
      EXISTS (SELECT 1 FROM readings earlier
        WHERE earlier.token = r.token AND earlier.visitor = r.visitor
          AND (earlier.started_at < r.started_at OR
            (earlier.started_at = r.started_at AND earlier.rowid < r.rowid))) AS reopened,
      COALESCE((SELECT SUM(a.milliseconds) FROM attention a WHERE a.reading_id = r.id), 0) AS "activeMs"
    FROM readings r JOIN links l ON l.token = r.token
    WHERE l.deck_id = ? ORDER BY r.started_at DESC, r.rowid DESC LIMIT 100
  `).all(id)).map((row) => ({
    ...readRow(row, { token: 'text', revokedAt: 'nullableNumber', decided: 'flag' }),
    session: readRow(row, {
      id: 'text', startedAt: 'number', label: 'text', furthest: 'number', depth: 'number',
      reopened: 'flag', activeMs: 'number',
    }),
  }));
  const sessions = visits.map((visit) => visit.session);
  const priorities = rankPriorities(visits, deck.pages);

  const averageTimes = new Map(attention.map((row) => [row.page, row.averageMs]));
  const exits = new Map(dropOffs.map((row) => [row.page, row.count]));
  let reached = 0;
  const slides = Array.from({ length: deck.pages }, (_, index) => {
    const page = deck.pages - index;
    const endedHere = exits.get(page) ?? 0;
    reached += endedHere;
    return { page, reached, endedHere, averageMs: averageTimes.get(page) ?? 0 };
  }).reverse();
  return json<DeckReport>(res, { summary, slides, sessions, priorities });
}
