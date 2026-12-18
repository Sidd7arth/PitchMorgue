import { displayTime, el, seconds } from './client.js';

/** @typedef {import('../src/agent/contracts.ts').Priority} Priority */
/** @typedef {import('../src/agent/contracts.ts').Session} Session */

/**
 * @param {Priority['reason']} reason
 * @param {Session} session
 */
function describeVisit(reason, session) {
  switch (reason) {
    case 'return':
      return 'Return visit · ' + seconds(session.activeMs) + ' active';
    case 'sustained':
      return 'Sustained activity · ' + seconds(session.activeMs);
    case 'early_stop':
      return `Early stop · reached slide ${session.furthest}`;
    case 'other':
      return seconds(session.activeMs) + ' active';
  }
}

/**
 * The report owns ranking and eligibility. Review only identifies the reading
 * for the dashboard to focus, even when several links have the same label.
 * @param {Pick<import('../src/contracts.ts').DeckReport, 'sessions' | 'priorities'>} report
 * @param {(readingId: string) => void} onReview
 */
export function createPriorityList({ sessions, priorities }, onReview) {
  if (!priorities.length) return null;
  const visits = new Map(sessions.map((session) => [session.id, session]));
  const list = el('ol');
  list.setAttribute('role', 'list');
  for (const { readingId, reason } of priorities) {
    const session = visits.get(readingId);
    if (!session) continue;

    const started = displayTime.format(session.startedAt);
    const activity = el('span', 'agent-priority-fact', describeVisit(reason, session));
    const status = el('span', 'agent-priority-status');
    status.hidden = true;
    status.id = 'queue-status-' + readingId;
    const review = el('button', 'agent-priority-row');
    review.type = 'button';
    review.setAttribute('aria-label', `Review #${list.children.length + 1}, ${session.label}, ${started}`);
    review.setAttribute('aria-controls', 'review-panel');
    review.setAttribute('aria-describedby', 'queue-activity-' + readingId + ' ' + status.id);
    activity.id = 'queue-activity-' + readingId;
    review.setAttribute('aria-pressed', 'false');
    review.setAttribute('data-reading-id', readingId);
    const details = el('span', 'agent-priority-details');
    details.append(el('strong', '', session.label), activity, status);
    const arrow = el('span', 'agent-priority-arrow', '→');
    arrow.setAttribute('aria-hidden', 'true');
    review.append(details, arrow);
    review.addEventListener('click', () => onReview(readingId));
    const item = el('li');
    item.append(review);
    list.append(item);
  }
  if (!list.children.length) return null;

  const section = el('section', 'surface panel agent-priorities');
  section.append(el('h2', '', 'Review queue'),
    el('p', 'muted', 'Ranked by reading activity. Activity cannot predict investment.'),
    list);
  return section;
}
