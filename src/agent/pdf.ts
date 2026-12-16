import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { MAX_PAGES } from '../config.ts';
import { missing } from '../http.ts';
import { readRow, transaction } from '../store.ts';

export async function extractSlides(bytes: Uint8Array): Promise<string[]> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // PDF.js requires a trailing forward slash even for Windows filesystem paths.
  const assets = fileURLToPath(new URL('./', import.meta.resolve('pdfjs-dist/package.json'))).replaceAll('\\', '/');
  const task = getDocument({
    // PDF.js can take ownership of the buffer. Never transfer the upload or SQLite BLOB.
    data: new Uint8Array(bytes),
    cMapUrl: assets + 'cmaps/',
    standardFontDataUrl: assets + 'standard_fonts/',
    verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new Error('Unexpected PDF page count');
    const bodies: string[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      const text = items.map((item) => 'str' in item ? item.str : '').join(' ');
      bodies.push(text.replace(/\s+/g, ' ').trim());
      page.cleanup();
    }
    return bodies;
  } finally {
    await task.destroy();
  }
}

export async function loadSlideTexts(
  db: DatabaseSync, owner: string, deckId: string, uploadBytes?: Uint8Array,
): Promise<string[]> {
  const deck = db.prepare('SELECT pages FROM decks WHERE id = ? AND owner = ?');
  const row = deck.get(deckId, owner);
  if (!row) throw missing();
  const { pages } = readRow(row, { pages: 'number' });

  const stored = db.prepare('SELECT page, body FROM agent_slides WHERE deck_id = ? ORDER BY page')
    .all(deckId).map((slide) => readRow(slide, { page: 'number', body: 'text' }));
  if (stored.length === pages && stored.every((slide, i) => slide.page === i + 1)) {
    return stored.map((slide) => slide.body);
  }

  const bytes = uploadBytes ?? db.prepare('SELECT pdf FROM decks WHERE id = ? AND owner = ?')
    .get(deckId, owner)?.pdf;
  if (!(bytes instanceof Uint8Array)) throw missing();

  let bodies: string[];
  try {
    bodies = await extractSlides(bytes);
    if (bodies.length !== pages) throw new Error('Unexpected PDF page count');
  } catch {
    // Leave a failed upload extraction uncached for one retry on first analysis.
    bodies = Array<string>(pages).fill('');
    if (uploadBytes) return bodies;
  }

  transaction(db, () => {
    if (!deck.get(deckId, owner)) throw missing();
    db.prepare('DELETE FROM agent_slides WHERE deck_id = ?').run(deckId);
    const insert = db.prepare('INSERT INTO agent_slides (deck_id, page, body) VALUES (?, ?, ?)');
    bodies.forEach((body, index) => insert.run(deckId, index + 1, body));
  });
  return bodies;
}
