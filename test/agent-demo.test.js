import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createAgentClient } from '../public/agent-client.js';
import { createApp } from '../src/app.ts';
import { claimDemo } from '../src/agent/demo/claim.ts';
import { extractSlides } from '../src/agent/pdf.ts';
import { readTelemetry } from '../src/agent/telemetry.ts';
import { HttpError } from '../src/http.ts';
import { digest, secret, validSecret } from '../src/owner.ts';
import { reportRoute } from '../src/reports.ts';
import { openStore } from '../src/store.ts';

const unclaimed = 'agent-demo-unclaimed-v1';
const endpoint = 'http://localhost:3000/api/agent/demo/claim';

function enableDemo(t) {
  const previous = { NODE_ENV: process.env.NODE_ENV, AGENT_DEMO: process.env.AGENT_DEMO };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.NODE_ENV = 'development';
  process.env.AGENT_DEMO = '1';
}

function setup(t) {
  enableDemo(t);
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  // Exercise the original six-column table without any agent tables or migrations.
  db.exec(`CREATE TABLE decks (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL,
    pages INTEGER NOT NULL, pdf BLOB NOT NULL, created_at INTEGER NOT NULL
  )`);
  const insert = db.prepare("INSERT INTO decks VALUES (?, ?, 'Pitch', 1, X'504446', 1)");
  const demoId = secret();
  const realId = secret();
  const realToken = secret();
  insert.run(demoId, unclaimed);
  insert.run(realId, digest(realToken));
  const owner = (id) => db.prepare('SELECT owner FROM decks WHERE id = ?').get(id).owner;
  const snapshot = () => db.prepare('SELECT * FROM decks ORDER BY id').all();
  return { db, demoId, realId, realToken, owner, snapshot };
}

function context(db, options = {}) {
  const req = Readable.from([Buffer.from(options.body ?? '{}')]);
  req.method = options.method ?? 'POST';
  req.socket = { remoteAddress: '127.0.0.1', ...options.socket };
  req.headers = { host: 'localhost:3000', 'content-type': 'application/json', ...options.headers };
  const res = {
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    writeHead(status, headers) { this.status = status; this.headers = { ...this.headers, ...headers }; },
    end(body) { this.body = JSON.parse(body); },
  };
  const url = new URL(endpoint + (options.suffix ?? ''));
  return { req, res, db, url, path: ['agent', 'demo', 'claim'], config: { secureCookies: options.secure ?? false } };
}

async function denied(store, options, status = 404) {
  const before = store.snapshot();
  const request = context(store.db, options);
  await assert.rejects(claimDemo(request), (error) => error instanceof HttpError && error.status === status);
  assert.deepEqual(store.snapshot(), before);
  assert.equal(request.res.headers['set-cookie'], undefined);
  assert.equal(request.res.body, undefined);
}

test('a local claim uses the existing owner and preserves every other deck and field', async (t) => {
  const store = setup(t);
  const { db, demoId, realId, realToken } = store;
  const expected = store.snapshot();
  expected.find((row) => row.id === demoId).owner = digest(realToken);
  const request = context(db, {
    headers: { host: '127.0.0.1:3000', cookie: 'other=1; pitchmorgue_owner=' + realToken },
    socket: { remoteAddress: '::ffff:127.0.0.1' },
  });
  await claimDemo(request);
  assert.equal(request.res.status, 200);
  assert.deepEqual(request.res.body, { deckId: demoId });
  assert.equal(request.res.headers['set-cookie'], undefined);
  assert.equal(store.owner(realId), digest(realToken));
  assert.deepEqual(store.snapshot(), expected);
  await denied(store, { headers: { cookie: 'pitchmorgue_owner=' + realToken } });
  await denied(store, {});
});

test('a new IPv6 workspace receives a secure owner cookie and only its digest is stored', async (t) => {
  const store = setup(t);
  const request = context(store.db, {
    socket: { remoteAddress: '::1' }, headers: { host: '[::1]:3000' }, secure: true,
  });
  await claimDemo(request);
  const cookie = request.res.headers['set-cookie'];
  assert.match(cookie, /^pitchmorgue_owner=[\w-]{32};/);
  assert.match(cookie, /; HttpOnly; SameSite=Strict;/);
  assert.match(cookie, /; Secure$/);
  assert.equal(store.owner(store.demoId), digest(cookie.split(';')[0].split('=')[1]));
  assert.deepEqual(request.res.body, { deckId: store.demoId });
});

test('both explicit development gates and POST are required', async (t) => {
  const store = setup(t);
  delete process.env.NODE_ENV;
  await denied(store, {});
  process.env.NODE_ENV = 'production';
  await denied(store, {});
  process.env.NODE_ENV = 'development';
  delete process.env.AGENT_DEMO;
  await denied(store, {});
  for (const value of ['0', 'true']) {
    process.env.AGENT_DEMO = value;
    await denied(store, {});
  }
  process.env.AGENT_DEMO = '1';
  for (const method of ['GET', 'PUT', 'PATCH', 'DELETE', 'HEAD']) await denied(store, { method });
});

test('remote sockets cannot claim via local Host or forwarded headers', async (t) => {
  const store = setup(t);
  for (const remoteAddress of [undefined, '192.0.2.10', '::ffff:192.0.2.10', '2001:db8::1', '127.0.0.1.example']) {
    await denied(store, { socket: { remoteAddress }, headers: { 'x-forwarded-for': '127.0.0.1' } });
  }
});

test('a loopback socket still requires a local Host with valid authority syntax', async (t) => {
  const store = setup(t);
  for (const host of [undefined, 'example.org', 'localhost.example', 'localhost@evil.test', '127.0.0.1/path',
    '192.0.2.10:3000', '[2001:db8::1]', '[127.0.0.1]', 'localhost:0', 'localhost:65536', 'localhost:abc', 'localhost,evil.test']) {
    await denied(store, { headers: { host, 'x-forwarded-host': 'localhost' } });
  }
});

test('only an empty JSON object is accepted, including when a supplied ID matches the demo', async (t) => {
  const store = setup(t);
  for (const body of [{ deckId: store.realId }, { deckId: store.demoId }, { owner: digest(secret()) }, { other: 1 }, [], null]) {
    await denied(store, { body: JSON.stringify(body) }, 400);
  }
  await denied(store, { body: '{' }, 400);
  await denied(store, { suffix: '/' + store.realId });
  await denied(store, { suffix: '?deckId=' + store.realId }, 400);
  await denied(store, { suffix: '?owner=other' }, 400);
  await denied(store, { headers: { 'content-type': 'text/plain' } }, 415);
  await denied(store, { body: ' '.repeat(16385) }, 413);
});

test('missing or ambiguous unclaimed decks fail without transferring ownership', async (t) => {
  const store = setup(t);
  store.db.prepare("INSERT INTO decks VALUES (?, ?, 'Second', 1, X'00', 2)").run(secret(), unclaimed);
  await denied(store, {});
  store.db.prepare('DELETE FROM decks WHERE owner = ?').run(unclaimed);
  await denied(store, {});
});

test('two competing requests yield one owner and one unavailable result', async (t) => {
  const store = setup(t);
  const requests = [context(store.db), context(store.db)];
  const results = await Promise.allSettled(requests.map(claimDemo));
  const winners = results.filter((result) => result.status === 'fulfilled');
  assert.equal(winners.length, 1);
  const loser = results.findIndex((result) => result.status === 'rejected');
  assert.equal(results[loser].reason.status, 404);
  assert.equal(requests[loser].res.headers['set-cookie'], undefined);
  const winner = requests[1 - loser].res;
  assert.deepEqual(winner.body, { deckId: store.demoId });
  const cookie = winner.headers['set-cookie'];
  assert.doesNotMatch(cookie, /; Secure/);
  assert.equal(store.owner(store.demoId), digest(cookie.split(';')[0].split('=')[1]));
  assert.equal(store.owner(store.realId), digest(store.realToken));
});

const runNode = promisify(execFile);
const seedScript = fileURLToPath(new URL('../scripts/agent/seed.ts', import.meta.url));

async function demoDirectory(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'pitchmorgue-seed-'));
  const dataDir = join(cwd, 'data', 'demo');
  const env = { ...process.env };
  for (const key of ['NODE_ENV', 'AGENT_DEMO', 'PITCHMORGUE_DATA_DIR', 'PORT']) delete env[key];
  await writeFile(join(cwd, '.env'), 'NODE_ENV=development\nAGENT_DEMO=1\nPITCHMORGUE_DATA_DIR=data/demo\n');
  let db;
  t.after(async () => {
    db?.close();
    await rm(cwd, { recursive: true, force: true });
  });
  return {
    cwd,
    dataDir,
    open() {
      db ??= openStore(dataDir);
      return db;
    },
    seed(overrides = {}) {
      return runNode(process.execPath, ['--env-file=.env', '--experimental-strip-types', seedScript],
        { cwd, env: { ...env, ...overrides } });
    },
  };
}

test('the seed CLI requires both development gates and an isolated database below data/', async (t) => {
  const demo = await demoDirectory(t);
  for (const options of [{ NODE_ENV: 'production' }, { AGENT_DEMO: '0' }]) {
    await assert.rejects(demo.seed(options), /requires NODE_ENV=development and AGENT_DEMO=1/);
  }
  for (const dir of ['', 'data', 'data/../outside', 'data-other/demo']) {
    await assert.rejects(demo.seed({ PITCHMORGUE_DATA_DIR: dir }), /isolated directory under data/);
  }
  assert.deepEqual(await readdir(demo.cwd), ['.env']);
  const primary = openStore(join(demo.cwd, 'data'));
  primary.close();
  await symlink(join(demo.cwd, 'data'), demo.dataDir, 'junction');
  await assert.rejects(demo.seed(), /without linked paths/);
});

test('the seeded PDF has ten selectable slides and stays uncached until analysis', async (t) => {
  const demo = await demoDirectory(t);
  await demo.seed();
  const db = demo.open();
  const deck = db.prepare('SELECT * FROM decks').get();
  assert.equal(deck.owner, unclaimed);
  assert.ok(validSecret(deck.id));
  assert.equal(deck.title, 'Northstar Pantry');
  assert.equal(deck.pages, 10);
  const pages = await extractSlides(deck.pdf);
  const excerpts = [
    'Northstar Pantry', 'Independent grocer waste', 'Demand forecasting for independent grocers',
    'Market size 12,000 independent grocers Initial focus: regional chains', 'Subscription pricing',
    'Unit economics Gross margin 68% CAC payback 8 months', 'Pilot results', 'Distribution', 'Team',
    'The ask Raising $1.5M to expand pilots',
  ];
  assert.equal(pages.length, excerpts.length);
  excerpts.forEach((text, index) => assert.ok(pages[index].includes(text), 'Slide ' + (index + 1)));
  assert.equal(db.prepare('SELECT 1 FROM agent_slides').get(), undefined);
  assert.equal(db.prepare('SELECT 1 FROM agent_insights').get(), undefined);
});

test('claiming the seed reproduces the fixture sessions, priorities and per-slide dwell', async (t) => {
  enableDemo(t);
  const demo = await demoDirectory(t);
  await demo.seed();
  const db = demo.open();
  const fixture = JSON.parse(await readFile(new URL('../docs/agent/fixtures/sessions.sample.json', import.meta.url), 'utf8'));
  const token = secret();
  const headers = { cookie: 'pitchmorgue_owner=' + token };
  const claim = context(db, { headers });
  await claimDemo(claim);
  const { deckId } = claim.res.body;
  const report = context(db, { method: 'GET', headers });
  await reportRoute({ ...report, path: ['decks', deckId, 'report'] });
  const { sessions, priorities, summary } = report.res.body;
  assert.deepEqual(summary, { opens: 4, readers: 3, reopens: 1, averageDepth: 74, completed: 2 });
  assert.equal(sessions.length, 4);
  const shift = sessions[0].startedAt - fixture.sessions[0].startedAt;
  const fixtureIds = new Map();
  const times = [
    [1000, 0, 0, 0, 0, 33000, 0, 0, 0, 21000],
    [1200, 800, 900, 1100, 1000, 0, 0, 0, 0, 0],
    [4000, 6000, 7000, 45000, 0, 0, 0, 0, 0, 0],
    [4000, 7000, 8000, 10000, 9000, 140000, 12000, 6000, 5000, 18000],
  ];
  for (const [index, session] of sessions.entries()) {
    const expected = fixture.sessions[index];
    assert.ok(validSecret(session.id));
    assert.notEqual(session.id, expected.id);
    fixtureIds.set(session.id, expected.id);
    assert.deepEqual(session, { ...expected, id: session.id, startedAt: expected.startedAt + shift });
    const reading = db.prepare('SELECT updated_at, visitor FROM readings WHERE id = ?').get(session.id);
    assert.equal(reading.updated_at, session.startedAt + expected.activeMs);
    assert.ok(reading.updated_at < Date.now());
    assert.match(reading.visitor, /^[0-9a-f]{64}$/);
    const telemetry = await readTelemetry(db, digest(token), deckId, session.id, 10);
    assert.deepEqual(telemetry.times, times[index]);
    assert.equal(telemetry.reachedAsk, Number(times[index][9] > 0));
  }
  assert.deepEqual(priorities.map(({ readingId, reason }) =>
    ({ readingId: fixtureIds.get(readingId), reason })), fixture.priorities);
  assert.equal(db.prepare('SELECT 1 FROM attention WHERE milliseconds <= 0').get(), undefined);
  const links = db.prepare('SELECT * FROM links WHERE deck_id = ? ORDER BY label').all(deckId);
  assert.deepEqual(links.map((link) => [link.label, link.recipient_name, link.recipient_firm]), [
    ['Angel', 'Mira', null], ['Partner', 'Dev', 'Orchard Fund'], ['Seed VC', 'Kai', 'Spruce Ventures'],
  ]);
  assert.ok(links.every((link) => validSecret(link.token)));
});

test('a second pending seed fails, while a later seed preserves the claimed deck and default store', async (t) => {
  enableDemo(t);
  const demo = await demoDirectory(t);
  const primary = openStore(join(demo.cwd, 'data'));
  const realId = secret();
  const realOwner = digest(secret());
  primary.prepare("INSERT INTO decks VALUES (?, ?, 'Existing', 1, X'00', 1)").run(realId, realOwner);
  primary.close();
  await demo.seed();
  const db = demo.open();
  const pending = db.prepare('SELECT * FROM decks').all();
  await assert.rejects(demo.seed(), /unclaimed demo already exists/);
  assert.deepEqual(db.prepare('SELECT * FROM decks').all(), pending);
  const claim = context(db);
  await claimDemo(claim);
  const claimed = db.prepare('SELECT * FROM decks').get();
  await demo.seed();
  const decks = db.prepare('SELECT * FROM decks ORDER BY rowid').all();
  assert.equal(decks.length, 2);
  assert.deepEqual(decks[0], claimed);
  assert.notEqual(decks[1].id, claimed.id);
  assert.equal(decks[1].owner, unclaimed);
  const original = openStore(join(demo.cwd, 'data'));
  try {
    const rows = original.prepare('SELECT id, owner FROM decks').all();
    assert.deepEqual(rows.map(({ id, owner }) => [id, owner]), [[realId, realOwner]]);
  } finally {
    original.close();
  }
});

test('a failed reading insert rolls back the entire seed and permits a clean retry', async (t) => {
  const demo = await demoDirectory(t);
  const db = demo.open();
  db.exec(`CREATE TRIGGER fail_second_reading BEFORE INSERT ON readings
    WHEN EXISTS (SELECT 1 FROM readings)
    BEGIN SELECT RAISE(ABORT, 'synthetic reading failure'); END`);
  await assert.rejects(demo.seed(), /synthetic reading failure/);
  for (const table of ['decks', 'links', 'readings', 'attention']) {
    assert.equal(db.prepare('SELECT 1 FROM ' + table).get(), undefined, table);
  }
  db.exec('DROP TRIGGER fail_second_reading');
  await demo.seed();
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM readings').get().count, 4);
});

// Test replies contain model fields only. The real pipeline must extract the
// seeded PDF, compute observations, verify quotes and scan the drafts itself.
function rehearsalReply(input, fixture) {
  if (!input.telemetry) {
    if (input.dropOffPage === 4) {
      const { pages, hypothesis } = fixture.trace.plan;
      return { pages, hypothesis };
    }
    return { pages: [6, 10], hypothesis: 'The unit economics may prompt a question.' };
  }
  if (input.telemetry.dropOffPage === 4) {
    const { diagnosis, proposedAction } = input.context ? fixture.revision.trace : fixture.trace;
    const evidence = diagnosis.evidence.map(({ page, quote }) => ({ page, quote }));
    return {
      diagnosis: { ...diagnosis, evidence },
      proposedAction: { email: proposedAction.email, slideFix: proposedAction.slideFix },
    };
  }
  const returning = input.telemetry.reopened === 1;
  return {
    diagnosis: {
      intent: 'diligence', confidence: 0.5,
      rationale: returning ? 'The link was opened again with time on unit economics and the ask.'
        : 'The longest recorded time was on unit economics.',
      alternative: 'The reader might have been interrupted.',
      evidence: [{ page: 6, quote: returning ? 'Gross margin 68%' : 'CAC payback 8 months' }],
    },
    proposedAction: { slideFix: null, email: 'Would a breakdown of the unit economics help?' },
  };
}

test('a claimed demo supports ranked owner review, one revision, cached reads and locked decisions', async (t) => {
  enableDemo(t);
  const demo = await demoDirectory(t);
  await demo.seed();
  const fixture = JSON.parse(await readFile(new URL('../docs/agent/fixtures/revised.sample.json', import.meta.url), 'utf8'));
  const settings = {
    LLM_PROVIDER: 'ollama', LLM_MODEL: fixture.trace.model, LLM_FALLBACK: '',
    OLLAMA_BASE_URL: 'http://127.0.0.1:11434', AGENT_MOCK: '1',
  };
  for (const [name, value] of Object.entries(settings)) {
    const previous = process.env[name];
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
    process.env[name] = value;
  }
  const request = globalThis.fetch;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, settings.OLLAMA_BASE_URL + '/v1/chat/completions');
    const input = JSON.parse(JSON.parse(options.body).messages[1].content);
    calls.push(input);
    const content = JSON.stringify(rehearsalReply(input, fixture));
    return Response.json({ choices: [{ message: { content } }] });
  });

  const app = createApp({ dataDir: demo.dataDir, secureCookies: false });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  try {
    const origin = 'http://127.0.0.1:' + app.address().port;
    const claim = () => request(origin + '/api/agent/demo/claim', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    const response = await claim();
    assert.equal(response.status, 200);
    const { deckId } = await response.json();
    const cookie = response.headers.get('set-cookie').split(';')[0];
    assert.equal((await claim()).status, 404);
    process.env.AGENT_DEMO = '0';
    const client = createAgentClient(deckId, (path, options) =>
      request(origin + path, { ...options, headers: { ...options.headers, cookie } }));
    const ranked = async () => {
      const { sessions, priorities } = await client.getReport();
      return priorities.map(({ readingId }) => sessions.find((entry) => entry.id === readingId));
    };
    const visits = await ranked();
    assert.deepEqual(visits.map((visit) => visit.label), ['Partner', 'Seed VC', 'Angel']);
    const [partner, seed, angel] = visits;
    assert.equal(partner.reopened, 1);
    const results = [];
    for (const visit of visits) {
      const before = calls.length;
      assert.equal((await client.getInsight(visit.id)).insight, null);
      assert.equal(calls.length, before);
      const { insight, cached } = await client.analyze(visit.id, 10);
      assert.equal(cached, false);
      assert.equal(calls.length, before + 2);
      const { telemetry, diagnosis } = insight.trace;
      assert.equal(telemetry.activeMs, visit.activeMs);
      assert.equal(telemetry.askPage, 10);
      assert.ok(diagnosis.evidence.length && diagnosis.evidence.every((item) => item.verified));
      assert.deepEqual(await client.analyze(visit.id, 10), { insight, cached: true });
      assert.equal(calls.length, before + 2);
      results.push(insight);
    }
    const [, sustained, original] = results;
    const { context: note } = fixture.revision;
    const { insight, cached } = await client.reconsider(angel.id, original.id, note);
    assert.equal(cached, false);
    assert.deepEqual(insight.trace, original.trace);
    const revision = insight.revision.trace;
    for (const key of ['telemetry', 'plan', 'slides']) assert.deepEqual(revision[key], original.trace[key]);
    assert.ok(revision.diagnosis.evidence.length && revision.diagnosis.evidence.every((item) => item.verified));
    assert.deepEqual(await client.reconsider(angel.id, original.id, note), { insight, cached: true });
    assert.equal(calls.length, 7);
    assert.equal(calls.at(-1).context, note);

    const email = 'Hi Mira, would a breakdown of the market estimate help?';
    await client.decide(angel.id, { insightId: original.id, decision: 'approved', version: 'revised', email });
    assert.deepEqual(await ranked(), [partner, seed]);
    await client.decide(seed.id, { insightId: sustained.id, decision: 'rejected' });
    assert.deepEqual(await ranked(), [partner]);
    const saved = (await client.getInsight(angel.id)).insight;
    assert.equal(saved.selectedVersion, 'revised');
    assert.equal(saved.finalEmail, email);
    assert.deepEqual(saved.revision, insight.revision);
    assert.equal((await client.getInsight(seed.id)).insight.status, 'rejected');
    await assert.rejects(client.decide(angel.id, { insightId: original.id, decision: 'rejected' }), { status: 409 });
    assert.equal(calls.length, 7);
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});
