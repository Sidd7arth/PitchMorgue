import type { Database } from '../database.ts';
import { HttpError, missing } from '../http.ts';
import { readRow } from '../store.ts';
import type { Telemetry } from './contracts.ts';

export async function readTelemetry(
  db: Database, owner: string, deckId: string, readingId: string, askPage: number | null,
): Promise<Telemetry> {
  const row = await db.prepare(`
    SELECT d.pages, r.furthest, r.depth,
      EXISTS (SELECT 1 FROM readings earlier
        WHERE earlier.token = r.token AND earlier.visitor = r.visitor
          AND (earlier.started_at < r.started_at OR
            (earlier.started_at = r.started_at AND earlier.rowid < r.rowid))) AS reopened
    FROM readings r JOIN links l ON l.token = r.token JOIN decks d ON d.id = l.deck_id
    WHERE r.id = ? AND d.id = ? AND d.owner = ?
  `).get(readingId, deckId, owner);
  if (!row) throw missing();
  const { pages, furthest, depth, reopened } = readRow(row, {
    pages: 'number', furthest: 'number', depth: 'number', reopened: 'flag',
  });
  if (askPage !== null && (!Number.isInteger(askPage) || askPage < 1 || askPage > pages)) {
    throw new HttpError(400, 'Choose an ask slide within the deck.');
  }

  const times = Array<number>(pages).fill(0);
  const attention = await db.prepare(`
    SELECT page, milliseconds FROM attention
    WHERE reading_id = ? AND page BETWEEN 1 AND ? AND milliseconds > 0
  `).all(readingId, pages);
  for (const entry of attention) {
    const { page, milliseconds } = readRow(entry, { page: 'number', milliseconds: 'number' });
    times[page - 1] = milliseconds;
  }

  // A viewer can jump past the ask. Only recorded dwell counts as reaching it.
  return {
    pages, times, activeMs: times.reduce((sum, ms) => sum + ms, 0), furthest, depth, reopened, askPage,
    reachedAsk: askPage === null ? null : (times[askPage - 1] ?? 0) > 0 ? 1 : 0,
    dropOffPage: furthest > 0 && furthest < pages ? furthest : null,
  };
}
