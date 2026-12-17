import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../src/app.ts';
import { analyze as analyzeReading } from '../src/agent/insights.ts';
import { digest, secret } from '../src/owner.ts';
import { openStore } from '../src/store.ts';

const { trace } = JSON.parse(await readFile(new URL('../docs/agent/fixtures/insight.sample.json', import.meta.url)));
const plan = { pages: trace.plan.pages, hypothesis: trace.plan.hypothesis };
const act = structuredClone({ diagnosis: trace.diagnosis, proposedAction: trace.proposedAction });
for (const item of act.diagnosis.evidence) delete item.verified;
delete act.proposedAction.creepy_flag;

async function setup(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'pitchmorgue-routes-'));
  const db = openStore(dataDir);
  const cookie = secret();
  const deck = secret();
  const token = secret();
  const reading = secret();
  db.prepare('INSERT INTO decks VALUES (?, ?, ?, 10, ?, 1)').run(deck, digest(cookie), 'Demo', Buffer.alloc(0));
  db.prepare(`
    INSERT INTO links (token, deck_id, label, recipient_name, created_at) VALUES (?, ?, 'Angel', 'Mira', 1)
  `).run(token, deck);
  db.prepare('INSERT INTO readings VALUES (?, ?, ?, 1, 62001, 4, 42)').run(reading, token, secret());
  trace.telemetry.times.forEach((ms, i) => {
    if (ms) db.prepare('INSERT INTO attention VALUES (?, ?, ?)').run(reading, i + 1, ms);
    const text = trace.slides.find((slide) => slide.page === i + 1)?.excerpt ?? '';
    db.prepare('INSERT INTO agent_slides VALUES (?, ?, ?)').run(deck, i + 1, text);
  });

  const settings = {
    LLM_PROVIDER: 'ollama', LLM_MODEL: trace.model, LLM_FALLBACK: '',
    OLLAMA_BASE_URL: 'http://127.0.0.1:11434', AGENT_DEMO: '',
  };
  const saved = Object.fromEntries(Object.keys(settings).map((name) => [name, process.env[name]]));
  Object.assign(process.env, settings);
  const request = globalThis.fetch;
  const model = { calls: [], reply: async (input) => input.telemetry ? act : plan };
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    const { messages } = JSON.parse(init.body);
    const input = JSON.parse(messages[1].content);
    model.calls.push(input);
    const reply = await model.reply(input);
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
  });

  let app;
  async function restart() {
    if (app) await new Promise((resolve) => app.close(resolve));
    app = createApp({ dataDir, secureCookies: false });
    app.listen(0, '127.0.0.1');
    await once(app, 'listening');
  }
  t.after(async () => {
    for (const name of Object.keys(settings)) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    await new Promise((resolve) => app.close(resolve));
    db.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  await restart();

  const path = `/agent/decks/${deck}/sessions/${reading}`;
  async function call(suffix = '', body, status = 200, owner = cookie, base = path) {
    const response = await request('http://127.0.0.1:' + app.address().port + '/api' + base + suffix, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner ? 'pitchmorgue_owner=' + owner : '' },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    const allowed = Array.isArray(status) ? status : [status];
    assert.ok(allowed.includes(response.status), `HTTP ${response.status}: ${JSON.stringify(result)}`);
    if (response.status !== 200) assert.deepEqual(Object.keys(result), ['error']);
    return result;
  }
  const analyze = (askPage = 10, status) => call('/analyze', { askPage }, status);
  async function deleteDeck(owner = cookie) {
    const response = await request('http://127.0.0.1:' + app.address().port + '/api/decks/' + deck, {
      method: 'DELETE', headers: { Cookie: 'pitchmorgue_owner=' + owner },
    });
    await response.arrayBuffer();
    return response.status;
  }
  return { db, model, call, analyze, deleteDeck, restart, path, deck, token, reading, cookie };
}

test('only an exact local development POST can claim the seeded demo once', async (t) => {
  const { call, db, model, deck, cookie } = await setup(t);
  const previous = process.env.NODE_ENV;
  t.after(() => {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  });
  db.prepare('UPDATE decks SET owner = ? WHERE id = ?').run('agent-demo-unclaimed-v1', deck);
  const claim = (status, body = {}, suffix = '') =>
    call('/agent/demo/claim' + suffix, body, status, cookie, '');
  process.env.NODE_ENV = 'development';
  await claim(404);
  process.env.AGENT_DEMO = '1';
  process.env.NODE_ENV = 'production';
  await claim(404);
  process.env.NODE_ENV = 'development';
  await call('/agent/demo/claim', undefined, 404, cookie, '');
  await claim(404, {}, '/extra');
  await claim(400, { deckId: deck });
  await claim(400, {}, '?id=1');
  assert.deepEqual(await claim(200), { deckId: deck });
  assert.equal(db.prepare('SELECT owner FROM decks WHERE id = ?').get(deck).owner, digest(cookie));
  await claim(404);
  assert.equal(model.calls.length, 0);
});

test('owner routes require the matching deck and reading, reject invalid inputs and never infer on GET', async (t) => {
  const { call, db, model, analyze, path, deck, token, cookie } = await setup(t);
  assert.deepEqual(await call(), { insight: null });
  const otherDeck = secret();
  db.prepare('INSERT INTO decks VALUES (?, ?, ?, 10, ?, 1)').run(otherDeck, digest(cookie), 'Other', Buffer.alloc(0));
  for (const [suffix, body] of [
    ['', undefined], ['/analyze', { askPage: 10 }], ['/decision', { insightId: secret(), decision: 'rejected' }],
  ]) {
    await call(suffix, body, 401, null);
    await call(suffix, body, 404, secret());
    await call(suffix, body, 404, cookie, path.replace(deck, otherDeck));
  }
  await call('/analyze', undefined, 404);
  await call('/analyze/extra', { askPage: null }, 404);
  await call('/agent/demo/claim', {}, 404, cookie, '');
  assert.deepEqual(await call('/read/' + token, undefined, 200, null, ''), { title: 'Demo', pages: 10 });
  for (const body of [{}, { askPage: '4' }, { askPage: 2, telemetry: {} }]) {
    await call('/analyze', body, 400);
  }
  for (const ask of [0, 11, 2.5]) await analyze(ask, 400);
  db.exec('UPDATE readings SET furthest = 0');
  await analyze(null, 422);
  assert.equal(model.calls.length, 0);
});

test('concurrent identical analyses share one PLAN and ACT, persist across restart and hide internal data', async (t) => {
  const { db, model, call, analyze, restart, reading, deck } = await setup(t);
  const results = await Promise.all([analyze(), analyze(), analyze()]);
  assert.equal(results.filter((result) => !result.cached).length, 1);
  const { insight } = results[0];
  for (const result of results) assert.deepEqual(result.insight, insight);
  assert.deepEqual(insight, {
    id: insight.id, readingId: reading, createdAt: insight.createdAt, trace, status: 'pending',
    selectedVersion: null, revision: null, finalEmail: null, decidedAt: null,
  });
  assert.deepEqual(model.calls[0], trace.telemetry);
  assert.deepEqual(model.calls[1].recipient, { recipientName: 'Mira', recipientFirm: null });
  const hashes = db.prepare('SELECT body FROM agent_slides ORDER BY page').all().map(({ body }) => digest(body));
  const expectedHash = digest(JSON.stringify([
    'v3', deck, reading, trace.telemetry, 'Mira', null, hashes, ['ollama'], trace.model,
  ]));
  assert.deepEqual(db.prepare('SELECT input_hash FROM agent_insights').all().map((row) => row.input_hash), [expectedHash]);
  await restart();
  assert.deepEqual(await call(), { insight });
  assert.deepEqual(await analyze(), { insight, cached: true });
  assert.equal(model.calls.length, 2);
});

test('cache keys include the ask, dwell, recipient, full deck text and model, and GET prefers newest', async (t) => {
  const { db, model, call, analyze } = await setup(t);
  const first = await analyze();
  const changed = await analyze(null);
  assert.equal(changed.cached, false);
  assert.equal(changed.insight.trace.telemetry.reachedAsk, null);
  assert.deepEqual(await analyze(), { insight: first.insight, cached: true });
  assert.deepEqual(await call(), { insight: changed.insight });
  for (const sql of [
    'UPDATE attention SET milliseconds = milliseconds + 1 WHERE page = 1',
    "UPDATE links SET recipient_firm = 'Spruce'",
    "UPDATE agent_slides SET body = 'Changed unselected slide' WHERE page = 1",
  ]) {
    db.exec(sql);
    assert.equal((await analyze()).cached, false);
  }
  process.env.LLM_MODEL = 'updated-model';
  assert.equal((await analyze()).cached, false);
  assert.equal(model.calls.length, 12);
});

test('failed ACT never persists or blocks a clean retry', async (t) => {
  const { model, call, analyze } = await setup(t);
  const valid = model.reply;
  model.reply = async (input) => input.telemetry ? { invalid: 'private content' } : plan;
  const failure = await analyze(10, 502);
  assert.doesNotMatch(failure.error, /private content/);
  assert.deepEqual(await call(), { insight: null });
  model.reply = valid;
  assert.equal((await analyze()).cached, false);
  assert.equal(model.calls.length, 4);
});

test('overlapping misses share even a failed model call and clear the in-flight entry', async (t) => {
  const { db, model, deck, reading, cookie, analyze } = await setup(t);
  const scope = { owner: digest(cookie), deckId: deck, readingId: reading };
  const valid = model.reply;
  const release = Promise.withResolvers();
  model.reply = async (input) => input.telemetry ? release.promise : plan;
  const pending = [analyzeReading(db, scope, 10), analyzeReading(db, scope, 10)];
  // Let both lookups finish before ACT can resolve or any result can be cached.
  await new Promise((resolve) => setImmediate(resolve));
  release.resolve({ invalid: true });
  await Promise.all(pending.map((work) => assert.rejects(work, { status: 502 })));
  assert.equal(model.calls.length, 2);
  model.reply = valid;
  assert.equal((await analyze()).cached, false);
  assert.equal(model.calls.length, 4);
});

test('approval validates version, rescans edits and locks the whole reading across restart', async (t) => {
  const { db, model, call, analyze, restart, token, deck } = await setup(t);
  const { insight } = await analyze();
  const approve = { insightId: insight.id, decision: 'approved', version: 'original', email: '  Hi Mira!  ' };
  await call('/decision', { ...approve, version: undefined }, 409);
  await call('/decision', { ...approve, version: 'unknown' }, 400);
  await call('/decision', { ...approve, version: 'revised' }, 409);
  for (const email of ['', 'I saw you viewed the deck.', 'word '.repeat(121)]) {
    await call('/decision', { ...approve, email }, 422);
  }
  const otherReading = secret();
  db.prepare('INSERT INTO readings VALUES (?, ?, ?, 2, 3, 1, 10)').run(otherReading, token, secret());
  await call('/decision', approve, 404, undefined, `/agent/decks/${deck}/sessions/${otherReading}`);
  assert.deepEqual(await call(), { insight });
  const { insight: approved } = await call('/decision', approve);
  assert.deepEqual(approved, {
    ...insight, status: 'approved', finalEmail: 'Hi Mira!', selectedVersion: 'original', decidedAt: approved.decidedAt,
  });
  assert.ok(approved.decidedAt >= insight.createdAt);
  await restart();
  delete process.env.LLM_MODEL;
  db.exec('UPDATE readings SET depth = 99');
  assert.deepEqual(await analyze(null), { insight: approved, cached: true });
  assert.deepEqual(await call(), { insight: approved });
  await call('/decision', { insightId: insight.id, decision: 'rejected' }, 409);
  assert.equal(model.calls.length, 2);
});

test('a saved revision survives a cache hit and can be explicitly selected for approval', async (t) => {
  const { db, call, analyze, model } = await setup(t);
  const { insight } = await analyze();
  const { revision } = JSON.parse(await readFile(new URL('../docs/agent/fixtures/revised.sample.json', import.meta.url)));
  db.prepare('UPDATE agent_insights SET revision_json = ? WHERE id = ?').run(JSON.stringify(revision), insight.id);
  assert.deepEqual(await analyze(), { insight: { ...insight, revision }, cached: true });
  const email = revision.trace.proposedAction.email;
  const decision = await call('/decision', { insightId: insight.id, decision: 'approved', version: 'revised', email });
  assert.equal(decision.insight.selectedVersion, 'revised');
  assert.equal(decision.insight.finalEmail, email);
  assert.deepEqual(decision.insight.trace, insight.trace);
  assert.deepEqual(decision.insight.revision, revision);
  assert.equal(model.calls.length, 2);
});

test('revised approval survives restart and only the owner can delete its full reading history', async (t) => {
  const { db, model, call, analyze, deleteDeck, restart, path, deck, cookie } = await setup(t);
  const otherDeck = secret();
  db.prepare('INSERT INTO decks VALUES (?, ?, ?, 1, ?, 1)').run(otherDeck, digest(cookie), 'Other', Buffer.alloc(0));
  db.prepare('INSERT INTO agent_slides VALUES (?, 1, ?)').run(otherDeck, 'Keep this slide');
  const { insight } = await analyze();
  const note = { insightId: insight.id, context: 'Mira asked about market sizing.' };
  await call('/reconsider', note, 404, secret());
  await call('/reconsider', note, 404, cookie, path.replace(deck, otherDeck));
  assert.equal(model.calls.length, 2);

  const draft = 'Hi Mira, would you like a breakdown of the estimate?';
  model.reply = async () => ({ ...act, proposedAction: { ...act.proposedAction, email: draft } });
  const revised = await call('/reconsider', note);
  assert.equal(revised.cached, false);
  assert.deepEqual(revised.insight.trace, insight.trace);
  assert.equal(revised.insight.revision.context, note.context);
  assert.equal(revised.insight.revision.trace.proposedAction.email, draft);
  assert.deepEqual(await call('/reconsider', note), { ...revised, cached: true });
  assert.deepEqual(await analyze(), { ...revised, cached: true });
  const email = 'Hi Mira, would a market sizing breakdown help?';
  const approved = await call('/decision', { insightId: insight.id, decision: 'approved', version: 'revised', email });
  await restart();
  assert.equal(await deleteDeck(secret()), 404);
  assert.deepEqual(await call(), approved);
  assert.deepEqual(approved.insight.revision, revised.insight.revision);
  assert.equal(approved.insight.selectedVersion, 'revised');
  assert.equal(approved.insight.finalEmail, email);
  await call('/reconsider', note, 409);
  await call('/decision', { insightId: insight.id, decision: 'rejected' }, 409);

  assert.equal(await deleteDeck(), 204);
  await call('', undefined, 404);
  await call('/analyze', { askPage: 10 }, 404);
  assert.equal(model.calls.length, 3);
  for (const table of ['links', 'readings', 'attention', 'agent_insights']) {
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n, 0, table);
  }
  assert.deepEqual(db.prepare('SELECT deck_id FROM agent_slides').all().map((row) => row.deck_id), [otherDeck]);
});

test('two decisions on different snapshots can only lock one insight', async (t) => {
  const { call, analyze, db } = await setup(t);
  const first = await analyze();
  const second = await analyze(null);
  const decide = (result) => call('/decision', { insightId: result.insight.id, decision: 'rejected' }, [200, 409]);
  const results = await Promise.all([decide(first), decide(second)]);
  assert.equal(results.filter((result) => result.error).length, 1);
  const winner = results.find((result) => result.insight)?.insight;
  assert.equal(winner.status, 'rejected');
  assert.equal(winner.finalEmail, null);
  assert.equal(winner.selectedVersion, null);
  assert.deepEqual(await call(), { insight: winner });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM agent_insights WHERE status <> 'pending'").get().n, 1);
});

test('a decision during ACT wins over a late analysis without holding a write transaction', async (t) => {
  const { db, model, call, analyze } = await setup(t);
  const { insight } = await analyze();
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  model.reply = async (input) => {
    if (!input.telemetry) return plan;
    started.resolve();
    await release.promise;
    return act;
  };
  const pending = analyze(null);
  await Promise.race([started.promise, pending]);
  let decision;
  try {
    decision = await call('/decision', { insightId: insight.id, decision: 'rejected' });
  } finally {
    release.resolve();
  }
  assert.deepEqual(await pending, { insight: decision.insight, cached: true });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM agent_insights').get().n, 1);
});

test('a deck ownership change during inference prevents saving or returning the trace', async (t) => {
  const { db, model, analyze } = await setup(t);
  model.reply = async (input) => {
    if (!input.telemetry) return plan;
    db.prepare('UPDATE decks SET owner = ?').run(digest(secret()));
    return act;
  };
  await analyze(10, 404);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM agent_insights').get().n, 0);
});
