import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../src/app.ts';
import { digest, secret } from '../src/owner.ts';
import { openStore } from '../src/store.ts';

async function setup(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'pitchmorgue-priority-'));
  const db = openStore(dataDir);
  const owner = secret();
  const deck = secret();
  db.prepare('INSERT INTO decks VALUES (?, ?, ?, ?, ?, ?)').run(deck, digest(owner), 'Demo', 10, Buffer.alloc(0), 1);
  const app = createApp({ dataDir, secureCookies: false });
  t.after(async () => {
    await new Promise((resolve) => app.close(resolve));
    db.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');

  // Use the original fetch for the test client and detect any server-side model calls.
  const request = globalThis.fetch;
  const outbound = t.mock.method(globalThis, 'fetch', () => assert.fail('Report attempted an outbound call'));
  async function report() {
    const url = `http://127.0.0.1:${app.address().port}/api/decks/${deck}/report`;
    const response = await request(url, { headers: { Cookie: 'pitchmorgue_owner=' + owner } });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(outbound.mock.callCount(), 0);
    return result;
  }

  function visit(id, {
    token = secret(), label = 'Same label', visitor = token, startedAt = 1,
    furthest = 10, depth = 100, activeMs = 1000, revokedAt = null,
  } = {}) {
    db.prepare(`
      INSERT INTO links (token, deck_id, label, created_at, revoked_at)
      VALUES (?, ?, ?, 1, ?) ON CONFLICT(token) DO NOTHING
    `).run(token, deck, label, revokedAt);
    db.prepare(`
      INSERT INTO readings (id, token, visitor, started_at, updated_at, furthest, depth)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, token, visitor, startedAt, startedAt + activeMs, furthest, depth);
    if (activeMs) db.prepare('INSERT INTO attention VALUES (?, 1, ?)').run(id, activeMs);
  }

  function insight(id, status) {
    db.prepare(`
      INSERT INTO agent_insights (id, reading_id, input_hash, trace_json, status, created_at)
      VALUES (?, ?, ?, '{}', ?, 1)
    `).run(secret(), id, secret(), status);
  }
  return { report, visit, insight };
}

test('owner report matches the fixture, keeps all visits and exposes no internal ranking fields', async (t) => {
  const { report, visit, insight } = await setup(t);
  const fixture = JSON.parse(await readFile(new URL('../docs/agent/fixtures/sessions.sample.json', import.meta.url)));
  const partner = secret();
  for (const session of fixture.sessions.toReversed()) {
    visit(session.id, { ...session, token: session.label === 'Partner' ? partner : secret() });
  }
  const result = await report();
  assert.deepEqual(result.sessions, fixture.sessions);
  assert.deepEqual(result.priorities, fixture.priorities);
  assert.ok(!JSON.stringify(result).includes(partner));

  insight(fixture.sessions[0].id, 'approved');
  const refreshed = await report();
  assert.deepEqual(refreshed.priorities, fixture.priorities.slice(1));
  assert.deepEqual(refreshed.sessions, fixture.sessions);
});

test('reason precedence, exact 90s boundary and three-item cap apply across identical labels', async (t) => {
  const { report, visit } = await setup(t);
  visit('complete', { activeMs: 89_999 });
  visit('short', { furthest: 4, activeMs: 500 });
  visit('boundary', { furthest: 4, activeMs: 90_000 });
  assert.deepEqual((await report()).priorities, [
    { readingId: 'boundary', reason: 'sustained' },
    { readingId: 'short', reason: 'early_stop' },
    { readingId: 'complete', reason: 'other' },
  ]);

  const token = secret();
  visit('older', { token, activeMs: 300_000 });
  visit('newest', { token, activeMs: 100_000, furthest: 2 });
  assert.deepEqual((await report()).priorities, [
    { readingId: 'newest', reason: 'return' },
    { readingId: 'boundary', reason: 'sustained' },
    { readingId: 'short', reason: 'early_stop' },
  ]);
});

test('within a reason, dwell wins then newest timestamp and rowid break ties', async (t) => {
  const { report, visit } = await setup(t);
  visit('longest', { activeMs: 5000 });
  visit('first', { startedAt: 5 });
  visit('second', { startedAt: 5 });
  visit('older', { startedAt: 3 });
  const result = await report();
  assert.deepEqual(result.sessions.map((s) => s.id), ['second', 'first', 'older', 'longest']);
  assert.deepEqual(result.priorities.map((p) => p.readingId), ['longest', 'second', 'first']);
});

test('filter only after taking the latest visit per link, including shared links with different visitors', async (t) => {
  const { report, visit, insight } = await setup(t);
  assert.deepEqual((await report()).priorities, []);
  const token = secret();
  visit('superseded', { token, activeMs: 200_000 });
  visit('empty', { token, visitor: secret(), activeMs: 0 });
  visit('no-page', { furthest: 0 });
  visit('revoked', { revokedAt: 0 });
  visit('reviewed');
  insight('reviewed', 'pending');
  insight('reviewed', 'rejected');
  assert.deepEqual((await report()).priorities, []);
  visit('pending');
  insight('pending', 'pending');
  assert.deepEqual((await report()).priorities, [{ readingId: 'pending', reason: 'other' }]);
});

test('priority candidates are limited to the latest 100 report sessions', async (t) => {
  const { report, visit } = await setup(t);
  visit('outside', { activeMs: 200_000 });
  for (let i = 0; i < 100; i++) visit('empty-' + i, { activeMs: 0 });
  const result = await report();
  assert.equal(result.sessions.length, 100);
  assert.deepEqual(result.priorities, []);
});
