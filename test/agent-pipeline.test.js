import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { HttpError } from '../src/http.ts';
import { reconsiderAnalysis, runAnalysis } from '../src/agent/pipeline.ts';
import { hasTrackingLanguage, validateApprovalEmail } from '../src/agent/verify.ts';

async function fixture(name) {
  return JSON.parse(await readFile(new URL('../docs/agent/fixtures/' + name + '.sample.json', import.meta.url)));
}

const { trace } = await fixture('insight');
const { revision } = await fixture('revised');
const { telemetry } = trace;
const recipient = { recipientName: 'Mira', recipientFirm: null };
const bodies = Array(telemetry.pages).fill('Unselected page');
for (const { page, excerpt } of trace.slides) bodies[page - 1] = excerpt;
const plan = { pages: trace.plan.pages, hypothesis: trace.plan.hypothesis };

function draft(source = trace) {
  const { diagnosis, proposedAction } = structuredClone(source);
  for (const quote of diagnosis.evidence) delete quote.verified;
  delete proposedAction.creepy_flag;
  return { diagnosis, proposedAction };
}

function scripted(...replies) {
  const calls = [];
  return {
    model: trace.model, providerOrder: ['gemini', 'ollama'], calls,
    async complete(messages) {
      calls.push(messages);
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      assert.notEqual(reply, undefined, 'Unexpected extra model call');
      return {
        content: typeof reply === 'string' ? reply : JSON.stringify(reply),
        model: trace.model, provider: replies.length ? 'gemini' : 'ollama',
      };
    },
  };
}

test('PLAN sees numeric facts only, ACT sees selected excerpts and returns the fixture trace', async () => {
  const client = scripted(plan, draft());
  const result = await runAnalysis(client, { ...telemetry, id: 'private-id' }, bodies, { ...recipient, label: 'private-id' });
  assert.deepEqual(result, trace);
  assert.equal(client.calls.length, 2);
  const [planning, acting] = client.calls;
  for (const messages of client.calls) {
    assert.deepEqual(messages.map((m) => m.role), ['system', 'user']);
    assert.doesNotMatch(JSON.stringify(messages), /private-id|Unselected page/);
  }
  assert.deepEqual(JSON.parse(planning[1].content), telemetry);
  assert.deepEqual(JSON.parse(acting[1].content), { telemetry, plan: trace.plan, slides: trace.slides, recipient });
});

test('ACT examples respect the saved fix page and omit unavailable evidence and server-only flags', async () => {
  for (const complete of [false, true]) {
    const facts = complete ? { ...telemetry, furthest: 10, dropOffPage: null } : telemetry;
    const action = draft();
    if (complete) {
      action.proposedAction.slideFix = null;
      action.diagnosis.evidence = [];
    }
    const client = scripted(plan, action, complete ? action : draft(revision.trace));
    const pages = complete ? Array(10).fill('') : bodies;
    const original = await runAnalysis(client, facts, pages, recipient);
    await reconsiderAnalysis(client, original, pages, recipient, revision.context);
    for (const [system] of client.calls.slice(1)) {
      if (complete) {
        assert.match(system.content, /slideFix to JSON null/);
        assert.doesNotMatch(system.content, /For slideFix\.text/);
      }
      const example = JSON.parse(system.content.split('\n').find((line) => line.startsWith('{')));
      assert.deepEqual(example.proposedAction.slideFix, complete ? null : { page: 4, text: 'Explain ...' });
      assert.deepEqual(example.diagnosis.evidence, complete ? [] : [{ page: 4, quote: '...' }]);
      assert.equal(Object.hasOwn(example.proposedAction, 'creepy_flag'), false);
    }
  }
});

test('a plan missing the edit target falls back to inspecting that slide before offering advice', async () => {
  const client = scripted({ ...plan, pages: [3, 10] }, draft());
  const result = await runAnalysis(client, telemetry, bodies, recipient);
  assert.equal(result.plan.source, 'fallback');
  const input = JSON.parse(client.calls[1][1].content);
  assert.equal(input.slides.find((slide) => slide.page === 4).excerpt, bodies[3]);
  assert.equal(client.calls.length, 2);
});

test('a blank edit target gets structural instructions even when another slide has text', async () => {
  const pages = [...bodies];
  pages[3] = '';
  const action = draft();
  action.diagnosis.evidence = [];
  action.proposedAction.slideFix.text = 'Put a short headline above the supporting detail.';
  const client = scripted(plan, action);
  const original = await runAnalysis(client, telemetry, pages, recipient);
  assert.equal(original.telemetryOnly, false);
  assert.match(client.calls[1][0].content, /suggest a structural change/);
  assert.doesNotMatch(client.calls[1][0].content, /request a source/);
});

test('PLAN failures choose three positive dwell times with stable ties, then unique drop-off and ask', async () => {
  const facts = { ...telemetry, times: [10, 20, 20, 0, 10, 0, 0, 0, 0, 0], activeMs: 60, furthest: 6, dropOffPage: 6 };
  const action = draft();
  action.diagnosis.evidence = [];
  action.proposedAction.slideFix.page = 6;
  for (const invalid of [
    new HttpError(503, 'unavailable'), 'bad json', { ...plan, extra: true }, { ...plan, hypothesis: '' },
    { ...plan, hypothesis: 'x'.repeat(241) },
    ...[[], [1, 1], [0], [11], [1.5], ['2'], [1, 2, 3, 4, 5, 6]].map((pages) => ({ ...plan, pages })),
  ]) {
    const client = scripted(invalid, action);
    const result = await runAnalysis(client, facts, bodies, recipient);
    assert.deepEqual(result.plan.pages, [2, 3, 1, 6, 10]);
    assert.equal(result.plan.source, 'fallback');
    assert.equal(client.calls.length, 2);
  }
  const duplicate = await runAnalysis(scripted('{}', draft()), { ...telemetry, askPage: 3 }, bodies, recipient);
  assert.deepEqual(duplicate.plan.pages, [4, 3, 2]);
  const empty = { ...telemetry, times: Array(10).fill(0), activeMs: 0, askPage: null, reachedAsk: null,
    furthest: 10, dropOffPage: null };
  action.proposedAction.slideFix = null;
  const last = await runAnalysis(scripted('{}', action), empty, bodies, recipient);
  assert.deepEqual(last.plan.pages, [10]);
  assert.equal(last.proposedAction.slideFix, null);
  action.proposedAction.slideFix = { page: 10, text: 'Unneeded edit' };
  await assert.rejects(runAnalysis(scripted(plan, action), empty, bodies, recipient), { status: 502 });
});

test('ACT gets at most 600 characters per page, verification uses the entire cited page only', async () => {
  const pages = [...bodies];
  pages[3] = 'x'.repeat(600) + ' Market   SIZE\nestimate';
  pages[2] = '';
  const action = draft();
  action.diagnosis.evidence = [
    { page: 4, quote: 'market size   ESTIMATE' },
    { page: 3, quote: 'Market size estimate' },
    { page: 4, quote: 'unsupported' },
  ];
  const client = scripted(plan, action);
  const result = await runAnalysis(client, telemetry, pages, recipient);
  assert.equal(result.slides[0].excerpt, 'x'.repeat(600));
  assert.equal(result.slides[1].excerpt, '');
  assert.equal(result.telemetryOnly, false);
  assert.deepEqual(JSON.parse(client.calls[1][1].content).slides, result.slides);
  assert.deepEqual(result.diagnosis.evidence.map((item) => item.verified), [true, false, false]);
});

test('empty selected pages give a telemetry-only trace and never admit quotes', async () => {
  const pages = Array(10).fill('');
  const action = draft();
  action.diagnosis.evidence = [];
  action.proposedAction = {
    email: 'Would a short conversation be helpful?',
    slideFix: { page: 4, text: 'Use one headline and a short supporting example.' },
  };
  const result = await runAnalysis(scripted(plan, action), telemetry, pages, recipient);
  assert.equal(result.telemetryOnly, true);
  assert.deepEqual(result.diagnosis.evidence, []);
  pages[0] = 'An unselected page cannot support this analysis';
  await assert.rejects(runAnalysis(scripted(plan, draft()), telemetry, pages, recipient), { status: 502 });
});

test('slide advice keeps the actionable edit without speculative example inputs', async () => {
  const edit = 'Add a bullet under the market size explaining the assumptions behind the 12,000 independent grocers';
  for (const lead of ['such as', 'for example,', 'e.g.,']) {
    const action = draft(revision.trace);
    action.proposedAction.slideFix.text = edit + ', ' + lead + ' projected adoption rate.';
    const result = await reconsiderAnalysis(scripted(action), trace, bodies, recipient, revision.context);
    assert.deepEqual(result.proposedAction.slideFix, { page: 4, text: edit + '.' });
  }
});

test('a verified market quote cannot introduce an unsupported source or region in a slide fix', async () => {
  for (const term of ['U.S.', 'USDA']) {
    const action = draft();
    action.proposedAction.slideFix.text = 'Explain the ' + term + ' estimate.';
    await assert.rejects(runAnalysis(scripted(plan, action), telemetry, bodies, recipient), { status: 502 });
    const supported = [...bodies];
    supported[3] += ' ' + term + ' estimate';
    const result = await runAnalysis(scripted(plan, action), telemetry, supported, recipient);
    assert.deepEqual(result.proposedAction.slideFix, action.proposedAction.slideFix);
  }
});

test('malformed ACT replies fail safely with no repair call or model-supplied verification', async () => {
  const { diagnosis, proposedAction } = draft();
  const invalidDiagnoses = [
    { intent: 'unknown' }, { confidence: 1.01 }, { confidence: -1 }, { confidence: '0.9' },
    { rationale: ' ' }, { rationale: 'x'.repeat(601) }, { alternative: undefined },
    { alternative: diagnosis.rationale }, { alternative: 'x'.repeat(241) },
    { evidence: [{ page: 1, quote: 'Unselected page' }] }, { evidence: [{ page: 4, quote: '  ' }] },
    { evidence: [{ page: 4, quote: 'x'.repeat(241) }] }, { evidence: Array(6).fill(diagnosis.evidence[0]) },
    { evidence: [{ page: 4, quote: 'invented', verified: true }] },
  ];
  const invalidActions = [
    { email: '' }, { email: 'hello '.repeat(121) }, { email: '<b>Hi</b>' }, { creepy_flag: false },
    { slideFix: null }, { slideFix: { page: 3, text: 'Wrong page' } },
    { slideFix: { page: 4, text: 'x'.repeat(401) } },
  ];
  for (const reply of [
    'sensitive raw data', '[]', '{} {}', { ...draft(), telemetry: {} },
    ...invalidDiagnoses.map((change) => ({ diagnosis: { ...diagnosis, ...change }, proposedAction })),
    ...invalidActions.map((change) => ({ diagnosis, proposedAction: { ...proposedAction, ...change } })),
  ]) {
    const client = scripted(plan, reply);
    await assert.rejects(runAnalysis(client, telemetry, bodies, recipient), {
      status: 502, message: 'Invalid model output. Try again.',
    });
    assert.equal(client.calls.length, 2);
  }
  const unavailable = scripted(plan, new HttpError(503, 'Unavailable'));
  await assert.rejects(runAnalysis(unavailable, telemetry, bodies, recipient), { status: 503 });
  const idle = scripted();
  await assert.rejects(runAnalysis(idle, { ...telemetry, furthest: 0 }, bodies, recipient), { status: 422 });
  assert.equal(idle.calls.length, 0);
});

test('tracking warnings remain editable but approval requires a clean plain-text draft of at most 120 words', async () => {
  const action = draft();
  action.proposedAction.email = 'I noticed you spent time on slide 4.';
  const result = await runAnalysis(scripted(plan, action), telemetry, bodies, recipient);
  assert.equal(result.proposedAction.creepy_flag, true);
  for (const email of [
    action.proposedAction.email, 'You re-opened our deck', 'Our Analytics', 'The 3rd slide',
    'Slide #5', 'Slide four', 'You paused on pricing', 'You read\nthrough it', 'Your clicks', 'Time spent', '45 seconds',
    'Your views', 'I tracked your scrolling', 'You lingered', 'Dwell time',
    'I noticed the market-size slide', 'We’ve noticed interest', 'The market held your attention',
  ]) {
    assert.equal(hasTrackingLanguage(email), true, email);
    assert.throws(() => validateApprovalEmail(email), { status: 422 });
  }
  const safe = 'Would you be open to a short overview of market sizing?';
  assert.equal(validateApprovalEmail('  ' + safe + '\n'), safe);
  const limit = 'word\t'.repeat(120).trim();
  assert.equal(validateApprovalEmail(limit), limit);
  action.proposedAction.email = limit;
  const accepted = await runAnalysis(scripted(plan, action), telemetry, bodies, recipient);
  assert.equal(accepted.proposedAction.email, limit);
  for (const value of [null, ' ', 'x'.repeat(4001), limit + ' another', '**Hello**']) {
    assert.throws(() => validateApprovalEmail(value), { status: 422 });
  }
});

test('reconsideration uses one ACT with separate untrusted context and preserves original observations', async () => {
  const original = structuredClone(trace);
  const client = scripted(draft(revision.trace));
  const result = await reconsiderAnalysis(client, original, bodies, recipient, revision.context);
  assert.deepEqual(result, revision.trace);
  assert.deepEqual(original, trace);
  assert.equal(client.calls.length, 1);
  const [instructions, data] = client.calls[0];
  assert.ok(!instructions.content.includes(revision.context));
  assert.deepEqual(JSON.parse(data.content), {
    telemetry, plan: trace.plan, slides: trace.slides, recipient,
    originalDiagnosis: trace.diagnosis, context: revision.context,
  });
  const action = draft();
  action.diagnosis.evidence = [{ page: 4, quote: revision.context }];
  action.proposedAction.email = 'Hi Mira, would the calculation behind our market estimate help?';
  const challenged = await reconsiderAnalysis(scripted(action), original, bodies, recipient, revision.context);
  assert.equal(challenged.diagnosis.evidence[0].verified, false);
  action.proposedAction.email = 'Hi Mira,\n' + revision.context.toUpperCase().replaceAll(' ', '\n');
  await assert.rejects(reconsiderAnalysis(scripted(action), original, bodies, recipient, revision.context), { status: 502 });
  for (const context of [' ', 'x'.repeat(501)]) {
    await assert.rejects(reconsiderAnalysis(client, original, bodies, recipient, context), { status: 400 });
  }
  assert.equal(client.calls.length, 1);
});
