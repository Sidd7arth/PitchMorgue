import type { SQLOutputValue } from 'node:sqlite';
import { ownedDeck } from '../decks.ts';
import { HttpError, missing } from '../http.ts';
import { digest, secret } from '../owner.ts';
import { atomic, isPostgres } from '../database.ts';
import type { Database } from '../database.ts';
import { readRow } from '../store.ts';
import type { Insight, Recipient } from './contracts.ts';
import { loadSlideTexts } from './pdf.ts';
import { normalizeContext, reconsiderAnalysis, runAnalysis } from './pipeline.ts';
import { createModelClient } from './provider.ts';
import { readRecipient } from './recipient.ts';
import { readTelemetry } from './telemetry.ts';
import { validateApprovalEmail } from './verify.ts';

export interface ReadingScope {
  owner: string;
  deckId: string;
  readingId: string;
}

export type Decision =
  | { insightId: string; decision: 'approved'; version: 'original' | 'revised'; email: string }
  | { insightId: string; decision: 'rejected' };

interface AnalysisResult {
  insight: Insight;
  cached: boolean;
}

interface PendingAnalysis {
  hash: string;
  work: Promise<AnalysisResult>;
}

const inFlight = new WeakMap<Database, Map<string, PendingAnalysis>>();
const conflict = () => new HttpError(409, 'This decision is unavailable. Reload the session.');

async function coalesce(
  db: Database, hash: string, generate: () => Promise<AnalysisResult>, key = hash,
): Promise<AnalysisResult> {
  let pending = inFlight.get(db);
  if (!pending) {
    pending = new Map();
    inFlight.set(db, pending);
  }
  const existing = pending.get(key);
  if (existing) {
    if (existing.hash !== hash) throw conflict();
    return { insight: (await existing.work).insight, cached: true };
  }
  // An instance-local promise alone cannot guard two concurrent serverless invocations.
  async function guarded() {
    if (!isPostgres(db)) return generate();
    const lease = secret();
    const claim = await db.prepare(`
      INSERT INTO generation_locks VALUES (?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET lease = excluded.lease, expires_at = excluded.expires_at
      WHERE generation_locks.expires_at < ?
    `).run(key, lease, Date.now() + 120_000, Date.now());
    if (!claim.changes) throw new HttpError(409, 'Analysis already running. Reload the session.');
    try {
      return await generate();
    } finally {
      await db.prepare('DELETE FROM generation_locks WHERE id = ? AND lease = ?').run(key, lease);
    }
  }
  const work = guarded();
  pending.set(key, { hash, work });
  try {
    return await work;
  } finally {
    pending.delete(key);
  }
}

async function requireReading(db: Database, { owner, deckId, readingId }: ReadingScope): Promise<Recipient> {
  await ownedDeck(db, owner, deckId);
  const row = await db.prepare(`
    SELECT l.recipient_name AS "recipientName", l.recipient_firm AS "recipientFirm"
    FROM readings r JOIN links l ON l.token = r.token
    WHERE r.id = ? AND l.deck_id = ?
  `).get(readingId, deckId);
  if (!row) throw missing();
  return readRecipient(row);
}

function toInsight(row: Record<string, SQLOutputValue>): Insight {
  const { id, readingId, createdAt, decidedAt, traceJson } = readRow(row, {
    id: 'text', readingId: 'text', createdAt: 'number', decidedAt: 'nullableNumber', traceJson: 'text',
  });
  const { status, selectedVersion, finalEmail, revisionJson } = row;
  if ((status !== 'pending' && status !== 'approved' && status !== 'rejected') ||
      (selectedVersion !== null && selectedVersion !== 'original' && selectedVersion !== 'revised') ||
      (finalEmail !== null && typeof finalEmail !== 'string') ||
      (revisionJson !== null && typeof revisionJson !== 'string')) {
    throw new Error('Unexpected stored insight');
  }
  return {
    id, readingId, createdAt, trace: JSON.parse(traceJson), status, selectedVersion, finalEmail, decidedAt,
    revision: revisionJson === null ? null : JSON.parse(revisionJson),
  };
}

const columns = `id, reading_id AS "readingId", created_at AS "createdAt", trace_json AS "traceJson",
  status, revision_json AS "revisionJson", selected_version AS "selectedVersion",
  final_email AS "finalEmail", decided_at AS "decidedAt"`;

// A final decision takes precedence over every cached snapshot of the same reading.
async function findInsight(db: Database, readingId: string, hash: string | null = null): Promise<Insight | null> {
  const row = await db.prepare(`
    SELECT ${columns} FROM agent_insights
    WHERE reading_id = ? AND (CAST(? AS TEXT) IS NULL OR input_hash = ? OR status <> 'pending')
    ORDER BY (status <> 'pending') DESC, created_at DESC, rowid DESC LIMIT 1
  `).get(readingId, hash, hash);
  return row ? toInsight(row) : null;
}

export async function getInsight(db: Database, scope: ReadingScope): Promise<Insight | null> {
  await requireReading(db, scope);
  return findInsight(db, scope.readingId);
}

export async function analyze(
  db: Database, scope: ReadingScope, askPage: number | null,
): Promise<AnalysisResult> {
  const { owner, deckId, readingId } = scope;
  const latest = await getInsight(db, scope);
  if (latest && latest.status !== 'pending') return { insight: latest, cached: true };

  const telemetry = await readTelemetry(db, owner, deckId, readingId, askPage);
  if (!telemetry.furthest) throw new HttpError(422, 'No slide activity recorded yet.');
  const client = createModelClient();
  const bodies = await loadSlideTexts(db, owner, deckId);
  const recipient = await requireReading(db, scope);
  const hash = digest(JSON.stringify([
    'v4', deckId, readingId, telemetry, recipient.recipientName, recipient.recipientFirm,
    bodies.map(digest), client.providerOrder, client.model,
  ]));
  const hit = await findInsight(db, readingId, hash);
  if (hit) return { insight: hit, cached: true };

  return coalesce(db, hash, async () => {
    const saved = await findInsight(db, readingId, hash);
    if (saved) return { insight: saved, cached: true };
    const trace = await runAnalysis(client, telemetry, bodies, recipient);
    return atomic(db, async db => {
      if (isPostgres(db)) await db.prepare('SELECT id FROM readings WHERE id = ? FOR UPDATE').get(scope.readingId);
      await requireReading(db, scope);
      const winner = await findInsight(db, readingId, hash);
      if (winner) return { insight: winner, cached: true };
      const row = await db.prepare(`
        INSERT INTO agent_insights (id, reading_id, input_hash, trace_json, created_at)
        VALUES (?, ?, ?, ?, ?) RETURNING ${columns}
      `).get(secret(), readingId, hash, JSON.stringify(trace), Date.now());
      if (!row) throw missing();
      return { insight: toInsight(row), cached: false };
    });
  });
}

async function revisionTarget(db: Database, readingId: string, insightId: string, context: string): Promise<Insight> {
  const row = await db.prepare(`
    SELECT ${columns}, EXISTS (
      SELECT 1 FROM agent_insights WHERE reading_id = ? AND status <> 'pending'
    ) AS locked
    FROM agent_insights WHERE id = ? AND reading_id = ?
  `).get(readingId, insightId, readingId);
  if (!row) throw missing();
  if (row.locked) throw conflict();
  const insight = toInsight(row);
  if (insight.revision && insight.revision.context !== context) throw conflict();
  return insight;
}

export async function reconsider(
  db: Database, scope: ReadingScope, insightId: string, input: unknown,
): Promise<AnalysisResult> {
  const context = normalizeContext(input);
  const { owner, deckId, readingId } = scope;
  await requireReading(db, scope);
  const original = await revisionTarget(db, readingId, insightId, context);
  if (original.revision) return { insight: original, cached: true };

  // Only one note may be in flight per insight. Identical submissions share its ACT.
  const hash = digest(JSON.stringify([insightId, context]));
  return coalesce(db, hash, async () => {
    const saved = await revisionTarget(db, readingId, insightId, context);
    if (saved.revision) return { insight: saved, cached: true };
    const bodies = await loadSlideTexts(db, owner, deckId);
    const recipient = await requireReading(db, scope);
    const trace = await reconsiderAnalysis(createModelClient(), original.trace, bodies, recipient, context);
    return atomic(db, async db => {
      if (isPostgres(db)) await db.prepare('SELECT id FROM readings WHERE id = ? FOR UPDATE').get(scope.readingId);
      await requireReading(db, scope);
      const winner = await revisionTarget(db, readingId, insightId, context);
      if (winner.revision) return { insight: winner, cached: true };
      const revision = { context, createdAt: Date.now(), trace };
      const row = await db.prepare(`
        UPDATE agent_insights SET revision_json = ?
        WHERE id = ? AND reading_id = ? AND status = 'pending' AND revision_json IS NULL
        RETURNING ${columns}
      `).get(JSON.stringify(revision), insightId, readingId);
      if (!row) throw conflict();
      return { insight: toInsight(row), cached: false };
    });
  }, insightId);
}

export async function decide(db: Database, scope: ReadingScope, input: Decision): Promise<Insight> {
  return atomic(db, async db => {
    if (isPostgres(db)) await db.prepare('SELECT id FROM readings WHERE id = ? FOR UPDATE').get(scope.readingId);
    await requireReading(db, scope);
    const { readingId } = scope;
    const target = await db.prepare(`
      SELECT status, revision_json IS NOT NULL AS revised FROM agent_insights
      WHERE id = ? AND reading_id = ?
    `).get(input.insightId, readingId);
    if (!target) throw missing();
    if (target.status !== 'pending') throw conflict();
    const version = input.decision === 'approved' ? input.version : null;
    if (version === 'revised' && !target.revised) throw conflict();
    const email = input.decision === 'approved' ? validateApprovalEmail(input.email) : null;
    const row = await db.prepare(`
      UPDATE agent_insights SET status = ?, selected_version = ?, final_email = ?, decided_at = ?
      WHERE id = ? AND reading_id = ? AND status = 'pending'
        AND NOT EXISTS (SELECT 1 FROM agent_insights WHERE reading_id = ? AND status <> 'pending')
      RETURNING ${columns}
    `).get(input.decision, version, email, Date.now(), input.insightId, readingId, readingId);
    if (!row) throw conflict();
    return toInsight(row);
  });
}
