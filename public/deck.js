import {
  createLink, deleteDeck, displayTime, el, find, getDeck, getReport,
  listLinks, revokeLink, seconds, showError,
} from './client.js';

/** @param {HTMLElement} root @param {string} id */
export async function renderDeck(root, id) {
  const deck = await getDeck(id);
  root.innerHTML = `
    <a href="/" class="back-link">← Deck library</a>
    <div class="detail-heading">
      <div><h1></h1><p class="muted" id="deck-meta"></p></div>
      <button type="button" class="button secondary danger" id="delete-deck">Delete deck</button>
    </div>
    <section class="surface panel" aria-labelledby="links-title">
      <div class="panel-heading"><h2 id="links-title">Share links</h2></div>
      <form id="link-form" class="inline-form">
        <label class="sr-only" for="link-label">Link label</label>
        <input class="field" name="label" id="link-label" maxlength="100" placeholder="Investor or group name" required>
        <button type="submit" class="button">Create link</button>
      </form>
      <p id="link-message" role="status" hidden></p>
      <p id="detail-error" class="error" role="alert" hidden></p>
      <div id="share-links"></div>
    </section>
    <section class="report" aria-labelledby="report-title">
      <div class="panel-heading">
        <h2 id="report-title">Reading activity</h2>
        <button type="button" class="button secondary" id="refresh-report">Refresh</button>
      </div>
      <p id="report-error" class="error" role="alert" hidden></p>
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
          <thead><tr><th scope="col">Opened</th><th scope="col">Link</th><th scope="col">Furthest slide</th><th scope="col">Scroll depth</th><th scope="col">Active time</th><th scope="col">Visit</th></tr></thead>
          <tbody id="sessions"></tbody>
        </table></div>
      </div>
    </section>`;
  find(root, 'h1', 'h1').textContent = deck.title;
  find(root, '#deck-meta', 'p').textContent = deck.pages + (deck.pages === 1 ? ' slide' : ' slides');
  document.title = deck.title + ' | PitchMorgue';

  const form = find(root, '#link-form', 'form');
  const label = find(form, '#link-label', 'input');
  const create = find(form, 'button', 'button');
  const shareList = find(root, '#share-links', 'div');
  const status = find(root, '#link-message', 'p');
  const error = find(root, '#detail-error', 'p');
  const reportError = find(root, '#report-error', 'p');
  const refresh = find(root, '#refresh-report', 'button');
  const remove = find(root, '#delete-deck', 'button');

  async function loadLinks() {
    const { links } = await listLinks(id);
    shareList.replaceChildren();
    if (!links.length) shareList.append(el('p', 'muted link-empty', 'Create a link to share this deck.'));
    for (const link of links) {
      const row = el('div', 'share-row');
      const description = el('div', 'share-label');
      const meta = link.opens + (link.opens === 1 ? ' open' : ' opens');
      description.append(el('strong', '', link.label), el('small', 'muted', meta));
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
            await loadLinks();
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

  async function loadReport() {
    refresh.disabled = true;
    reportError.hidden = true;
    try {
      const { summary, slides, sessions } = await getReport(id);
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
      find(root, '#no-sessions', 'p').hidden = sessions.length > 0;
      find(root, '#sessions-wrap', 'div').hidden = sessions.length === 0;
      find(root, '#sessions', 'tbody').replaceChildren(...sessions.map((entry) => {
        const row = document.createElement('tr');
        const values = [
          displayTime.format(entry.startedAt), entry.label, entry.furthest || '—',
          entry.depth + '%', seconds(entry.activeMs), entry.reopened ? 'Return' : 'First',
        ];
        row.append(...values.map((value) => el('td', '', String(value))));
        return row;
      }));
    } catch (failure) {
      showError(reportError, failure);
    } finally {
      refresh.disabled = false;
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (create.disabled) return;
    void runAction(create, async () => {
      await createLink(id, label.value);
      form.reset();
      await loadLinks();
    });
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
