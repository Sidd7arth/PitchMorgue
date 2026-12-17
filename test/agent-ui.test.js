import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { AgentApiError, createAgentClient } from '../public/agent-client.js';
import { createTracePanel } from '../public/agent-panel.js';
import { displayTime } from '../public/client.js';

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

// The panel uses native elements and events. Keep only the DOM surface these
// tests inspect so the Node suite can exercise the actual renderer and client.
class PanelElement extends EventTarget {
  children = [];
  attributes = new Map();
  textContent = '';

  constructor(tag) {
    super();
    this.tag = tag;
  }

  setAttribute(name, value) { this.attributes.set(name, value); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  set innerHTML(value) { throw new Error('Panel content must use textContent'); }
}

function descendants(node) {
  return [node, ...node.children.flatMap(descendants)];
}

function panelFixture(t, ...responses) {
  const previous = globalThis.document;
  globalThis.document = { createElement: (tag) => new PanelElement(tag) };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const { client, calls } = setup(...responses);
  const session = report.sessions.find((entry) => entry.id === readingId);
  const panel = createTracePanel(session, client);
  const nodes = (tag) => descendants(panel).filter((node) => node.tag === tag);
  const texts = () => descendants(panel).map((node) => node.textContent);
  function toggle(open) {
    panel.open = open;
    panel.dispatchEvent(new Event('toggle'));
  }
  return { panel, session, calls, nodes, texts, toggle };
}

const rendered = () => new Promise((resolve) => setImmediate(resolve));

test('opening a trace reads only the saved insight and renders the four sections in order', async (t) => {
  const { panel, session, calls, nodes, texts, toggle } = panelFixture(t, { insight: original });
  assert.equal(panel.tag, 'details');
  assert.equal(calls.length, 0);
  toggle(true);
  assert.ok(texts().includes('Loading saved analysis…'));
  toggle(false);
  toggle(true);
  await rendered();
  assert.deepEqual(nodes('h3').map((node) => node.textContent), [
    'Observed Telemetry', 'Slide Content Referenced', 'Diagnosis', 'Proposed Action',
  ]);
  assert.deepEqual(nodes('footer').map((node) => node.textContent), [
    'AI suggestion only. Nothing is sent or changed automatically. Model: fixture-model via ollama.',
  ]);
  assert.ok(nodes('summary')[0].textContent.includes(displayTime.format(session.startedAt)));
  const { telemetry, diagnosis, slides, proposedAction, plan } = original.trace;
  assert.deepEqual(nodes('meter').map((node) => node.value), telemetry.times);
  const content = texts();
  for (const expected of [
    'Saved analysis · ' + displayTime.format(original.createdAt), '62 s', '4 of 10', '42%', 'First', '45 s',
    'No recorded time on the ask slide (10). Possible drop-off at slide 4.',
    'Model selection · Slides 4, 3, 10', plan.hypothesis, ...slides.map((slide) => slide.excerpt),
    'Drop-off', 'Model confidence 72%', diagnosis.rationale, diagnosis.alternative,
    'Suggested change to slide 4', proposedAction.slideFix.text, proposedAction.email,
  ]) assert.ok(content.includes(expected), expected);
  assert.deepEqual(nodes('q').map((node) => node.textContent), diagnosis.evidence.map((entry) => entry.quote));
  assert.equal(content.filter((text) => text === '✓ Verified').length, 2);
  toggle(false);
  await rendered();
  assert.deepEqual(calls, [{ path: sessionPath, method: 'GET' }]);
});

test('unverified evidence is a warning, never a supporting quote or executable markup', async (t) => {
  const insight = structuredClone(original);
  const unsafe = '<img src=x onerror=alert(1)>';
  insight.trace.diagnosis.evidence[1] = { page: 4, quote: unsafe, verified: false };
  insight.trace.diagnosis.rationale = unsafe;
  insight.trace.slides[0].excerpt = unsafe;
  insight.trace.proposedAction.email = unsafe;
  insight.trace.model = unsafe;
  const { nodes, texts, toggle } = panelFixture(t, { insight });
  toggle(true);
  await rendered();
  assert.equal(nodes('img').length, 0);
  assert.deepEqual(nodes('q').map((node) => node.textContent), ['12,000 independent grocers']);
  assert.ok(texts().includes('⚠ Not found in slide text'));
  assert.ok(texts().includes('Unverified text · ' + unsafe));
  assert.equal(texts().filter((text) => text === unsafe).length, 3);
  assert.ok(nodes('footer')[0].textContent.includes(unsafe));
});

test('telemetry-only fallback keeps the page selection and omits unavailable excerpts and evidence', async (t) => {
  const insight = structuredClone(original);
  const trace = insight.trace;
  trace.telemetryOnly = true;
  trace.plan.source = 'fallback';
  trace.slides.forEach((slide) => { slide.excerpt = ''; });
  trace.diagnosis.evidence = [];
  Object.assign(trace.telemetry, { askPage: null, reachedAsk: null });
  const { nodes, texts, toggle } = panelFixture(t, { insight });
  toggle(true);
  await rendered();
  assert.ok(texts().includes('Telemetry only — no slide text available'));
  assert.ok(texts().includes('Fallback selection · Slides 4, 3, 10'));
  assert.ok(texts().some((text) => text.includes('No ask slide specified.')));
  assert.equal(nodes('q').length, 0);
  assert.equal(nodes('meter').length, 10);
  assert.equal(nodes('h3').length, 4);
});

test('a missing drop-off with zero slide progress does not imply completion', async (t) => {
  const insight = structuredClone(original);
  Object.assign(insight.trace.telemetry, {
    furthest: 0, depth: 0, activeMs: 0, times: Array(10).fill(0), dropOffPage: null,
  });
  insight.trace.proposedAction.slideFix = null;
  const { texts, toggle } = panelFixture(t, { insight });
  toggle(true);
  await rendered();
  assert.ok(texts().includes('No recorded time on the ask slide (10). No slide progress recorded.'));
  assert.ok(!texts().some((text) => text.includes('The last slide was reached.')));
});

test('a return visit can reach the ask without a slide fix', async (t) => {
  const insight = structuredClone(original);
  Object.assign(insight.trace.telemetry, {
    reopened: 1, reachedAsk: 1, furthest: 10, depth: 100, dropOffPage: null,
    times: [1000, 0, 0, 0, 0, 33000, 0, 0, 0, 21000], activeMs: 55000,
  });
  insight.trace.proposedAction.slideFix = null;
  const { texts, toggle } = panelFixture(t, { insight });
  toggle(true);
  await rendered();
  assert.ok(texts().includes('Return'));
  assert.ok(texts().includes('Recorded time on the ask slide (10). The last slide was reached.'));
  assert.ok(!texts().some((text) => text.includes('Suggested change')));
  assert.ok(texts().includes(original.trace.proposedAction.email));
});

test('empty and failed reads support safe GET retries and preserve the previous snapshot on failure', async (t) => {
  const error = () => Response.json({ error: '<b>Temporarily unavailable</b>' }, { status: 503 });
  const { nodes, texts, toggle, calls } = panelFixture(t, { insight: null }, error(), { insight: original }, error());
  toggle(true);
  await rendered();
  assert.ok(texts().includes('No saved analysis for this session.'));
  assert.equal(nodes('h3').length, 0);
  toggle(false);
  toggle(true);
  await rendered();
  const retry = nodes('button')[0];
  assert.equal(retry.hidden, false);
  assert.equal(nodes('b').length, 0);
  assert.ok(texts().includes('<b>Temporarily unavailable</b>'));
  retry.dispatchEvent(new Event('click'));
  await rendered();
  assert.equal(retry.hidden, true);
  assert.equal(nodes('h3').length, 4);
  toggle(false);
  toggle(true);
  await rendered();
  assert.equal(retry.hidden, false);
  assert.ok(texts().includes(original.trace.diagnosis.rationale));
  assert.deepEqual(calls, Array.from({ length: 4 }, () => ({ path: sessionPath, method: 'GET' })));
});
