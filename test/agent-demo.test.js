import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import test from 'node:test';
import { claimDemo } from '../src/agent/demo/claim.ts';
import { HttpError } from '../src/http.ts';
import { digest, secret } from '../src/owner.ts';

const unclaimed = 'agent-demo-unclaimed-v1';
const endpoint = 'http://localhost:3000/api/agent/demo/claim';

function setup(t) {
  const previous = { NODE_ENV: process.env.NODE_ENV, AGENT_DEMO: process.env.AGENT_DEMO };
  const db = new DatabaseSync(':memory:');
  t.after(() => {
    db.close();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.NODE_ENV = 'development';
  process.env.AGENT_DEMO = '1';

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
