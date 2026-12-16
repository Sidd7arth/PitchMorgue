import type { Priority, Session } from './contracts.ts';

interface Visit {
  session: Session;
  token: string;
  revokedAt: number | null;
  decided: 0 | 1;
}

const rank: Record<Priority['reason'], number> = {
  return: 0,
  sustained: 1,
  early_stop: 2,
  other: 3,
};

function reasonFor(session: Session, pages: number): Priority['reason'] {
  if (session.reopened) return 'return';
  if (session.activeMs >= 90_000) return 'sustained';
  if (session.furthest < pages) return 'early_stop';
  return 'other';
}

export function rankPriorities(visits: readonly Visit[], pages: number): Priority[] {
  const seen = new Set<string>();
  const candidates: { session: Session; reason: Priority['reason'] }[] = [];
  for (const { session, token, revokedAt, decided } of visits) {
    // Newest first. An ineligible visit still supersedes older visits on this link.
    if (seen.has(token)) continue;
    seen.add(token);
    if (revokedAt !== null || decided || !session.activeMs || !session.furthest) continue;
    candidates.push({ session, reason: reasonFor(session, pages) });
  }

  // Stable sort preserves the report's timestamp and rowid order on exact ties.
  return candidates
    .sort((a, b) => rank[a.reason] - rank[b.reason] || b.session.activeMs - a.session.activeMs)
    .slice(0, 3)
    .map(({ session, reason }) => ({ readingId: session.id, reason }));
}
