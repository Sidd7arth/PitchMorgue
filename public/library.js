import { api, displayDate, el, showError } from './client.js';

export async function renderLibrary(root) {
  const { decks } = await api('/decks');
  root.innerHTML = `
    <section class="library-hero">
      <div>
        <p class="eyebrow">Pitch deck analytics</p>
        <h1>Deck library</h1>
        <p>Share your pitch and see which slides hold attention.</p>
      </div>
      <div class="deck-art" aria-hidden="true"><i></i><i></i><i></i></div>
    </section>
    <div class="library-grid">
      <section class="surface panel" aria-labelledby="decks-heading">
        <header class="panel-heading"><h2 id="decks-heading">Your decks</h2><span class="count"></span></header>
        <div id="deck-list"></div>
      </section>
      <section class="surface panel upload-panel" aria-labelledby="upload-heading">
        <h2 id="upload-heading">Upload a deck</h2>
        <p class="muted">PDF · Up to 30 MB and 150 slides</p>
        <form id="upload-form">
          <label for="deck-title">Deck title</label>
          <input class="field" id="deck-title" name="title" type="text" maxlength="120" placeholder="Series A pitch" required>
          <label class="drop-zone" for="deck-file">
            <span class="upload-icon" aria-hidden="true">↑</span>
            <span id="file-label">Choose a PDF or drop it here</span>
          </label>
          <input class="sr-only" id="deck-file" name="pdf" type="file" accept="application/pdf,.pdf" required>
          <button class="button" type="submit">Upload PDF <span aria-hidden="true">↗</span></button>
          <p class="error" role="alert" hidden></p>
        </form>
      </section>
    </div>`;

  root.querySelector('.count').textContent = String(decks.length);
  const list = root.querySelector('#deck-list');
  if (!decks.length) {
    const emptyState = el('div', 'library-empty');
    emptyState.append(el('span', 'empty-icon', '▤'), el('p', '', 'No decks yet'));
    emptyState.firstElementChild.setAttribute('aria-hidden', 'true');
    emptyState.append(el('p', 'muted', 'Upload a PDF to create your first share link.'));
    list.append(emptyState);
  }

  for (const deck of decks) {
    const row = el('a', 'deck-row');
    row.href = '/decks/' + deck.id;
    const line = el('span', 'deck-row-content');
    line.append(el('strong', '', deck.title));
    const meta = deck.pages + ' slides · ' + deck.opens + ' opens · ' + displayDate.format(deck.createdAt);
    line.append(el('small', 'muted', meta));
    const arrow = el('span', 'deck-row-arrow', '↗');
    arrow.setAttribute('aria-hidden', 'true');
    row.append(line, arrow);
    list.append(row);
  }

  const form = root.querySelector('#upload-form');
  const picker = form.elements.pdf;
  const title = form.elements.title;
  const label = form.querySelector('#file-label');
  const zone = form.querySelector('.drop-zone');
  const submit = form.querySelector('button');
  const error = form.querySelector('[role="alert"]');

  function updateFile() {
    const file = picker.files[0];
    label.textContent = file?.name || 'Choose a PDF or drop it here';
    if (file && !title.value.trim()) title.value = file.name.replace(/\.pdf$/i, '').slice(0, 120);
    error.hidden = true;
  }

  picker.addEventListener('change', updateFile);
  zone.addEventListener('dragover', (event) => {
    event.preventDefault();
    zone.classList.add('dragging');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('dragging'));
  zone.addEventListener('drop', (event) => {
    event.preventDefault();
    zone.classList.remove('dragging');
    if (!event.dataTransfer.files.length) return;
    const transfer = new DataTransfer();
    transfer.items.add(event.dataTransfer.files[0]);
    picker.files = transfer.files;
    updateFile();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const file = picker.files[0];
    error.hidden = true;
    if (file.size > 30 * 1024 * 1024) return showError(error, new Error('Choose a PDF under 30 MB.'));
    submit.disabled = true;
    submit.textContent = 'Uploading…';
    try {
      const params = new URLSearchParams({ title: title.value });
      const deck = await api('/decks?' + params, {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf' },
        body: file,
      });
      location.assign('/decks/' + deck.id);
    } catch (failure) {
      showError(error, failure);
    } finally {
      submit.disabled = false;
      submit.textContent = 'Upload PDF ↗';
    }
  });
}
