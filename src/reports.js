import { currentOwner } from './owner.js';
import { ownedDeck } from './decks.js';
import { json, missing } from './http.js';

export function reportRoute({ req, res, db, path }) {
  if (req.method !== 'GET' || path.length !== 3) throw missing();
  const [, id] = path;
  const deck = ownedDeck(db, currentOwner(req, res), id);
  const summary = db.prepare(`
    SELECT COUNT(*) AS opens, COUNT(DISTINCT r.visitor) AS readers,
      COUNT(*) - COUNT(DISTINCT r.visitor) AS reopens,
      COALESCE(ROUND(AVG(r.depth)), 0) AS averageDepth,
      COALESCE(SUM(r.furthest = ?), 0) AS completed
    FROM readings r JOIN links l ON l.token = r.token WHERE l.deck_id = ?
  `).get(deck.pages, id);
  const attention = db.prepare(`
    SELECT a.page, ROUND(AVG(a.milliseconds)) AS averageMs
    FROM attention a JOIN readings r ON r.id = a.reading_id
    JOIN links l ON l.token = r.token WHERE l.deck_id = ? GROUP BY a.page
  `).all(id);
  const dropOffs = db.prepare(`
    SELECT r.furthest AS page, COUNT(*) AS count
    FROM readings r JOIN links l ON l.token = r.token
    WHERE l.deck_id = ? AND r.furthest > 0 GROUP BY r.furthest
  `).all(id);
  const sessions = db.prepare(`
    SELECT r.started_at AS startedAt, l.label, r.furthest, r.depth,
      EXISTS (SELECT 1 FROM readings earlier
        WHERE earlier.token = r.token AND earlier.visitor = r.visitor
          AND (earlier.started_at < r.started_at OR
            (earlier.started_at = r.started_at AND earlier.rowid < r.rowid))) AS reopened,
      COALESCE((SELECT SUM(a.milliseconds) FROM attention a WHERE a.reading_id = r.id), 0) AS activeMs
    FROM readings r JOIN links l ON l.token = r.token
    WHERE l.deck_id = ? ORDER BY r.started_at DESC, r.rowid DESC LIMIT 100
  `).all(id);

  const averageTimes = new Map(attention.map((row) => [row.page, row.averageMs]));
  const exits = new Map(dropOffs.map((row) => [row.page, row.count]));
  let reached = 0;
  const slides = Array.from({ length: deck.pages }, (_, index) => {
    const page = deck.pages - index;
    const endedHere = exits.get(page) ?? 0;
    reached += endedHere;
    return { page, reached, endedHere, averageMs: averageTimes.get(page) ?? 0 };
  }).reverse();
  return json(res, { summary, slides, sessions });
}
