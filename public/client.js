/** @typedef {import('../src/contracts.ts').Deck} Deck */
/** @typedef {import('../src/contracts.ts').DeckList} DeckList */
/** @typedef {import('../src/contracts.ts').LinkList} LinkList */
/** @typedef {import('../src/contracts.ts').DeckReport} DeckReport */
/** @typedef {import('../src/contracts.ts').SharedDeck} SharedDeck */
/** @typedef {import('../src/contracts.ts').ReadingStart} ReadingStart */
/** @typedef {import('../src/contracts.ts').ReadingSession} ReadingSession */
/** @typedef {import('../src/contracts.ts').ReadingMeasurements} ReadingMeasurements */

/**
 * @template T
 * @param {string} path
 * @param {RequestInit} [options]
 * @returns {Promise<T>}
 */
async function request(path, options) {
  const response = await fetch('/api' + path, options);
  if (response.ok) {
    const body = response.status === 204 ? undefined : await response.json();
    return /** @type {T} */ (body);
  }
  const body = /** @type {unknown} */ (await response.json().catch(() => undefined));
  const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
    ? body.error : 'The request failed. Try again.';
  throw new Error(message);
}

/** @param {object} value @returns {RequestInit} */
function postJson(value) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  };
}

/** @returns {Promise<DeckList>} */
export const listDecks = () => request('/decks');

/** @param {string} title @param {File} file @returns {Promise<Deck>} */
export async function uploadDeck(title, file) {
  if (document.querySelector('meta[name="private-upload"]')) {
    /** @type {{id: string, key: string, token: string}} */
    const ticket = await request('/decks/uploads', postJson({ size: file.size, type: 'application/pdf' }));
    const { sendPdf } = await import('./direct-upload.js');
    try {
      await sendPdf(file, ticket);
    } catch {
      throw new Error('Private upload failed. Choose the PDF and retry.');
    }
    return request('/decks?' + new URLSearchParams({ title }), postJson({ uploadId: ticket.id }));
  }
  const params = new URLSearchParams({ title });
  return request('/decks?' + params, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: file,
  });
}

/** @param {string} id @returns {Promise<Deck>} */
export const getDeck = (id) => request('/decks/' + id);

/** @param {string} id @returns {Promise<void>} */
export const deleteDeck = (id) => request('/decks/' + id, { method: 'DELETE' });

/** @param {string} id @returns {Promise<LinkList>} */
export const listLinks = (id) => request('/decks/' + id + '/links');

/**
 * @param {string} id
 * @param {string} label
 * @param {Partial<import('../src/agent/contracts.ts').Recipient>} [recipient]
 * @returns {Promise<import('../src/contracts.ts').ShareLink>}
 */
export function createLink(id, label, { recipientName, recipientFirm } = {}) {
  return request('/decks/' + id + '/links', postJson({
    label, recipientName: recipientName?.trim() || undefined, recipientFirm: recipientFirm?.trim() || undefined,
  }));
}

/** @param {string} id @param {string} token @returns {Promise<void>} */
export const revokeLink = (id, token) => request('/decks/' + id + '/links/' + token, { method: 'DELETE' });

/** @param {string} id @returns {Promise<DeckReport>} */
export const getReport = (id) => request('/decks/' + id + '/report');

/** @param {string} token */
const readEndpoint = (token) => '/read/' + token;

/** @param {string} token @returns {Promise<SharedDeck>} */
export const getSharedDeck = (token) => request(readEndpoint(token));

/** @param {string} token */
export const sharedPdfUrl = (token) => '/api' + readEndpoint(token) + '/pdf';

/** @param {string} token @param {ReadingStart} data @returns {Promise<ReadingSession>} */
export const startSession = (token, data) => request(readEndpoint(token) + '/sessions', postJson(data));

/** @param {string} token @param {string} id @param {ReadingMeasurements} data */
export async function sendMeasurements(token, id, data) {
  const url = '/api' + readEndpoint(token) + '/sessions/' + id;
  const body = JSON.stringify(data);
  if (document.hidden && navigator.sendBeacon?.(url, new Blob([body], { type: 'application/json' }))) return;
  await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  });
}

/** @param {unknown} error */
export function errorMessage(error) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

/** @param {HTMLElement} node @param {unknown} error */
export function showError(node, error) {
  node.textContent = errorMessage(error);
  node.hidden = false;
}

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} [className]
 * @param {string} [content]
 */
export function el(tag, className, content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.textContent = content;
  return element;
}

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {ParentNode} root
 * @param {string} selector
 * @param {K} tag
 * @returns {HTMLElementTagNameMap[K]}
 */
export function find(root, selector, tag) {
  const node = root.querySelector(selector);
  if (!(node instanceof HTMLElement) || node.localName !== tag) {
    throw new Error('Expected ' + tag + ' at ' + selector);
  }
  return /** @type {HTMLElementTagNameMap[K]} */ (node);
}

export const displayDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
export const displayTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
/** @param {number} milliseconds */
export function seconds(milliseconds) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(milliseconds / 1000) + ' s';
}
