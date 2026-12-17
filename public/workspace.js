import { el, errorMessage, find } from './client.js';

const main = find(document, '#workspace', 'main');

try {
  const [, route, id] = location.pathname.split('/');
  if (route === 'decks' && id) {
    const { renderDeck } = await import('./deck.js');
    await renderDeck(main, id);
  } else {
    find(document, '#library-link', 'a').setAttribute('aria-current', 'page');
    const { renderLibrary } = await import('./library.js');
    await renderLibrary(main);
  }
} catch (error) {
  const message = el('p', 'notice error', errorMessage(error));
  message.setAttribute('role', 'alert');
  main.replaceChildren(message);
} finally {
  main.removeAttribute('aria-busy');
}
