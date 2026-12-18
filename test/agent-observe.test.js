import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { extractSlides, loadSlideTexts } from '../src/agent/pdf.ts';
import { readTelemetry } from '../src/agent/telemetry.ts';
import { createApp } from '../src/app.ts';
import { digest, secret } from '../src/owner.ts';
import { openStore } from '../src/store.ts';

async function setup(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'pitchmorgue-observe-'));
  const db = openStore(dataDir);
  t.after(async () => {
    db.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  return { dataDir, db };
}

async function makePdf(...texts) {
  const pdf = await PDFDocument.create();
  for (const text of texts) {
    const page = pdf.addPage();
    if (text) page.drawText(text, { x: 40, y: 700 });
  }
  return pdf.save();
}

function storedBodies(db, deckId) {
  return db.prepare('SELECT page, body FROM agent_slides WHERE deck_id = ? ORDER BY page')
    .all(deckId).map(({ page, body }) => [page, body]);
}

async function uploader(t, dataDir) {
  const app = createApp({ dataDir, secureCookies: false });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const cookie = secret();
  const request = globalThis.fetch;
  const outbound = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected outbound request'));
  return {
    owner: digest(cookie),
    async upload(bytes) {
      const result = await request(`http://127.0.0.1:${app.address().port}/api/decks?title=Demo`, {
        method: 'POST',
        headers: { Cookie: 'pitchmorgue_owner=' + cookie, 'Content-Type': 'application/pdf' },
        body: bytes,
      });
      assert.equal(result.status, 201);
      assert.equal(outbound.mock.callCount(), 0);
      return result.json();
    },
    close: () => new Promise((resolve) => app.close(resolve)),
  };
}

test('upload extracts normalized text in page order, preserves blank pages and leaves bytes intact', async (t) => {
  const { db, dataDir } = await setup(t);
  const server = await uploader(t, dataDir);
  try {
    const bytes = await makePdf('  Market   size\n12,000 grocers  ', '', 'The ask');
    const copy = bytes.slice();
    const expected = ['Market size 12,000 grocers', '', 'The ask'];
    assert.deepEqual(await extractSlides(bytes), expected);
    assert.deepEqual(bytes, copy);
    const deck = await server.upload(bytes);
    assert.equal(deck.pages, 3);
    assert.deepEqual(storedBodies(db, deck.id), expected.map((body, i) => [i + 1, body]));
    assert.deepEqual(db.prepare('SELECT pdf FROM decks WHERE id = ?').get(deck.id).pdf, copy);
    await assert.rejects(loadSlideTexts(db, 'another-owner', deck.id), { status: 404 });

    const blank = await server.upload(await makePdf('', ''));
    assert.deepEqual(storedBodies(db, blank.id), [[1, ''], [2, '']]);
  } finally {
    await server.close();
  }
});

test('a failed slide write rolls back all pages without breaking upload, then analysis rebuilds the cache', async (t) => {
  const { db, dataDir } = await setup(t);
  const server = await uploader(t, dataDir);
  try {
    db.exec(`
      CREATE TRIGGER fail_second_page BEFORE INSERT ON agent_slides WHEN NEW.page = 2
      BEGIN SELECT RAISE(ABORT, 'simulated failure'); END;
    `);
    const deck = await server.upload(await makePdf('One', 'Two'));
    assert.deepEqual(storedBodies(db, deck.id), []);
    db.exec('DROP TRIGGER fail_second_page');
    assert.deepEqual(await loadSlideTexts(db, server.owner, deck.id), ['One', 'Two']);
    assert.deepEqual(storedBodies(db, deck.id), [[1, 'One'], [2, 'Two']]);
  } finally {
    await server.close();
  }
});

test('older decks backfill missing pages once and unreadable PDFs fall back to empty text', async (t) => {
  const { db } = await setup(t);
  const add = db.prepare("INSERT INTO decks VALUES (?, 'owner', 'Demo', 2, ?, 1)");
  add.run('old', await makePdf('Market', 'Ask'));
  add.run('unreadable', new Uint8Array());
  db.exec("INSERT INTO agent_slides VALUES ('old', 2, 'Ask')");
  await assert.rejects(loadSlideTexts(db, 'wrong', 'old'), { status: 404 });
  assert.deepEqual(await loadSlideTexts(db, 'owner', 'old'), ['Market', 'Ask']);
  assert.deepEqual(await loadSlideTexts(db, 'owner', 'unreadable'), ['', '']);
  assert.deepEqual(storedBodies(db, 'unreadable'), [[1, ''], [2, '']]);
  const changes = db.prepare('SELECT total_changes() AS count');
  const before = changes.get().count;
  assert.deepEqual(await loadSlideTexts(db, 'owner', 'old'), ['Market', 'Ask']);
  assert.deepEqual(await loadSlideTexts(db, 'owner', 'unreadable'), ['', '']);
  assert.equal(changes.get().count, before);
});

test('telemetry scopes readings, zero-fills sparse dwell and distinguishes skipped asks from drop-off', async (t) => {
  const { db } = await setup(t);
  db.exec(`
    INSERT INTO decks VALUES ('deck', 'owner', 'Demo', 5, X'00', 1), ('other', 'owner', 'Other', 5, X'00', 1);
    INSERT INTO links (token, deck_id, label, created_at) VALUES
      ('link', 'deck', 'Angel', 1), ('second', 'deck', 'Angel', 1);
    INSERT INTO readings VALUES
      ('first', 'link', 'visitor', 10, 1010, 4, 82),
      ('return', 'link', 'visitor', 10, 2010, 5, 100),
      ('empty', 'second', 'visitor', 20, 20, 0, 0),
      ('different', 'link', 'other-visitor', 30, 30, 0, 0);
    INSERT INTO attention VALUES
      ('first', 1, 100), ('first', 2, -1), ('first', 4, 900),
      ('return', 3, 1500), ('return', 5, 500);
  `);
  const observe = (id, ask) => readTelemetry(db, 'owner', 'deck', id, ask);
  assert.deepEqual(await observe('first', 3), {
    pages: 5, times: [100, 0, 0, 900, 0], activeMs: 1000, furthest: 4,
    depth: 82, reopened: 0, askPage: 3, reachedAsk: 0, dropOffPage: 4,
  });
  assert.deepEqual(await observe('return', 3), {
    pages: 5, times: [0, 0, 1500, 0, 500], activeMs: 2000, furthest: 5,
    depth: 100, reopened: 1, askPage: 3, reachedAsk: 1, dropOffPage: null,
  });
  assert.deepEqual(await observe('empty', null), {
    pages: 5, times: [0, 0, 0, 0, 0], activeMs: 0, furthest: 0,
    depth: 0, reopened: 0, askPage: null, reachedAsk: null, dropOffPage: null,
  });
  assert.equal((await observe('different', null)).reopened, 0);
  assert.equal((await observe('return', 5)).reachedAsk, 1);
  for (const ask of [0, 1.5, 6]) await assert.rejects(() => observe('first', ask), { status: 400 });
  await assert.rejects(() => readTelemetry(db, 'wrong', 'deck', 'first', null), { status: 404 });
  await assert.rejects(() => readTelemetry(db, 'owner', 'other', 'first', null), { status: 404 });
  await assert.rejects(() => observe('missing', null), { status: 404 });
});
