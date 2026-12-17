import { displayDate, el, find, listDecks, showError, uploadDeck } from './client.js';

/** @param {import('../src/contracts.ts').DeckList['decks'][number]} deck */
export function createDeckRow(deck) {
  const row = el('a', 'deck-row');
  row.href = '/decks/' + encodeURIComponent(deck.id);
  const line = el('span', 'deck-row-content');
  line.append(el('strong', '', deck.title));
  const slides = deck.pages + (deck.pages === 1 ? ' slide' : ' slides');
  const opens = deck.opens + (deck.opens === 1 ? ' open' : ' opens');
  line.append(el('small', 'muted', [slides, opens, displayDate.format(deck.createdAt)].join(' · ')));
  const arrow = el('span', 'deck-row-arrow', '→');
  arrow.setAttribute('aria-hidden', 'true');
  row.append(line, arrow);
  return row;
}

/** @param {File} file */
export function fileError(file) {
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return 'Choose a PDF file.';
  if (!file.size) return 'This file is empty. Choose a readable PDF.';
  if (file.size > 30 * 1024 * 1024) return 'Choose a PDF of 30 MB or less.';
  return '';
}

/** @param {HTMLElement} root */
export async function renderLibrary(root) {
  const { decks } = await listDecks();
  const view = find(document, '#library-view', 'template');
  root.replaceChildren(view.content.cloneNode(true));
  find(root, '.count', 'span').textContent = String(decks.length);
  const list = find(root, '#deck-list', 'div');
  if (decks.length) {
    const grid = find(root, '.library-grid', 'div');
    grid.prepend(find(grid, '.library-panel', 'section'));
    find(root, '#library-help', 'p').hidden = false;
    for (const deck of decks) list.append(createDeckRow(deck));
  } else {
    find(root, '.library-empty', 'div').hidden = false;
  }

  const form = find(root, '#upload-form', 'form');
  const picker = find(form, '#deck-file', 'input');
  const title = find(form, '#deck-title', 'input');
  const label = find(form, '#file-label', 'strong');
  const hint = find(form, '#file-hint', 'span');
  const zone = find(form, '.drop-zone', 'label');
  const submit = find(form, 'button', 'button');
  const caption = find(submit, 'span', 'span');
  const error = find(form, '[role="alert"]', 'p');
  const status = find(form, '[role="status"]', 'p');
  const limits = hint.textContent;
  let suggestedTitle = '';

  function updateFile() {
    const file = picker.files?.[0];
    const problem = file && fileError(file);
    label.textContent = file?.name || '';
    label.hidden = !file;
    find(zone, '.file-prompt', 'span').hidden = !!file;
    hint.textContent = file ? 'Choose a different PDF' : limits;
    picker.setAttribute('aria-invalid', String(!!problem));
    if (!title.value.trim() || title.value === suggestedTitle) {
      suggestedTitle = file && !problem ? file.name.replace(/\.pdf$/i, '').slice(0, 120) : '';
      title.value = suggestedTitle;
    }
    if (problem) showError(error, new Error(problem));
    else error.hidden = true;
  }

  picker.addEventListener('change', updateFile);
  picker.addEventListener('invalid', () => {
    picker.setAttribute('aria-invalid', 'true');
    showError(error, new Error('Choose a PDF before uploading.'));
  });
  zone.addEventListener('dragover', (event) => {
    event.preventDefault();
    if (!picker.disabled) zone.classList.add('dragging');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('dragging'));
  zone.addEventListener('drop', (event) => {
    event.preventDefault();
    zone.classList.remove('dragging');
    if (picker.disabled || !event.dataTransfer?.files.length) return;
    if (event.dataTransfer.files.length !== 1) {
      picker.value = '';
      updateFile();
      return showError(error, new Error('Drop one PDF at a time.'));
    }
    picker.files = event.dataTransfer.files;
    updateFile();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const file = picker.files?.[0];
    if (!file) return;
    if (fileError(file)) return updateFile();
    if (!title.value.trim()) {
      title.focus();
      return showError(error, new Error('Enter a deck title.'));
    }
    error.hidden = true;
    submit.disabled = picker.disabled = title.disabled = true;
    caption.textContent = status.textContent = 'Uploading PDF…';
    try {
      const deck = await uploadDeck(title.value.trim(), file);
      location.assign('/decks/' + deck.id);
    } catch (failure) {
      showError(error, failure);
    } finally {
      submit.disabled = picker.disabled = title.disabled = false;
      caption.textContent = 'Upload PDF';
      status.textContent = '';
    }
  });
}
