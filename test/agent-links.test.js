import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { createApp } from '../src/app.ts';

async function setup(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'pitchmorgue-links-'));
  const app = createApp({ dataDir, secureCookies: false });
  t.after(async () => {
    await new Promise((resolve) => app.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const base = 'http://127.0.0.1:' + app.address().port + '/api';
  async function workspace() {
    const response = await fetch(base + '/decks');
    assert.equal(response.status, 200);
    await response.json();
    return { Cookie: response.headers.get('set-cookie').split(';')[0] };
  }
  const owner = await workspace();
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const upload = await fetch(base + '/decks?title=Pitch', {
    method: 'POST', headers: { ...owner, 'Content-Type': 'application/pdf' }, body: await pdf.save(),
  });
  assert.equal(upload.status, 201);
  const deck = base + '/decks/' + (await upload.json()).id;
  return { owner, workspace, base, links: deck + '/links', report: deck + '/report' };
}

function post(url, body, headers = {}) {
  return fetch(url, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

test('owner link list preserves label-only links and normalized recipient fields', async (t) => {
  const { owner, links } = await setup(t);
  const limit = 'x'.repeat(100);
  const created = [];
  for (const [input, recipientName, recipientFirm] of [
    [{}, null, null],
    [{ recipientName: null, recipientFirm: '   ' }, null, null],
    [{ recipientName: '  Mira  ' }, 'Mira', null],
    [{ recipientFirm: '  Spruce Ventures ' }, null, 'Spruce Ventures'],
    [{ recipientName: '  ' + limit, recipientFirm: limit + ' ' }, limit, limit],
  ]) {
    const response = await post(links, { label: ' Angel ', ...input }, owner);
    assert.equal(response.status, 201);
    const link = await response.json();
    assert.deepEqual(link, {
      token: link.token, label: 'Angel', createdAt: link.createdAt, opens: 0, revokedAt: null,
      recipientName, recipientFirm,
    });
    created.push(link);
  }
  const listed = await fetch(links, { headers: owner });
  assert.equal(listed.status, 200);
  const { links: rows } = await listed.json();
  assert.equal(rows.length, created.length);
  for (const link of created) assert.deepEqual(rows.find((row) => row.token === link.token), link);
});

test('invalid recipient types and lengths fail without creating a link', async (t) => {
  const { owner, links } = await setup(t);
  for (const field of ['recipientName', 'recipientFirm']) {
    for (const value of [0, false, [], {}, 'x'.repeat(101)]) {
      const response = await post(links, { label: 'Angel', [field]: value }, owner);
      assert.equal(response.status, 400);
      assert.equal(typeof (await response.json()).error, 'string');
    }
  }
  assert.equal((await post(links, { label: ' ', recipientName: 'Mira' }, owner)).status, 400);
  assert.deepEqual(await (await fetch(links, { headers: owner })).json(), { links: [] });
});

test('only the owner can list recipients and match report rows to individual readings', async (t) => {
  const { owner, workspace, base, links, report } = await setup(t);
  const body = { label: 'Angel', recipientName: 'Mira', recipientFirm: 'Spruce' };
  const created = await post(links, body, owner);
  assert.equal(created.status, 201);
  const link = await created.json();
  const read = base + '/read/' + link.token;
  assert.deepEqual(await (await fetch(read)).json(), { title: 'Pitch', pages: 1 });

  const visitor = randomUUID();
  const ids = [];
  for (let i = 0; i < 2; i++) {
    const start = await post(read + '/sessions', { visitor });
    assert.equal(start.status, 201);
    const { id } = await start.json();
    assert.equal(typeof id, 'string');
    ids.push(id);
  }
  assert.notEqual(ids[0], ids[1]);
  const other = await workspace();
  for (const [headers, status] of [[{}, 401], [other, 404]]) {
    assert.equal((await fetch(links, { headers })).status, status);
    assert.equal((await post(links, body, headers)).status, status);
    assert.equal((await fetch(report, { headers })).status, status);
  }
  const { sessions } = await (await fetch(report, { headers: owner })).json();
  assert.deepEqual(sessions.map(({ id, reopened }) => [id, reopened]), [[ids[1], 1], [ids[0], 0]]);
  for (const session of sessions) {
    assert.deepEqual(Object.keys(session).sort(), ['activeMs', 'depth', 'furthest', 'id', 'label', 'reopened', 'startedAt']);
  }
  assert.deepEqual(await (await fetch(links, { headers: owner })).json(), { links: [{ ...link, opens: 2 }] });
});
