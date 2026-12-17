import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../src/app.ts';
import { reconsider } from '../src/agent/insights.ts';
import { digest, secret } from '../src/owner.ts';
import { openStore } from '../src/store.ts';

const { trace, revision } = JSON.parse(await readFile(new URL('../docs/agent/fixtures/revised.sample.json', import.meta.url)));
const { context } = revision;

function act({ diagnosis, proposedAction }) {
  const result = structuredClone({ diagnosis, proposedAction });
  for (const item of result.diagnosis.evidence) delete item.verified;
  delete result.proposedAction.creepy_flag;
  return result;
}

async function setup(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'pitchmorgue-reconsider-'));
  const db = openStore(dataDir);
  const cookie = secret();
  const scope = { owner: digest(cookie), deckId: secret(), readingId: secret() };
  const { owner, deckId, readingId } = scope;
  const token = secret();
  db.prepare('INSERT INTO decks VALUES (?, ?, ?, 10, ?, 1)').run(deckId, owner, 'Demo', Buffer.alloc(0));
  db.prepare(`INSERT INTO links (token, deck_id, label, recipient_name, created_at)
    VALUES (?, ?, 'Angel', 'Mira', 1)`).run(token, deckId);
  db.prepare('INSERT INTO readings VALUES (?, ?, ?, 1, 62001, 4, 42)').run(readingId, token, secret());
  trace.telemetry.times.forEach((ms, i) => {
    if (ms) db.prepare('INSERT INTO attention VALUES (?, ?, ?)').run(readingId, i + 1, ms);
    const body = trace.slides.find((slide) => slide.page === i + 1)?.excerpt ?? '';
    db.prepare('INSERT INTO agent_slides VALUES (?, ?, ?)').run(deckId, i + 1, body);
  });

  const settings = { LLM_PROVIDER: 'ollama', LLM_MODEL: trace.model, LLM_FALLBACK: '', OLLAMA_BASE_URL: 'http://127.0.0.1:11434' };
  const saved = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  const request = globalThis.fetch;
  const model = { calls: [], reply: () => act(revision.trace) };
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    const { messages } = JSON.parse(init.body);
    const input = JSON.parse(messages[1].content);
    model.calls.push(input);
    const reply = input.context ? await model.reply() : input.telemetry ? act(trace)
      : { pages: trace.plan.pages, hypothesis: trace.plan.hypothesis };
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
  });

  const app = createApp({ dataDir, secureCookies: false });
  t.after(async () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await new Promise((resolve) => app.close(resolve));
    db.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const path = `/agent/decks/${deckId}/sessions/${readingId}`;
  async function call(suffix = '', body, status = 200, identity = cookie, base = path) {
    const res = await request('http://127.0.0.1:' + app.address().port + '/api' + base + suffix, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: identity ? 'pitchmorgue_owner=' + identity : '' },
      body: JSON.stringify(body),
    });
    const result = await res.json();
    assert.equal(res.status, status, JSON.stringify(result));
    if (status !== 200) assert.deepEqual(Object.keys(result), ['error']);
    return result;
  }
  const { insight } = await call('/analyze', { askPage: 10 });
  assert.deepEqual(insight.trace, trace);
  model.calls.length = 0;
  const note = { insightId: insight.id, context };
  return { db, call, scope, path, model, token, insight, note };
}

test('explicit reconsideration runs only ACT and persists one revision across GET, retry and cached Analyze', async (t) => {
  const { db, call, model, insight, note, scope } = await setup(t);
  const original = db.prepare('SELECT trace_json, input_hash, created_at FROM agent_insights');
  const before = original.get();
  assert.deepEqual(await call(), { insight });
  assert.equal(model.calls.length, 0);
  const result = await call('/reconsider', { ...note, context: '  ' + context + '\n' });
  assert.equal(result.cached, false);
  const { createdAt } = result.insight.revision;
  assert.ok(createdAt >= insight.createdAt);
  assert.deepEqual(result.insight, { ...insight, revision: { ...revision, createdAt } });
  assert.deepEqual(original.get(), before);
  const cached = { ...result, cached: true };
  assert.deepEqual(await call(), { insight: result.insight });
  assert.deepEqual(await call('/analyze', { askPage: 10 }), cached);
  const report = await call('/decks/' + scope.deckId + '/report', undefined, 200, undefined, '');
  assert.equal(JSON.stringify(report).includes(context), false);
  delete process.env.LLM_MODEL;
  assert.deepEqual(await call('/reconsider', note), cached);
  await call('/reconsider', { ...note, context: 'Another note' }, 409);
  await call('/reconsider', note, 404, secret());
  assert.deepEqual(model.calls, [{
    telemetry: trace.telemetry, plan: trace.plan, slides: trace.slides, originalDiagnosis: trace.diagnosis,
    recipient: { recipientName: 'Mira', recipientFirm: null }, context,
  }]);
});

test('only valid notes on the owned reading reach inference, with the original observations frozen', async (t) => {
  const { db, call, model, note, token, path, scope } = await setup(t);
  const other = secret();
  db.prepare('INSERT INTO readings VALUES (?, ?, ?, 1, 2, 1, 10)').run(other, token, secret());
  await call('/reconsider', note, 401, null);
  await call('/reconsider', note, 404, secret());
  await call('/reconsider', note, 404, undefined, path.replace(scope.readingId, other));
  await call('/reconsider', note, 404, undefined, path.replace(scope.deckId, secret()));
  await call('/reconsider', { ...note, insightId: secret() }, 404);
  await call('/reconsider', undefined, 404);
  for (const body of [{ ...note, insightId: 'bad' }, { ...note, extra: true },
    ...[undefined, null, 5, {}, '', '  \n', 'x'.repeat(501)].map((context) => ({ ...note, context }))]) {
    await call('/reconsider', body, 400);
  }
  assert.equal(model.calls.length, 0);
  db.exec('UPDATE readings SET depth = 95; UPDATE attention SET milliseconds = milliseconds + 1000');
  const { insight } = await call('/reconsider', { ...note, context: ' ' + 'x'.repeat(500) });
  assert.equal(insight.revision.context.length, 500);
  assert.deepEqual(insight.revision.trace, revision.trace);
  assert.deepEqual(model.calls[0].telemetry, trace.telemetry);
});

test('cosmetic email changes cannot consume the one revision, even with a new diagnosis', async (t) => {
  const { call, model, insight, note } = await setup(t);
  const output = act(revision.trace);
  output.proposedAction.email = insight.trace.proposedAction.email.replace(/^Hi /, 'Hello ').toUpperCase().replaceAll(',', '…') + '!';
  model.reply = () => output;
  const error = await call('/reconsider', note, 502);
  assert.match(error.error, /repeated the original/);
  assert.deepEqual(await call(), { insight });
  assert.equal(model.calls.length, 1);
  model.reply = () => act(revision.trace);
  const retried = await call('/reconsider', note);
  assert.deepEqual(retried.insight.revision.trace, revision.trace);
  assert.equal(model.calls.length, 2);
});

test('failed ACT leaves the original retryable and the revision repeats quote and email checks', async (t) => {
  const { call, model, insight, note } = await setup(t);
  const output = act(revision.trace);
  model.reply = () => output;
  for (const email of ['word '.repeat(121), 'Hello! ' + context]) {
    output.proposedAction.email = email;
    const error = await call('/reconsider', note, 502);
    assert.ok(!error.error.includes(context));
    assert.deepEqual(await call(), { insight });
  }
  output.diagnosis.evidence[1].quote = context;
  const email = 'I saw you viewed the deck.';
  output.proposedAction.email = email;
  const result = await call('/reconsider', note);
  const revised = result.insight.revision.trace;
  assert.deepEqual(revised.diagnosis.evidence.map((item) => item.verified), [true, false]);
  assert.equal(revised.proposedAction.creepy_flag, true);
  await call('/decision', { insightId: insight.id, decision: 'approved', version: 'revised', email }, 422);
  assert.equal(model.calls.length, 3);
});

for (const version of ['original', 'revised', null]) {
  test(`${version ? 'approve ' + version : 'reject both'} preserves both traces and locks retries`, async (t) => {
    const { call, model, note } = await setup(t);
    const { insight } = await call('/reconsider', note);
    const email = (version === 'original' ? trace : revision.trace).proposedAction.email;
    const decision = version ? { decision: 'approved', version, email } : { decision: 'rejected' };
    const { insight: locked } = await call('/decision', { insightId: insight.id, ...decision });
    assert.deepEqual(locked, {
      ...insight, status: decision.decision, selectedVersion: version,
      finalEmail: version ? email : null, decidedAt: locked.decidedAt,
    });
    await call('/reconsider', note, 409);
    assert.deepEqual(await call(), { insight: locked });
    assert.equal(model.calls.length, 1);
  });
}

test('simultaneous trimmed duplicates share one ACT and a different in-flight note conflicts', async (t) => {
  const { db, scope, model, note } = await setup(t);
  const release = Promise.withResolvers();
  model.reply = () => release.promise;
  const submit = (value) => reconsider(db, scope, note.insightId, value);
  const first = submit(context);
  const second = submit(' ' + context);
  try {
    await assert.rejects(submit('Different note'), { status: 409 });
  } finally {
    release.resolve(act(revision.trace));
  }
  const [fresh, cached] = await Promise.all([first, second]);
  assert.equal(fresh.cached, false);
  assert.deepEqual(cached, { ...fresh, cached: true });
  assert.equal(model.calls.length, 1);
});

test('a decision on another snapshot during ACT locks the entire reading before the revision can save', async (t) => {
  const { db, call, model, note } = await setup(t);
  const { insight: other } = await call('/analyze', { askPage: null });
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  model.reply = () => {
    started.resolve();
    return release.promise;
  };
  const pending = call('/reconsider', note, 409);
  await Promise.race([started.promise, pending]);
  try {
    await call('/decision', { insightId: other.id, decision: 'rejected' });
  } finally {
    release.resolve(act(revision.trace));
  }
  await pending;
  await call('/reconsider', note, 409);
  assert.equal((await call()).insight.id, other.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM agent_insights WHERE revision_json IS NOT NULL').get().n, 0);
  assert.equal(model.calls.length, 3);
});

test('a second connection can win the revision race only once, with matching context served as cached', async (t) => {
  const { db, call, model, note, insight } = await setup(t);
  model.reply = () => {
    db.prepare('UPDATE agent_insights SET revision_json = ?').run(JSON.stringify(revision));
    return act(revision.trace);
  };
  assert.deepEqual(await call('/reconsider', note), { insight: { ...insight, revision }, cached: true });
});

test('a conflicting concurrent revision cannot be overwritten', async (t) => {
  const { db, call, model, note } = await setup(t);
  const winner = { ...revision, context: 'Different note' };
  model.reply = () => {
    db.prepare('UPDATE agent_insights SET revision_json = ?').run(JSON.stringify(winner));
    return act(revision.trace);
  };
  await call('/reconsider', note, 409);
  assert.deepEqual((await call()).insight.revision, winner);
});

test('ownership is rechecked after ACT before saving or returning a revision', async (t) => {
  const { db, call, model, note } = await setup(t);
  model.reply = () => {
    db.prepare('UPDATE decks SET owner = ?').run(digest(secret()));
    return act(revision.trace);
  };
  await call('/reconsider', note, 404);
  assert.equal(db.prepare('SELECT revision_json FROM agent_insights').get().revision_json, null);
});
