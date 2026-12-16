import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { createApp } from '../src/app.js';

async function server(dataDir) {
  const app = createApp({ dataDir, secureCookies: false });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');

  return {
    request: (path, options) => fetch('http://127.0.0.1:' + app.address().port + path, options),
    close: () => new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve())),
  };
}

function post(body, cookie) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    body: JSON.stringify(body),
  };
}

test('a shared deck preserves private ownership and records cumulative reading activity', { timeout: 15000 }, async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'pitchmorgue-'));
  let app = await server(dataDir);
  try {
    const index = await app.request('/');
    assert.equal(index.status, 200);
    assert.match(await index.text(), /PitchMorgue/);
    const worker = await app.request('/pdfjs/build/pdf.worker.mjs');
    assert.equal(worker.status, 200);
    await worker.arrayBuffer();

    const library = await app.request('/api/decks');
    assert.deepEqual(await library.json(), { decks: [] });
    const cookie = library.headers.get('set-cookie').split(';')[0];
    const owner = { headers: { Cookie: cookie } };
    const pdfUpload = (body) => ({
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/pdf' }, body,
    });

    const invalid = await app.request('/api/decks?title=Invalid', pdfUpload('not a PDF'));
    assert.equal(invalid.status, 422);
    const document = await PDFDocument.create();
    document.addPage();
    document.addPage();
    const bytes = await document.save();
    const uploaded = await app.request('/api/decks?title=Example%20pitch', pdfUpload(bytes));
    assert.equal(uploaded.status, 201);
    const deck = await uploaded.json();
    assert.equal(deck.pages, 2);

    const address = '/api/decks/' + deck.id;
    assert.equal((await app.request(address)).status, 401);
    const visitorLibrary = await app.request('/api/decks');
    const visitorCookie = visitorLibrary.headers.get('set-cookie').split(';')[0];
    assert.equal((await app.request(address, { headers: { Cookie: visitorCookie } })).status, 404);

    const created = await app.request(address + '/links', post({ label: 'Demo Day' }, cookie));
    assert.equal(created.status, 201);
    const { token } = await created.json();
    const share = '/api/read/' + token;
    assert.equal((await app.request('/r/' + token)).status, 200);
    assert.deepEqual(await (await app.request(share)).json(), { title: 'Example pitch', pages: 2 });
    const servedPdf = await app.request(share + '/pdf');
    assert.equal(servedPdf.headers.get('content-type'), 'application/pdf');
    assert.deepEqual(new Uint8Array(await servedPdf.arrayBuffer()), bytes);

    const visitor = randomUUID();
    const started = await app.request(share + '/sessions', post({ visitor }));
    assert.equal(started.status, 201);
    const { id } = await started.json();
    const reading = share + '/sessions/' + id;
    const invalidSlide = await app.request(reading, post({ furthest: 3, depth: 100, times: [] }));
    assert.equal(invalidSlide.status, 400);
    for (const measurements of [
      { furthest: 1, depth: 52, times: [100] },
      { furthest: 2, depth: 100, times: [200, 350] },
      { furthest: 1, depth: 52, times: [100] },
    ]) {
      assert.equal((await app.request(reading, post(measurements))).status, 204);
    }

    const reopened = await app.request(share + '/sessions', post({ visitor }));
    const { id: reopenedId } = await reopened.json();
    const secondReading = share + '/sessions/' + reopenedId;
    assert.equal((await app.request(secondReading, post({ furthest: 1, depth: 40, times: [400] }))).status, 204);

    await app.close();
    app = await server(dataDir);
    const report = await (await app.request(address + '/report', owner)).json();
    assert.deepEqual(report.summary, { opens: 2, readers: 1, reopens: 1, averageDepth: 70, completed: 1 });
    assert.deepEqual(report.slides, [
      { page: 1, reached: 2, endedHere: 1, averageMs: 300 },
      { page: 2, reached: 1, endedHere: 1, averageMs: 350 },
    ]);
    assert.equal(report.sessions[0].reopened, 1);
    assert.equal(report.sessions[1].activeMs, 550);

    const remove = { ...owner, method: 'DELETE' };
    assert.equal((await app.request(address + '/links/' + token, remove)).status, 204);
    assert.equal((await app.request(share + '/pdf')).status, 404);
    assert.equal((await app.request(reading, post({ furthest: 1, depth: 52, times: [100] }))).status, 404);
    assert.equal((await app.request(address, remove)).status, 204);
    assert.deepEqual(await (await app.request('/api/decks', owner)).json(), { decks: [] });
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
