import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { AgentApiError, createAgentClient } from '../public/agent-client.js';

async function fixture(name) {
  const url = new URL('../docs/agent/fixtures/' + name + '.sample.json', import.meta.url);
  return JSON.parse(await readFile(url, 'utf8'));
}

const [report, original, revised] = await Promise.all([
  fixture('sessions'), fixture('insight'), fixture('revised'),
]);
const deckId = 'fixtureDeck000000000000000000000';
const { readingId, id: insightId } = original;
const sessionPath = `/api/agent/decks/${deckId}/sessions/${readingId}`;

function setup(...responses) {
  const calls = [];
  const client = createAgentClient(deckId, async (path, options) => {
    calls.push({ path, ...options });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    if (next === undefined) throw new Error('Unexpected request');
    return next instanceof Response ? next : Response.json(next);
  });
  return { client, calls };
}

function post(action, body) {
  return {
    path: sessionPath + '/' + action,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

test('report and saved reads preserve ranked IDs and never trigger analysis', async () => {
  const { client, calls } = setup(report, { insight: null }, { insight: original }, { insight: revised });
  assert.deepEqual(calls, []);
  const result = await client.getReport();
  assert.deepEqual(result, report);
  assert.deepEqual(result.priorities.map(({ readingId, reason }) => {
    const session = result.sessions.find(({ id }) => id === readingId);
    return [session.label, session.reopened, reason];
  }), [['Partner', 1, 'return'], ['Seed VC', 0, 'sustained'], ['Angel', 0, 'early_stop']]);
  assert.equal(result.priorities[2].readingId, readingId);
  for (const insight of [null, original, revised]) {
    assert.deepEqual(await client.getInsight(readingId), { insight });
  }
  assert.deepEqual(calls, [
    { path: `/api/decks/${deckId}/report`, method: 'GET' },
    ...Array.from({ length: 3 }, () => ({ path: sessionPath, method: 'GET' })),
  ]);
});

test('Analyze sends only a nullable ask page and preserves cached revisions', async () => {
  const noAsk = structuredClone(original);
  noAsk.trace.telemetry.askPage = null;
  noAsk.trace.telemetry.reachedAsk = null;
  const fresh = { insight: noAsk, cached: false };
  const cached = { insight: revised, cached: true };
  const { client, calls } = setup(fresh, cached);
  assert.deepEqual(await client.analyze(readingId, null), fresh);
  assert.deepEqual(await client.analyze(readingId, 10), cached);
  assert.deepEqual(calls, [post('analyze', { askPage: null }), post('analyze', { askPage: 10 })]);
});

test('Reconsider submits only the context and insight ID and keeps both traces', async () => {
  const { context } = revised.revision;
  const { client, calls } = setup({ insight: revised, cached: false }, { insight: revised, cached: true });
  for (const cached of [false, true]) {
    const result = await client.reconsider(readingId, insightId, context);
    assert.equal(result.cached, cached);
    assert.deepEqual(result.insight.trace, original.trace);
    assert.deepEqual(result.insight.revision, revised.revision);
    assert.notEqual(result.insight.revision.trace.diagnosis.intent, result.insight.trace.diagnosis.intent);
  }
  const expected = post('reconsider', { insightId, context });
  assert.deepEqual(calls, [expected, expected]);
});

for (const version of ['original', 'revised']) {
  test('approval sends the edited ' + version + ' email and reloads the locked choice', async () => {
    const email = 'Hi Mira, would a breakdown of our market estimate help?';
    const approved = {
      ...revised, status: 'approved', selectedVersion: version, finalEmail: email,
      decidedAt: revised.revision.createdAt + 1000,
    };
    const { client, calls } = setup({ insight: approved }, { insight: approved });
    const input = { insightId, decision: 'approved', version, email };
    assert.deepEqual(await client.decide(readingId, input), { insight: approved });
    assert.deepEqual(await client.getInsight(readingId), { insight: approved });
    assert.deepEqual(calls, [post('decision', input), { path: sessionPath, method: 'GET' }]);
  });
}

test('rejection covers both versions without sending draft data or a version', async () => {
  const rejected = { ...revised, status: 'rejected', decidedAt: revised.revision.createdAt + 1000 };
  const { client, calls } = setup({ insight: rejected });
  const input = { insightId, decision: 'rejected' };
  const result = await client.decide(readingId, { ...input, email: 'Private draft', version: 'revised' });
  assert.deepEqual(result.insight, rejected);
  assert.deepEqual(calls, [post('decision', input)]);
});

test('API errors retain status and message for validation, conflict reload and retry controls', async () => {
  for (const status of [400, 401, 403, 404, 409, 413, 415, 422, 502, 503]) {
    const message = 'Request failed with status ' + status;
    const { client, calls } = setup(Response.json({ error: message }, { status }));
    await assert.rejects(client.reconsider(readingId, insightId, 'A note'), {
      name: 'AgentApiError', status, message,
    });
    assert.equal(calls.length, 1);
  }
});

test('a conflicting decision stays explicit and mismatched snapshots cannot confirm approval', async () => {
  const input = { insightId, decision: 'approved', version: 'original', email: 'Reviewed draft' };
  const wrongVersion = { ...revised, status: 'approved', selectedVersion: 'revised', finalEmail: input.email };
  const { client, calls } = setup(
    Response.json({ error: 'Decision locked.' }, { status: 409 }),
    { insight: wrongVersion },
    { insight: { ...revised, id: 'other-snapshot' }, cached: true },
  );
  await assert.rejects(client.decide(readingId, input), { status: 409, message: 'Decision locked.' });
  await assert.rejects(client.decide(readingId, input), AgentApiError);
  await assert.rejects(client.reconsider(readingId, insightId, revised.revision.context), AgentApiError);
  assert.equal(calls.length, 3);
});

test('network and invalid server responses fail safely without retries or cross-session results', async () => {
  const { client, calls } = setup(
    new TypeError('Private network detail'),
    new Response('<html>Gateway error</html>', { status: 502 }),
    new Response('broken JSON'),
    { insight: { ...original, readingId: report.sessions[0].id } },
    { insight: original },
    { sessions: report.sessions },
  );
  await assert.rejects(client.getReport(), { status: 0, message: 'Unable to connect. Try again.' });
  await assert.rejects(client.analyze(readingId, 10), { status: 502, message: 'The request failed. Try again.' });
  await assert.rejects(client.getInsight(readingId), AgentApiError);
  await assert.rejects(client.getInsight(readingId), AgentApiError);
  await assert.rejects(client.analyze(readingId, 10), AgentApiError);
  await assert.rejects(client.getReport(), AgentApiError);
  assert.equal(calls.length, 6);
});
