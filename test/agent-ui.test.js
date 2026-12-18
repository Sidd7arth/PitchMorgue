import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { AgentApiError, createAgentClient } from '../public/agent-client.js';
import { createTracePanel } from '../public/agent-panel.js';
import { createPriorityList } from '../public/agent-priority.js';
import { displayTime } from '../public/client.js';
import { createDeckRow, fileError } from '../public/library.js';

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

// Keep only the DOM surface the Node tests need to exercise the UI and client.
class TestElement extends EventTarget {
  children = [];
  attributes = new Map();
  text = '';

  constructor(tag) {
    super();
    this.tag = tag;
  }

  setAttribute(name, value) { this.attributes.set(name, value); }
  get textContent() { return this.text; }
  set textContent(value) {
    this.text = value;
    this.children = [];
  }
  get value() { return this.currentValue ?? this.textContent; }
  set value(value) { this.currentValue = value; }
  reportValidity() {
    return !this.value || (Number.isInteger(+this.value) && +this.value >= +this.min && (!this.max || +this.value <= +this.max));
  }
  focus() { this.focused = true; }
  select() { this.selected = true; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) {
    this.text = '';
    this.children = nodes;
  }
  set innerHTML(value) { throw new Error('UI content must use textContent'); }
}

function descendants(node) {
  return [node, ...node.children.flatMap(descendants)];
}

function installTestDocument(t) {
  const previous = globalThis.document;
  globalThis.document = { createElement: (tag) => new TestElement(tag) };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
}

test('library rows preserve distinct links and render owner titles and counts as text', (t) => {
  installTestDocument(t);
  const deck = { id: deckId, title: '<img src=x onerror=alert(1)>', pages: 1, opens: 0, createdAt: 0 };
  const row = createDeckRow(deck);
  const another = createDeckRow({ ...deck, id: 'another', pages: 10, opens: 1 });
  assert.equal(row.tag, 'a');
  assert.equal(row.href, '/decks/' + deckId);
  assert.equal(another.href, '/decks/another');
  assert.equal(descendants(row).find((item) => item.tag === 'strong').textContent, deck.title);
  assert.equal(descendants(row).some((item) => item.tag === 'img'), false);
  assert.match(descendants(row).find((item) => item.tag === 'small').textContent, /^1 slide · 0 opens · /);
  assert.match(descendants(another).find((item) => item.tag === 'small').textContent, /^10 slides · 1 open · /);
});

test('library accepts PDF extensions or MIME type and enforces the inclusive upload byte limit', () => {
  assert.equal(fileError(new File(['pdf'], 'deck.PDF')), '');
  assert.equal(fileError(new File(['pdf'], 'deck', { type: 'application/pdf' })), '');
  const limit = 30 * 1024 * 1024;
  assert.equal(fileError({ name: 'pitch.pdf', size: limit }), '');
  assert.match(fileError({ name: 'pitch.pdf', size: limit + 1 }), /30 MB/);
  assert.match(fileError(new File([], 'empty.pdf')), /empty/);
  assert.match(fileError(new File(['text'], 'deck.pdf.txt', { type: 'text/plain' })), /Choose a PDF/);
});

function panelFixture(t, ...responses) {
  installTestDocument(t);
  const { client, calls } = setup(...responses);
  const session = report.sessions.find((entry) => entry.id === readingId);
  const copied = [];
  const writeText = t.mock.fn(async (email) => { copied.push(email); });
  const panel = createTracePanel(session, client, { pages: 10, writeText });
  const nodes = (tag) => descendants(panel).filter((node) => node.tag === tag);
  const texts = () => descendants(panel).map((node) => node.textContent);
  function toggle(open) {
    panel.open = open;
    panel.dispatchEvent(new Event('toggle'));
  }
  const button = (name) => nodes('button').find((node) => node.textContent === name);
  const click = (name) => button(name).dispatchEvent(new Event('click'));
  const input = (type) => nodes('input').find((node) => node.type === type);
  function edit(value, index = 0) {
    const field = nodes('textarea')[index];
    field.value = value;
    field.dispatchEvent(new Event('input'));
  }
  function choose(version) {
    const radios = nodes('input').filter((node) => node.type === 'radio');
    for (const radio of radios) radio.checked = radio.value === version;
    radios.find((radio) => radio.checked).dispatchEvent(new Event('change'));
  }
  function confirm() {
    const check = input('checkbox');
    check.checked = true;
    check.dispatchEvent(new Event('change'));
  }
  return { panel, session, calls, nodes, texts, toggle, button, click, input, edit, choose, confirm, copied, writeText };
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
  const chart = nodes('details').find((node) => node.className === 'agent-dwell agent-dwell-compact');
  assert.equal(chart.open, true);
  assert.equal(descendants(chart).find((node) => node.className === 'agent-peak').value, 45000);
  assert.equal(descendants(chart).filter((node) => node.className === 'sr-only').length, 20);
  const content = texts();
  for (const expected of [
    'Saved analysis · ' + displayTime.format(original.createdAt), '62 s', '4 of 10', '42%', 'First', '45 s',
    'No recorded time on the ask slide (10). Possible drop-off at slide 4.',
    'Model selection · Slides 4, 3, 10', plan.hypothesis, ...slides.map((slide) => slide.excerpt),
    'Possible drop-off', 'Model estimate · 72% confidence', diagnosis.rationale, diagnosis.alternative,
    'Suggested change to slide 4', proposedAction.slideFix.text, proposedAction.email,
  ]) assert.ok(content.includes(expected), expected);
  assert.deepEqual(nodes('q').map((node) => node.textContent), diagnosis.evidence.map((entry) => entry.quote));
  assert.equal(content.filter((text) => text === '✓ Verified').length, 2);
  assert.ok(content.some((text) => text.startsWith('Verification checks whether the quote appears')));
  assert.ok(nodes('summary').some((node) => node.textContent === 'Selection and slide excerpts'));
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

test('a long deck keeps the slide-time list and zero slide progress does not imply completion', async (t) => {
  const insight = structuredClone(original);
  Object.assign(insight.trace.telemetry, {
    pages: 150, furthest: 0, depth: 0, activeMs: 0, times: Array(150).fill(0), dropOffPage: null,
  });
  insight.trace.proposedAction.slideFix = null;
  const { nodes, texts, toggle } = panelFixture(t, { insight });
  toggle(true);
  await rendered();
  assert.ok(texts().includes('No recorded time on the ask slide (10). No slide progress recorded.'));
  assert.ok(!texts().some((text) => text.includes('The last slide was reached.')));
  assert.equal(nodes('meter').length, 150);
  assert.equal(nodes('details').find((node) => node.className === 'agent-dwell').open, false);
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
  assert.ok(texts().includes('No slide change suggested for this visit.'));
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

test('priorities preserve report order, show measured reasons and review by ID without inference', async (t) => {
  installTestDocument(t);
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'));
  const { client, calls } = setup(report);
  const data = await client.getReport();
  const reviewed = [];
  const section = createPriorityList(data, (id) => reviewed.push(id));
  assert.deepEqual(data, report);
  assert.deepEqual(reviewed, []);
  const nodes = descendants(section);
  assert.equal(nodes.find((node) => node.tag === 'h2').textContent, 'Review queue');
  assert.ok(nodes.some((node) => node.textContent.includes('Activity cannot predict investment.')));
  const rows = nodes.find((node) => node.tag === 'ol').children;
  assert.deepEqual(rows.map((row) => descendants(row).map((node) => node.textContent).filter(Boolean)), [
    ['Partner', 'Return visit · 55 s active', '→'],
    ['Seed VC', 'Sustained activity · 219 s', '→'],
    ['Angel', 'Early stop · reached slide 4', '→'],
  ]);
  const buttons = nodes.filter((node) => node.tag === 'button');
  assert.deepEqual(buttons.map((button) => button.attributes.get('data-reading-id')),
    report.priorities.map(({ readingId }) => readingId));
  for (const button of buttons) {
    assert.equal(button.type, 'button');
    assert.equal(button.attributes.get('aria-pressed'), 'false');
    assert.equal(button.attributes.get('aria-controls'), 'review-panel');
    button.dispatchEvent(new Event('click'));
  }
  assert.deepEqual(reviewed, report.priorities.map((priority) => priority.readingId));
  assert.deepEqual(calls, [{ path: `/api/decks/${deckId}/report`, method: 'GET' }]);
  assert.equal(fetch.mock.callCount(), 0);
});

test('duplicate link labels remain distinct even with identical timestamps and markup in the label', (t) => {
  installTestDocument(t);
  const label = '<img src=x onerror=alert(1)>';
  const sessions = report.sessions.slice(0, 2).map((session) => ({
    ...session, label, startedAt: report.sessions[0].startedAt, furthest: 10,
  }));
  const priorities = [
    { readingId: sessions[0].id, reason: 'return' },
    { readingId: sessions[1].id, reason: 'other' },
  ];
  const reviewed = [];
  const nodes = descendants(createPriorityList({ sessions, priorities }, (id) => reviewed.push(id)));
  assert.deepEqual(nodes.filter((node) => node.tag === 'strong').map((node) => node.textContent), [label, label]);
  assert.ok(nodes.some((node) => node.textContent === '5 s active'));
  const [first, second] = nodes.filter((node) => node.tag === 'button');
  assert.notEqual(first.attributes.get('aria-label'), second.attributes.get('aria-label'));
  second.dispatchEvent(new Event('click'));
  first.dispatchEvent(new Event('click'));
  assert.deepEqual(reviewed, [sessions[1].id, sessions[0].id]);
});

test('empty priorities omit the section and stale IDs never select a substitute reading', (t) => {
  installTestDocument(t);
  const { sessions, priorities } = report;
  assert.equal(createPriorityList({ sessions, priorities: [] }, assert.fail), null);
  const remaining = sessions.slice(1);
  assert.equal(createPriorityList({ sessions: remaining, priorities: [priorities[0]] }, assert.fail), null);
  const reviewed = [];
  const section = createPriorityList({ sessions: remaining, priorities }, (id) => reviewed.push(id));
  for (const button of descendants(section).filter((node) => node.tag === 'button')) {
    button.dispatchEvent(new Event('click'));
  }
  assert.deepEqual(reviewed, [sessions[3].id, sessions[2].id]);
});

const approved = {
  ...original, status: 'approved', selectedVersion: 'original',
  finalEmail: 'Hi Mira, would a market breakdown help?', decidedAt: original.createdAt + 1000,
};
const rejected = { ...original, status: 'rejected', decidedAt: original.createdAt + 1000 };
const failed = (status, error) => Response.json({ error }, { status });
const getSaved = { path: sessionPath, method: 'GET' };

test('Analyze discloses provider data, validates the optional ask slide and only runs on click', async (t) => {
  const ui = panelFixture(t, { insight: null }, { insight: original, cached: false }, { insight: original, cached: true });
  ui.toggle(true);
  await rendered();
  const ask = ui.input('number');
  assert.equal(ask.value, '');
  assert.equal(ask.max, '10');
  assert.equal(ask.attributes.get('aria-describedby'), 'ask-help-' + readingId);
  assert.ok(ui.texts().includes('Which slide contains your fundraising ask? Leave blank if unsure.'));
  assert.ok(ui.texts().some((text) => /session activity.*slide excerpts.*recipient name and firm.*AI provider/.test(text)));
  for (const value of ['0', '1.5', '11']) {
    ask.value = value;
    ui.click('Analyze with AI');
  }
  ask.value = '10';
  ask.dispatchEvent(new Event('input'));
  assert.deepEqual(ui.calls, [getSaved]);
  ui.click('Analyze with AI');
  ui.click('Analyze with AI');
  assert.equal(ui.nodes('fieldset')[0].disabled, true);
  assert.ok(ui.texts().includes('Analyzing investor activity and reviewing slide evidence…'));
  await rendered();
  assert.ok(ui.texts().includes('Analysis complete.'));
  assert.ok(!ui.texts().includes('Analyzing investor activity and reviewing slide evidence…'));
  assert.equal(ui.nodes('textarea')[0].value, original.trace.proposedAction.email);
  ui.edit('My changes');
  ui.click('Analyze with AI');
  await rendered();
  assert.ok(ui.texts().includes('Loaded cached analysis.'));
  assert.equal(ui.nodes('textarea')[0].value, 'My changes');
  assert.deepEqual(ui.calls, [getSaved, post('analyze', { askPage: 10 }), post('analyze', { askPage: 10 })]);
  assert.deepEqual(ui.copied, []);
});

test('a failed Analyze retains the draft and blank ask, with no implicit retry or copy on a cached lock', async (t) => {
  const ui = panelFixture(t, { insight: original }, failed(503, 'Provider unavailable'), { insight: approved, cached: true });
  ui.toggle(true);
  await rendered();
  ui.edit('Unsent edits');
  ui.click('Analyze with AI');
  await rendered();
  assert.ok(ui.texts().includes('Provider unavailable'));
  assert.ok(ui.nodes('p').some((node) => node.className === 'agent-status agent-error'));
  assert.equal(ui.nodes('code').length, 0);
  assert.equal(ui.nodes('textarea')[0].value, 'Unsent edits');
  assert.deepEqual(ui.calls, [getSaved, post('analyze', { askPage: null })]);
  ui.click('Analyze with AI');
  await rendered();
  assert.equal(ui.nodes('textarea')[0].value, approved.finalEmail);
  assert.equal(ui.nodes('textarea')[0].readOnly, true);
  assert.equal(ui.button('Reject'), undefined);
  ui.click('Analyze with AI');
  assert.equal(ui.calls.length, 3);
  assert.deepEqual(ui.copied, []);
});

test('a missing model shows the local launch command and clears it after an explicit retry', async (t) => {
  const ui = panelFixture(t, { insight: null }, failed(503, 'Configure LLM_MODEL on the server.'),
    { insight: original, cached: false });
  ui.toggle(true);
  await rendered();
  assert.equal(ui.nodes('code').length, 0);
  ui.click('Analyze with AI');
  await rendered();
  assert.equal(ui.nodes('code')[0].textContent, 'node --env-file=.env --experimental-strip-types server.ts');
  assert.deepEqual(ui.calls, [getSaved, post('analyze', { askPage: null })]);
  ui.click('Analyze with AI');
  await rendered();
  assert.equal(ui.nodes('code').length, 0);
  assert.deepEqual(ui.calls, [getSaved, post('analyze', { askPage: null }), post('analyze', { askPage: null })]);
});

test('approval requires a clean plain-text draft and a fresh human topic check after edits', async (t) => {
  const flagged = structuredClone(original);
  flagged.trace.proposedAction.creepy_flag = true;
  const ui = panelFixture(t, { insight: flagged });
  ui.toggle(true);
  await rendered();
  const approve = ui.button('Approve and Copy');
  assert.ok(ui.texts().some((text) => text.includes('Remove references to reading activity')));
  assert.equal(approve.disabled, true);
  for (const invalid of [' ', 'word '.repeat(121), 'x'.repeat(4001), '<b>Hello</b>', 'I SAW   YOU',
    'You spent 2 minutes here', 'Slide #4', 'You re-opened it', 'You scrolled', 'Page ten']) {
    ui.edit(invalid);
    assert.equal(ui.input('checkbox').disabled, true);
    ui.confirm();
    ui.click('Approve and Copy');
    assert.equal(approve.disabled, true);
  }
  ui.edit('  topic\n'.repeat(120));
  assert.ok(ui.texts().includes('120 / 120 words'));
  assert.equal(approve.disabled, true);
  ui.confirm();
  assert.equal(approve.disabled, false);
  ui.edit('Are you open to a market breakdown?');
  assert.equal(ui.input('checkbox').checked, false);
  assert.equal(approve.disabled, true);
  ui.click('Approve and Copy');
  assert.deepEqual(ui.calls, [getSaved]);
});

test('approval posts edited text once, copies only the saved email and locks through reload', async (t) => {
  const ui = panelFixture(t, { insight: original }, { insight: approved }, { insight: approved });
  ui.toggle(true);
  await rendered();
  ui.edit('  Reviewed message  ');
  ui.confirm();
  ui.click('Approve and Copy');
  ui.click('Approve and Copy');
  ui.click('Reject');
  ui.click('Analyze with AI');
  assert.equal(ui.writeText.mock.callCount(), 0);
  assert.deepEqual(ui.calls, [getSaved, post('decision', {
    insightId, decision: 'approved', version: 'original', email: 'Reviewed message',
  })]);
  await rendered();
  assert.deepEqual(ui.copied, [approved.finalEmail]);
  ui.toggle(false);
  ui.toggle(true);
  await rendered();
  assert.equal(ui.button('Approve and Copy'), undefined);
  assert.equal(ui.button('Reject'), undefined);
  assert.equal(ui.nodes('textarea')[0].readOnly, true);
  assert.equal(ui.nodes('textarea')[0].value, approved.finalEmail);
  assert.deepEqual(ui.copied, [approved.finalEmail]);
  ui.click('Copy again');
  await rendered();
  assert.deepEqual(ui.copied, [approved.finalEmail, approved.finalEmail]);
  assert.equal(ui.calls.length, 3);
  assert.deepEqual(ui.calls.at(-1), getSaved);
});

test('clipboard denial selects the persisted read-only email for manual copying', async (t) => {
  const ui = panelFixture(t, { insight: original }, { insight: approved });
  ui.writeText.mock.mockImplementationOnce(async () => { throw new Error('Denied'); });
  ui.toggle(true);
  await rendered();
  ui.confirm();
  ui.click('Approve and Copy');
  await rendered();
  const saved = ui.nodes('textarea')[0];
  assert.equal(saved.value, approved.finalEmail);
  assert.equal(saved.readOnly, true);
  assert.ok(saved.focused && saved.selected);
  assert.ok(ui.texts().some((text) => text.includes('Copy the selected email manually')));
  assert.equal(ui.button('Reject'), undefined);
  assert.equal(ui.writeText.mock.callCount(), 1);
  ui.click('Copy again');
  await rendered();
  assert.deepEqual(ui.copied, [approved.finalEmail]);
  assert.equal(ui.calls.length, 2);
});

test('rejection sends no draft, locks across reload and never touches the clipboard', async (t) => {
  const ui = panelFixture(t, { insight: original }, { insight: rejected }, { insight: rejected });
  ui.toggle(true);
  await rendered();
  ui.edit('You viewed this slide');
  ui.click('Reject');
  ui.click('Reject');
  await rendered();
  assert.equal(ui.button('Reject'), undefined);
  ui.toggle(false);
  ui.toggle(true);
  await rendered();
  assert.ok(ui.texts().includes('Rejected. This decision is locked.'));
  assert.equal(ui.button('Approve and Copy'), undefined);
  assert.equal(ui.button('Copy again'), undefined);
  assert.equal(ui.nodes('textarea').length, 0);
  assert.deepEqual(ui.calls, [getSaved, post('decision', { insightId, decision: 'rejected' }), getSaved]);
  assert.equal(ui.writeText.mock.callCount(), 0);
});

test('a failed decision or invalid final email keeps edits and cannot copy', async (t) => {
  const ui = panelFixture(t, { insight: original }, failed(422, 'Edit this draft.'), { insight: { ...approved, finalEmail: 42 } });
  ui.toggle(true);
  await rendered();
  ui.edit('A topic for discussion');
  ui.confirm();
  ui.click('Approve and Copy');
  await rendered();
  assert.ok(ui.texts().includes('Edit this draft.'));
  assert.equal(ui.nodes('textarea')[0].value, 'A topic for discussion');
  ui.click('Approve and Copy');
  await rendered();
  assert.ok(ui.texts().some((text) => text.includes('Unexpected response')));
  assert.equal(ui.writeText.mock.callCount(), 0);
  assert.equal(ui.calls.length, 3);
});

test('409 reloads the winning decision without copying or resubmitting', async (t) => {
  const ui = panelFixture(t, { insight: original }, failed(409, 'Locked'), { insight: approved });
  ui.toggle(true);
  await rendered();
  ui.confirm();
  ui.click('Approve and Copy');
  await rendered();
  assert.deepEqual(ui.calls.map((call) => call.method), ['GET', 'POST', 'GET']);
  assert.deepEqual(ui.calls.at(-1), getSaved);
  assert.ok(ui.texts().includes('The session changed. Saved analysis reloaded.'));
  assert.equal(ui.nodes('textarea')[0].value, approved.finalEmail);
  assert.equal(ui.nodes('textarea')[0].readOnly, true);
  assert.equal(ui.button('Reject'), undefined);
  assert.equal(ui.writeText.mock.callCount(), 0);
});

test('a failed conflict reload blocks stale writes until a successful GET retry', async (t) => {
  const ui = panelFixture(t, { insight: original }, failed(409, 'Locked'), failed(503, 'Offline'), { insight: rejected });
  ui.toggle(true);
  await rendered();
  ui.click('Reject');
  await rendered();
  assert.ok(ui.texts().includes('Offline'));
  assert.ok(!ui.texts().includes('Saving decision…'));
  assert.equal(ui.nodes('fieldset')[0].disabled, true);
  ui.click('Reject');
  ui.click('Analyze with AI');
  assert.equal(ui.calls.length, 3);
  ui.click('Retry loading');
  await rendered();
  assert.equal(ui.button('Reject'), undefined);
  assert.deepEqual(ui.calls.slice(2), [getSaved, getSaved]);
  assert.equal(ui.writeText.mock.callCount(), 0);
});

const disagree = 'Disagree / Add context';
const note = revised.revision.context;

async function openReview(t, insight, ...responses) {
  const ui = panelFixture(t, { insight }, ...responses);
  ui.toggle(true);
  await rendered();
  return ui;
}

test('adding context discloses storage and provider use, validates bounds and cancels locally', async (t) => {
  const ui = await openReview(t, original);
  ui.edit('Keep this edit');
  ui.click(disagree);
  assert.ok(ui.texts().includes(original.trace.diagnosis.alternative));
  assert.ok(ui.texts().some((text) => /configured AI provider.*stored.*Avoid confidential/.test(text)));
  assert.ok(ui.nodes('textarea')[0].focused);
  assert.equal(ui.nodes('textarea')[0].attributes.get('aria-describedby'),
    `context-disclosure-${insightId} context-count-${insightId}`);
  for (const invalid of ['', '   ', 'x'.repeat(501)]) {
    ui.edit(invalid);
    assert.equal(ui.button('Reconsider').disabled, true);
    ui.click('Reconsider');
  }
  for (const valid of ['x', '  ' + 'x'.repeat(500) + '  ']) {
    ui.edit(valid);
    assert.equal(ui.button('Reconsider').disabled, false);
  }
  ui.edit('x'.repeat(501));
  assert.equal(ui.nodes('textarea')[0].attributes.get('aria-invalid'), 'true');
  ui.click('Cancel');
  assert.ok(ui.button(disagree).focused);
  assert.equal(ui.nodes('textarea')[0].value, 'Keep this edit');
  assert.ok(ui.button('Reject'));
  ui.click(disagree);
  assert.equal(ui.nodes('textarea')[0].value, '');
  assert.deepEqual(ui.calls, [getSaved]);
});

test('Reconsider posts one trimmed note and compares both traces without losing the original edit', async (t) => {
  const ui = await openReview(t, original, { insight: revised, cached: false });
  ui.edit('Keep my original draft');
  ui.confirm();
  ui.click(disagree);
  ui.edit('  ' + note + '\n');
  assert.deepEqual(ui.calls, [getSaved]);
  ui.click('Reconsider');
  ui.click('Reconsider');
  ui.click('Reject');
  assert.equal(ui.nodes('fieldset')[0].disabled, true);
  await rendered();
  assert.deepEqual(ui.calls, [getSaved, post('reconsider', { insightId, context: note })]);
  assert.equal(ui.button(disagree), undefined);
  assert.equal(ui.button('Reconsider'), undefined);
  assert.deepEqual(ui.nodes('h3').map((node) => node.textContent),
    ['Observed Telemetry', 'Slide Content Referenced', 'Diagnosis', 'Proposed Action']);
  assert.deepEqual(ui.nodes('h4').map((node) => node.textContent), ['Original', 'Revised', 'Original', 'Revised']);
  for (const trace of [original.trace, revised.revision.trace]) {
    assert.ok(ui.texts().includes(trace.diagnosis.rationale));
    assert.ok(ui.texts().includes(trace.diagnosis.alternative));
    assert.ok(ui.texts().includes(trace.proposedAction.slideFix.text));
  }
  assert.ok(ui.texts().includes('Founder context'));
  assert.ok(ui.texts().includes(note));
  assert.ok(ui.nodes('p').some((node) => node.textContent === 'Compare original and revised assessments' && node.focused));
  assert.ok(ui.texts().includes('Interpretation changed · Follow-up draft changed · Slide suggestion changed'));
  assert.equal(ui.nodes('q').length, 4);
  assert.deepEqual(ui.nodes('textarea').map((node) => node.value),
    ['Keep my original draft', revised.revision.trace.proposedAction.email]);
  assert.equal(ui.input('checkbox').disabled, true);
  ui.confirm();
  ui.click('Approve and Copy');
  assert.equal(ui.calls.length, 2);
  assert.deepEqual(ui.copied, []);
});

test('a revision with matching content still needs an explicit founder choice', async (t) => {
  const matching = structuredClone(revised);
  matching.revision.trace = structuredClone(matching.trace);
  const ui = await openReview(t, matching);
  assert.ok(ui.texts().includes('Compare original and revised assessments'));
  assert.ok(!ui.texts().some((text) => /Interpretation changed|Follow-up draft changed|Slide suggestion changed/.test(text)));
  assert.deepEqual(ui.nodes('input').filter((node) => node.type === 'radio').map((node) => !!node.checked), [false, false]);
  assert.ok(ui.texts().includes('Choose a draft to approve. Reject applies to both drafts.'));
  ui.choose('revised');
  assert.ok(ui.texts().includes('Check the revised email before copying it.'));
  assert.equal(ui.button('Approve and Copy').disabled, true);
  assert.deepEqual(ui.calls, [getSaved]);
});

test('failed revision keeps both inputs and permits an explicit, cached retry', async (t) => {
  const ui = await openReview(t, original, failed(502, 'Try again later.'), { insight: revised, cached: true });
  ui.edit('My original');
  ui.click(disagree);
  ui.edit(note);
  ui.click('Reconsider');
  await rendered();
  assert.ok(ui.texts().includes('Try again later.'));
  assert.deepEqual(ui.nodes('textarea').map((node) => node.value), [note, 'My original']);
  assert.equal(ui.nodes('fieldset')[0].disabled, false);
  assert.equal(ui.calls.length, 2);
  ui.click('Reconsider');
  await rendered();
  assert.ok(ui.texts().includes('Loaded cached revision.'));
  assert.equal(ui.nodes('textarea')[0].value, 'My original');
  assert.deepEqual(ui.calls.slice(1), Array(2).fill(post('reconsider', { insightId, context: note })));
  assert.deepEqual(ui.copied, []);
});

test('after a revision failure the founder can still approve the edited original', async (t) => {
  const ui = await openReview(t, original, failed(503, 'Offline'), { insight: approved });
  ui.edit('Reviewed original');
  ui.click(disagree);
  ui.edit(note);
  ui.click('Reconsider');
  await rendered();
  ui.confirm();
  ui.click('Approve and Copy');
  await rendered();
  assert.deepEqual(ui.calls, [getSaved, post('reconsider', { insightId, context: note }),
    post('decision', { insightId, decision: 'approved', version: 'original', email: 'Reviewed original' })]);
  assert.deepEqual(ui.copied, [approved.finalEmail]);
  assert.equal(ui.button('Reconsider'), undefined);
});

test('a conflicting note reloads the saved comparison, keeps edits and renders untrusted text literally', async (t) => {
  const winner = structuredClone(revised);
  const unsafe = '<img src=x onerror=alert(1)>';
  winner.revision.context = unsafe;
  winner.revision.trace.diagnosis.evidence[0] = { page: 4, quote: unsafe, verified: false };
  const ui = await openReview(t, original, failed(409, 'Revision already exists.'), { insight: winner });
  ui.edit('My edit');
  ui.click(disagree);
  ui.edit(note);
  ui.click('Reconsider');
  await rendered();
  assert.deepEqual(ui.calls, [getSaved, post('reconsider', { insightId, context: note }), getSaved]);
  assert.equal(ui.nodes('textarea')[0].value, 'My edit');
  assert.ok(ui.texts().includes(unsafe));
  assert.ok(ui.texts().includes('⚠ Not found in slide text'));
  assert.equal(ui.nodes('img').length, 0);
  assert.equal(ui.nodes('q').length, 3);
  assert.ok(!ui.nodes('q').some((node) => node.textContent === unsafe));
  assert.equal(ui.button(disagree), undefined);
  assert.deepEqual(ui.copied, []);
});

for (const version of ['original', 'revised']) {
  test('edited ' + version + ' warns about tracking language before approval', async (t) => {
    const ui = await openReview(t, revised);
    const index = version === 'original' ? 0 : 1;
    ui.choose(version);
    const check = ui.input('checkbox');
    const approve = ui.button('Approve and Copy');
    const warning = 'Remove references to reading activity or slide numbers before approving.';
    for (const email of [
      'I noticed the market sizing question.', "I've noticed interest.", 'WE’VE   NOTICED interest.',
      'We noticed the estimate.', 'The idea held your attention.', 'Our rollout held attention.',
    ]) {
      ui.edit(email, index);
      assert.ok(ui.texts().includes(warning), email);
      assert.equal(check.disabled, true);
      assert.equal(approve.disabled, true);
      ui.click('Approve and Copy');
    }
    assert.deepEqual(ui.calls, [getSaved]);
    assert.deepEqual(ui.copied, []);
    ui.edit('Would a breakdown of our market estimate help?', index);
    assert.ok(!ui.texts().includes(warning));
    assert.equal(check.disabled, false);
    assert.equal(approve.disabled, true);
    ui.confirm();
    assert.equal(approve.disabled, false);
  });

  test('choosing ' + version + ' requires a fresh review and preserves both traces on locked reload', async (t) => {
    const locked = { ...revised, status: 'approved', selectedVersion: version,
      finalEmail: 'Persisted ' + version, decidedAt: revised.revision.createdAt + 2000 };
    const ui = await openReview(t, revised, { insight: revised }, { insight: locked }, { insight: locked });
    assert.equal(ui.button(disagree), undefined);
    assert.equal(ui.button('Approve and Copy').disabled, true);
    ui.edit('Original edit', 0);
    ui.edit('Revised edit', 1);
    ui.choose(version === 'original' ? 'revised' : 'original');
    ui.confirm();
    assert.equal(ui.button('Approve and Copy').disabled, false);
    ui.choose(version);
    assert.ok(ui.texts().some((text) => text.includes('I checked that the ' + version + ' email')));
    assert.equal(ui.input('checkbox').checked, false);
    assert.equal(ui.button('Approve and Copy').disabled, true);
    ui.toggle(false);
    ui.toggle(true);
    await rendered();
    assert.deepEqual(ui.nodes('textarea').map((node) => node.value), ['Original edit', 'Revised edit']);
    ui.confirm();
    ui.click('Approve and Copy');
    await rendered();
    assert.deepEqual(ui.calls, [getSaved, getSaved, post('decision', {
      insightId, decision: 'approved', version, email: version === 'original' ? 'Original edit' : 'Revised edit',
    })]);
    assert.deepEqual(ui.copied, [locked.finalEmail]);
    ui.toggle(false);
    ui.toggle(true);
    await rendered();
    assert.ok(ui.texts().includes('Approved version · ' + version));
    assert.ok(ui.texts().includes(original.trace.proposedAction.email));
    assert.ok(ui.texts().includes(revised.revision.trace.proposedAction.email));
    assert.equal(ui.nodes('textarea')[0].value, locked.finalEmail);
    assert.equal(ui.nodes('textarea')[0].readOnly, true);
    assert.equal(ui.input('radio'), undefined);
    assert.equal(ui.button('Approve and Copy'), undefined);
    assert.equal(ui.button('Reject'), undefined);
    assert.equal(ui.button(disagree), undefined);
    assert.deepEqual(ui.copied, [locked.finalEmail]);
  });
}

test('a flagged revision needs clean edits and a new topic check while the original stays usable', async (t) => {
  const flagged = structuredClone(revised);
  flagged.revision.trace.proposedAction.creepy_flag = true;
  const ui = await openReview(t, flagged);
  ui.choose('revised');
  assert.equal(ui.input('checkbox').disabled, true);
  ui.choose('original');
  assert.equal(ui.input('checkbox').disabled, false);
  ui.choose('revised');
  ui.edit('Topic only', 1);
  ui.confirm();
  assert.equal(ui.button('Approve and Copy').disabled, false);
  ui.edit('I saw you read through the deck.', 1);
  assert.equal(ui.input('checkbox').checked, false);
  assert.equal(ui.button('Approve and Copy').disabled, true);
  assert.deepEqual(ui.calls, [getSaved]);
});

test('Reject locks both versions without a selection or clipboard write', async (t) => {
  const locked = { ...revised, status: 'rejected', decidedAt: revised.revision.createdAt + 1000 };
  const ui = await openReview(t, revised, { insight: locked }, { insight: locked });
  ui.click('Reject');
  await rendered();
  ui.toggle(false);
  ui.toggle(true);
  await rendered();
  assert.deepEqual(ui.calls, [getSaved, post('decision', { insightId, decision: 'rejected' }), getSaved]);
  assert.ok(ui.texts().includes('Rejected. This decision is locked.'));
  assert.ok(ui.texts().includes(original.trace.diagnosis.rationale));
  assert.ok(ui.texts().includes(revised.revision.trace.diagnosis.rationale));
  assert.equal(ui.button('Copy again'), undefined);
  assert.equal(ui.button('Reject'), undefined);
  assert.equal(ui.button(disagree), undefined);
  assert.equal(ui.nodes('textarea').length, 0);
  assert.equal(ui.writeText.mock.callCount(), 0);
});

test('client rejects invalid context before fetch and mismatched or malformed revisions on return', async () => {
  const { client, calls } = setup({ insight: revised, cached: true }, { insight: { ...revised, revision: {} } });
  for (const value of ['   ', 'x'.repeat(501)]) {
    await assert.rejects(client.reconsider(readingId, insightId, value), { status: 400 });
  }
  assert.equal(calls.length, 0);
  await assert.rejects(client.reconsider(readingId, insightId, 'Different note'), AgentApiError);
  await assert.rejects(client.getInsight(readingId), AgentApiError);
});
