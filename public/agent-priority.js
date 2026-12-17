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
      return { fact: 'Return visit', step: 'Review return visit' };
    case 'sustained':
      return { fact: seconds(session.activeMs) + ' active', step: 'Consider following up' };
    case 'early_stop':
      return { fact: 'Reached slide ' + session.furthest, step: `Review slide ${session.furthest} for clarity` };
    case 'other':
      return { fact: seconds(session.activeMs) + ' active', step: 'Review session' };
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
  for (const { readingId, reason } of priorities) {
    const session = visits.get(readingId);
    if (!session) continue;

    const { fact, step } = describeVisit(reason, session);
    const started = displayTime.format(session.startedAt);
    const visit = el('div');
    visit.append(el('strong', '', session.label), el('p', 'agent-note', started));
    const activity = el('div');
    activity.append(el('span', 'agent-priority-fact', fact), el('p', '', step));

    const review = el('button', 'button secondary', 'Review');
    review.type = 'button';
    review.setAttribute('aria-label', `Review #${list.children.length + 1}, ${session.label}, ${started}`);
    review.addEventListener('click', () => onReview(readingId));
    const row = el('div', 'agent-priority-row');
    row.append(visit, activity, review);
    const item = el('li');
    item.append(row);
    list.append(item);
  }
  if (!list.children.length) return null;

  const section = el('section', 'surface panel agent-priorities');
  section.append(el('h2', '', 'Who to review first'),
    el('p', 'muted', 'Return visits come first, followed by visits with at least 90 seconds of activity, then early stops. Activity cannot predict investment.'),
    list);
  return section;
}
