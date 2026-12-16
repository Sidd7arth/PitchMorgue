import { el } from './client.js';

const main = document.querySelector('#workspace');

try {
  const [, route, id] = location.pathname.split('/');
  if (route === 'decks' && id) {
    const { renderDeck } = await import('./deck.js');
    await renderDeck(main, id);
  } else {
    const { renderLibrary } = await import('./library.js');
    await renderLibrary(main);
  }
} catch (error) {
  const message = el('p', 'notice error', error.message);
  message.setAttribute('role', 'alert');
  main.replaceChildren(message);
} finally {
  main.removeAttribute('aria-busy');
}
