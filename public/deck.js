import {
  createLink, deleteDeck, displayTime, el, find, getDeck, getReport,
  listLinks, revokeLink, seconds, showError,
} from './client.js';
import { AgentApiError, createAgentClient } from './agent-client.js';
import { createTracePanel } from './agent-panel.js';
import { createPriorityList } from './agent-priority.js';

/** @param {HTMLElement} root @param {string} id */
export async function renderDeck(root, id) {
  const deck = await getDeck(id);
  root.innerHTML = `
    <header class="inbox-heading">
      <div>
        <p id="deck-meta" class="muted"></p>
        <h1>Who deserves a follow-up?</h1>
        <p class="muted">Review the evidence, challenge the AI and decide what to say.</p>
      </div>
      <div class="inbox-actions">
        <button type="button" class="button secondary" id="refresh-report">Refresh</button>
        <button type="button" class="button" id="share-deck" aria-controls="share-section">Share deck</button>
      </div>
    </header>
    <p id="report-error" class="notice error" role="alert" hidden></p>
    <div class="inbox-grid">
      <aside id="priority-list" aria-label="Review queue"></aside>
      <section class="surface panel inbox-reading" aria-labelledby="selected-reading">
        <h2 id="selected-reading" tabindex="-1">Investor review</h2>
        <p class="muted" id="reading-facts" hidden></p>
        <p class="muted" id="review-help">Choose a visit from the review queue or recent sessions.</p>
        <div id="review-panel"></div>
      </section>
    </div>
    <details class="surface panel inbox-section" id="share-section">
      <summary>Share links and deck settings</summary>
      <form id="link-form" class="inline-form">
        <label>Link label
          <input class="field" name="label" id="link-label" maxlength="100" placeholder="Investor or group name" required>
        </label>
        <label>Recipient name <span class="muted">(optional)</span>
          <input class="field" name="recipientName" id="recipient-name" maxlength="100" autocomplete="off">
        </label>
        <label>Firm <span class="muted">(optional)</span>
          <input class="field" name="recipientFirm" id="recipient-firm" maxlength="100" autocomplete="off">
        </label>
        <button type="submit" class="button">Create link</button>
      </form>
      <p id="link-message" role="status" hidden></p>
      <p id="detail-error" class="error" role="alert" hidden></p>
      <div id="share-links"></div>
      <button type="button" class="button secondary danger" id="delete-deck">Delete deck</button>
    </details>
    <details class="surface panel inbox-section" id="reading-activity">
      <summary>Detailed reading activity</summary>
      <div class="report">
      <div class="metrics" id="metrics"></div>
      <div class="surface panel">
        <h2>Slide performance</h2>
        <p class="muted">Average active time among readers who spent time on each slide.</p>
        <div class="table-wrap"><table>
          <thead><tr><th scope="col">Slide</th><th scope="col">Average time</th><th scope="col">Reached this far</th><th scope="col">Ended here</th></tr></thead>
          <tbody id="slides"></tbody>
        </table></div>
      </div>
      <div class="surface panel">
        <h2>Recent sessions</h2>
        <p class="muted" id="no-sessions">Sessions appear here after someone opens a share link.</p>
        <div class="table-wrap" id="sessions-wrap" hidden><table>
          <thead><tr><th scope="col">Opened</th><th scope="col">Link</th><th scope="col">Furthest slide</th><th scope="col">Scroll depth</th><th scope="col">Active time</th><th scope="col">Visit</th><th scope="col">Review</th></tr></thead>
          <tbody id="sessions"></tbody>
        </table></div>
      </div>
      </div>
    </details>`;
  const pages = deck.pages + (deck.pages === 1 ? ' slide' : ' slides');
  find(root, '#deck-meta', 'p').textContent = deck.title + ' · ' + pages;
  document.title = deck.title + ' | PitchMorgue';

  const form = find(root, '#link-form', 'form');
  const label = find(form, '#link-label', 'input');
  const recipientName = find(form, '#recipient-name', 'input');
  const recipientFirm = find(form, '#recipient-firm', 'input');
  const create = find(form, 'button', 'button');
  const shareList = find(root, '#share-links', 'div');
  const status = find(root, '#link-message', 'p');
  const error = find(root, '#detail-error', 'p');
  const reportError = find(root, '#report-error', 'p');
  const refresh = find(root, '#refresh-report', 'button');
  const share = find(root, '#share-deck', 'button');
  const shareSection = find(root, '#share-section', 'details');
  const remove = find(root, '#delete-deck', 'button');
  const priorityList = find(root, '#priority-list', 'aside');
  const selectedHeading = find(root, '#selected-reading', 'h2');
  const readingFacts = find(root, '#reading-facts', 'p');
  const reviewHelp = find(root, '#review-help', 'p');
  const reviewPanel = find(root, '#review-panel', 'div');
  const sessionsWrap = find(root, '#sessions-wrap', 'div');
  const sessionTable = find(sessionsWrap, '#sessions', 'tbody');
  const sessionHeaders = sessionsWrap.querySelectorAll('thead th');
  const agent = createAgentClient(id);
  /** @type {Map<string, import('../src/agent/contracts.ts').Insight['status']>} */
  const saved = new Map();
  /** @type {string | null} */
  let selectedId = null;

  function updateQueueSelection() {
    for (const button of priorityList.querySelectorAll('button[data-reading-id]')) {
      const readingId = button.getAttribute('data-reading-id') ?? '';
      button.setAttribute('aria-pressed', String(readingId === selectedId));
      const badge = find(button, '.agent-priority-status', 'span');
      const state = saved.get(readingId);
      badge.textContent = state === 'pending' ? 'Analysis saved' : state === 'approved' ? 'Approved' : state === 'rejected' ? 'Rejected' : '';
      badge.hidden = !state;
    }
  }

  /** @param {string} readingId @param {import('../src/agent/contracts.ts').Insight | null} insight */
  function updateSaved(readingId, insight) {
    if (insight) saved.set(readingId, insight.status);
    else saved.delete(readingId);
    updateQueueSelection();
  }

  /** @type {typeof agent} */
  const reviewClient = {
    ...agent,
    async getInsight(readingId) {
      const result = await agent.getInsight(readingId);
      updateSaved(readingId, result.insight);
      return result;
    },
    async analyze(readingId, askPage) {
      const result = await agent.analyze(readingId, askPage);
      updateSaved(readingId, result.insight);
      return result;
    },
    async decide(readingId, decision) {
      try {
        const result = await agent.decide(readingId, decision);
        updateSaved(readingId, result.insight);
        void loadReport();
        return result;
      } catch (failure) {
        if (failure instanceof AgentApiError && failure.status === 409) void loadReport();
        throw failure;
      }
    },
  };

  async function loadLinks() {
    const { links } = await listLinks(id);
    shareList.replaceChildren();
    if (!links.length) shareList.append(el('p', 'muted link-empty', 'Create a link to share this deck.'));
    for (const link of links) {
      const row = el('div', 'share-row');
      const description = el('div', 'share-label');
      const meta = link.opens + (link.opens === 1 ? ' open' : ' opens');
      const recipient = [link.recipientName, link.recipientFirm].filter(Boolean).join(' · ');
      description.append(el('strong', '', link.label), el('small', 'muted', recipient ? recipient + ' · ' + meta : meta));
      row.append(description);
      if (link.revokedAt) {
        row.append(el('span', 'revoked', 'Revoked'));
      } else {
        const controls = el('div', 'link-controls');
        const address = new URL('/r/' + link.token, location.origin).href;
        const url = el('input', 'field share-url');
        url.type = 'text';
        url.value = address;
        url.readOnly = true;
        url.setAttribute('aria-label', 'Share URL for ' + link.label);
        url.addEventListener('focus', () => url.select());
        const copy = el('button', 'button secondary', 'Copy');
        copy.type = 'button';
        copy.addEventListener('click', async () => {
          status.hidden = false;
          try {
            await navigator.clipboard.writeText(address);
            status.textContent = 'Share link copied.';
          } catch {
            url.focus();
            url.select();
            status.textContent = 'Share link selected. Use your browser’s copy command.';
          }
        });
        const revoke = el('button', 'button secondary danger', 'Revoke');
        revoke.type = 'button';
        revoke.addEventListener('click', async () => {
          if (!confirm('Revoke this share link? Anyone using it will lose access.')) return;
          await runAction(revoke, async () => {
            await revokeLink(id, link.token);
            await Promise.all([loadLinks(), loadReport()]);
          });
        });
        controls.append(url, copy, revoke);
        row.append(controls);
      }
      shareList.append(row);
    }
  }

  /** @param {HTMLButtonElement} button @param {() => Promise<void>} action */
  async function runAction(button, action) {
    button.disabled = true;
    error.hidden = true;
    status.hidden = true;
    try {
      await action();
    } catch (failure) {
      showError(error, failure);
    } finally {
      button.disabled = false;
    }
  }

  /** @type {Map<string, { row: HTMLTableRowElement, session: import('../src/agent/contracts.ts').Session, panel?: HTMLDetailsElement }>} */
  const visits = new Map();

  /** @param {import('../src/agent/contracts.ts').Session} session */
  function showReadingFacts(session) {
    const reached = session.furthest ? `Reached slide ${session.furthest} of ${deck.pages}` : 'No slide reached';
    selectedHeading.textContent = session.label;
    readingFacts.textContent = [seconds(session.activeMs) + ' active', reached,
      session.reopened ? 'Return visit' : 'First visit'].join(' · ');
    readingFacts.hidden = false;
  }

  /** @param {string} readingId @param {boolean} [focus] */
  function reviewSession(readingId, focus = true) {
    const visit = visits.get(readingId);
    if (!visit) return;
    const previous = selectedId ? visits.get(selectedId)?.panel : undefined;
    if (previous && previous !== visit.panel) {
      previous.open = false;
      previous.hidden = true;
    }
    if (!visit.panel) {
      visit.panel = createTracePanel(visit.session, reviewClient, { pages: deck.pages });
      reviewPanel.append(visit.panel);
    }
    selectedId = readingId;
    visit.panel.hidden = false;
    visit.panel.open = true;
    showReadingFacts(visit.session);
    reviewHelp.hidden = true;
    updateQueueSelection();
    if (focus) {
      selectedHeading.focus({ preventScroll: true });
      selectedHeading.scrollIntoView({ block: 'nearest' });
    }
  }

  /** @param {import('../src/contracts.ts').DeckReport} report */
  function renderSessions(report) {
    const { sessions } = report;
    const ids = new Set(sessions.map((session) => session.id));
    for (const [readingId, visit] of visits) {
      if (ids.has(readingId)) continue;
      visit.row.remove();
      visit.panel?.remove();
      saved.delete(readingId);
      visits.delete(readingId);
    }

    // Keep the live panel, edits and focus with the reading as new visits arrive.
    sessions.forEach((entry, index) => {
      let visit = visits.get(entry.id);
      if (!visit) {
        const row = el('tr', 'session-facts');
        visit = { row, session: entry };
        visits.set(entry.id, visit);
      }
      visit.session = entry;
      const values = [
        displayTime.format(entry.startedAt), entry.label, entry.furthest || '—',
        entry.depth + '%', seconds(entry.activeMs), entry.reopened ? 'Return' : 'First',
      ];
      visit.row.replaceChildren(...values.map((value, i) => {
        const cell = el('td', '', String(value));
        cell.dataset.label = sessionHeaders[i]?.textContent ?? '';
        return cell;
      }));
      const action = el('td', 'session-review');
      const button = el('button', 'button secondary', 'Review');
      button.type = 'button';
      button.setAttribute('aria-label', `Review ${entry.label}, ${values[0]}`);
      button.addEventListener('click', () => reviewSession(entry.id));
      action.append(button);
      visit.row.append(action);
      const before = sessionTable.rows[index] ?? null;
      if (before !== visit.row) {
        sessionTable.insertBefore(visit.row, before);
      }
    });
    find(root, '#no-sessions', 'p').hidden = sessions.length > 0;
    sessionsWrap.hidden = sessions.length === 0;
    const list = createPriorityList(report, reviewSession);
    const empty = el('section', 'surface panel inbox-empty');
    empty.append(el('h2', '', 'Review queue'), el('p', 'muted', sessions.length
      ? 'No visits are waiting in the queue. Open a visit in detailed reading activity.'
      : 'Share this deck to start collecting reading activity.'));
    priorityList.replaceChildren(list ?? empty);
    if (!selectedId || !ids.has(selectedId)) {
      selectedId = null;
      selectedHeading.textContent = 'Investor review';
      readingFacts.hidden = true;
      reviewHelp.hidden = false;
      const first = report.priorities.find(({ readingId }) => ids.has(readingId));
      if (first) reviewSession(first.readingId, false);
    } else {
      const selected = visits.get(selectedId);
      if (selected) showReadingFacts(selected.session);
    }
    updateQueueSelection();
  }

  // A decision can refresh the rankings while a manual refresh is in flight.
  let reportRequest = 0;
  async function loadReport() {
    const request = ++reportRequest;
    refresh.disabled = true;
    reportError.hidden = true;
    try {
      const report = await getReport(id);
      if (request !== reportRequest) return;
      const { summary, slides } = report;
      const figures = /** @type {const} */ ([
        ['Opens', summary.opens], ['Readers', summary.readers], ['Reopens', summary.reopens],
        ['Average depth', summary.averageDepth + '%'], ['Reached last slide', summary.completed],
      ]);
      find(root, '#metrics', 'div').replaceChildren(...figures.map(([label, value]) => {
        const tile = el('div', 'surface metric');
        tile.append(el('span', 'muted', label), el('strong', '', String(value)));
        return tile;
      }));
      const max = Math.max(1, ...slides.map((slide) => slide.averageMs));
      find(root, '#slides', 'tbody').replaceChildren(...slides.map((slide) => {
        const row = document.createElement('tr');
        const heading = el('th', '', String(slide.page));
        heading.scope = 'row';
        const time = el('td', 'attention-cell');
        const bar = el('meter', 'attention-bar');
        bar.max = max;
        bar.value = slide.averageMs;
        bar.setAttribute('aria-hidden', 'true');
        time.append(bar, el('span', '', seconds(slide.averageMs)));
        row.append(heading, time, el('td', '', String(slide.reached)), el('td', '', String(slide.endedHere)));
        return row;
      }));
      renderSessions(report);
    } catch (failure) {
      if (request === reportRequest) showError(reportError, failure);
    } finally {
      if (request === reportRequest) refresh.disabled = false;
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (create.disabled) return;
    void runAction(create, async () => {
      await createLink(id, label.value, { recipientName: recipientName.value, recipientFirm: recipientFirm.value });
      form.reset();
      await loadLinks();
    });
  });
  share.addEventListener('click', () => {
    shareSection.open = true;
    label.focus();
  });
  remove.addEventListener('click', () => {
    if (!confirm('Delete this deck, its share links, and all reading activity?')) return;
    void runAction(remove, async () => {
      await deleteDeck(id);
      location.assign('/');
    });
  });
  refresh.addEventListener('click', async () => {
    await Promise.all([loadReport(), loadLinks().catch((failure) => showError(error, failure))]);
  });
  await Promise.all([loadReport(), loadLinks().catch((failure) => showError(error, failure))]);
}
