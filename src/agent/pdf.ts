import type { Database } from '../database.ts';
import { isPostgres, atomic } from '../database.ts';
import { documentBytes } from '../documents.ts';
import { fileURLToPath } from 'node:url';
import { MAX_PAGES } from '../config.ts';
import { missing } from '../http.ts';
import { readRow } from '../store.ts';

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
  db: Database, owner: string, deckId: string, uploadBytes?: Uint8Array,
): Promise<string[]> {
  const deck = db.prepare('SELECT pages FROM decks WHERE id = ? AND owner = ?');
  const row = await deck.get(deckId, owner);
  if (!row) throw missing();
  const { pages } = readRow(row, { pages: 'number' });

  const stored = (await db.prepare('SELECT page, body FROM agent_slides WHERE deck_id = ? ORDER BY page')
    .all(deckId)).map((slide) => readRow(slide, { page: 'number', body: 'text' }));
  if (stored.length === pages && stored.every((slide, i) => slide.page === i + 1)) {
    return stored.map((slide) => slide.body);
  }

  let bytes = uploadBytes;
  if (!bytes && isPostgres(db)) {
    const meta = await db.prepare('SELECT object_key, pdf_bytes FROM decks WHERE id = ? AND owner = ?')
      .get(deckId, owner);
    if (!meta) throw missing();
    const { object_key, pdf_bytes } = readRow(meta, { object_key: 'text', pdf_bytes: 'number' });
    bytes = await documentBytes(db.documents, object_key, pdf_bytes);
  } else if (!bytes) {
    const pdf = (await db.prepare('SELECT pdf FROM decks WHERE id = ? AND owner = ?').get(deckId, owner))?.pdf;
    if (pdf instanceof Uint8Array) bytes = pdf;
  }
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

  await atomic(db, async tx => {
    const lock = isPostgres(tx) ? ' FOR UPDATE' : '';
    if (!await tx.prepare('SELECT id FROM decks WHERE id = ? AND owner = ?' + lock).get(deckId, owner)) throw missing();
    await tx.prepare('DELETE FROM agent_slides WHERE deck_id = ?').run(deckId);
    const rows = bodies.map((body, i) => [deckId, i + 1, body.replaceAll('\0', '')]);
    await tx.prepare('INSERT INTO agent_slides (deck_id, page, body) VALUES ' +
      rows.map(() => '(?, ?, ?)').join(',')).run(...rows.flat());
  });
  return bodies;
}
