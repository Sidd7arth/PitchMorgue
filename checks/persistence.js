import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { put } from '@vercel/blob/client';
import { head, BlobNotFoundError } from '@vercel/blob';
import { connect, Postgres } from '../src/database.ts';
import { createHandler } from '../src/handler.ts';
import { digest, secret } from '../src/owner.ts';
import { openStore } from '../src/store.ts';
import { privateDocuments, documentBytes, checksum } from '../src/documents.ts';
import { deleteDocument } from '../src/uploads.ts';
import { migrate } from '../scripts/migrate.ts';
import { importSqlite } from '../scripts/import-sqlite.ts';
import { validatePdf } from '../src/pdf.ts';
import { MAX_UPLOAD_BYTES } from '../src/config.ts';

if (process.env.VERCEL_ENV === 'production' || !process.env.DATABASE_URL || !process.env.BLOB_READ_WRITE_TOKEN) {
  throw new Error('Use a dedicated test database and private store.');
}
const pool = connect(process.env.DATABASE_URL);
const storage = privateDocuments();
const db = new Postgres(pool, storage);
after(() => pool.end());

async function server(t) {
  const pool = connect(process.env.DATABASE_URL);
  const http = createServer(createHandler(new Postgres(pool, storage), { dataDir: '', secureCookies: true }));
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  t.after(async () => {
    http.close();
    await pool.end();
  });
  return (path, cookie, input, method = input ? 'POST' : 'GET') =>
    fetch('http://127.0.0.1:' + http.address().port + '/api/' + path, {
      method, headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: input ? JSON.stringify(input) : undefined,
    });
}

async function pdf(n) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < n; i++) doc.addPage().drawText('Fictional market research');
  return Buffer.from(await doc.save());
}

test('repeatable PostgreSQL schema, no PDF column', async () => {
  await migrate(pool);
  await migrate(pool);
  assert.equal((await pool.query("SELECT 1 FROM information_schema.columns WHERE table_name='decks' AND column_name='pdf'")).rowCount, 0);
});

test('invalid, oversized and over-page PDFs fail, boundary values pass', async () => {
  await assert.rejects(validatePdf(Buffer.from('invalid')), { status: 422 });
  await assert.rejects(validatePdf(Buffer.alloc(MAX_UPLOAD_BYTES + 1)), { status: 413 });
  await assert.rejects(validatePdf(await pdf(151)), { status: 422 });
  assert.equal((await validatePdf(await pdf(150))).pages, 150);
});

test('direct private upload, owner checks, separate pools, concurrent dwell, revoke and cleanup', async t => {
  const a = await server(t);
  const b = await server(t);
  const cookie = 'pitchmorgue_owner=' + secret();
  const other = 'pitchmorgue_owner=' + secret();
  const title = "Demo ' OR 1=1 --";
  const bytes = await pdf(2);
  const request = { size: bytes.length, type: 'application/pdf' };
  assert.equal((await a('decks/uploads', '', request)).status, 401);
  assert.equal((await a('decks/uploads', cookie, { ...request, size: MAX_UPLOAD_BYTES + 1 })).status, 413);
  assert.equal((await a('decks/uploads', cookie, { ...request, type: 'text/plain' })).status, 415);
  const response = await a('decks/uploads', cookie, request);
  assert.equal(response.status, 201);
  const ticket = await response.json();
  const blob = await put(ticket.key, bytes, { access: 'private', token: ticket.token, contentType: request.type });
  const anon = await fetch(blob.url, { redirect: 'manual' });
  await anon.body?.cancel();
  assert([401, 403, 404].includes(anon.status));
  const finish = { uploadId: ticket.id };
  const path = 'decks?title=' + encodeURIComponent(title);
  assert.equal((await b(path, other, finish)).status, 404);
  const saved = await b(path, cookie, finish);
  assert.equal(saved.status, 201);
  const deck = await saved.json();
  const address = 'decks/' + deck.id;
  t.after(async () => {
    if (await db.prepare('SELECT 1 FROM decks WHERE id=?').get(deck.id)) {
      await deleteDocument(db, digest(cookie.split('=')[1]), deck.id);
    }
  });
  assert.equal((await b(path, cookie, finish)).status, 404);
  assert.equal((await a(address, other)).status, 404);
  assert.equal((await (await a(address, cookie)).json()).title, title);
  const link = await (await b(address + '/links', cookie, { label: 'Angel' })).json();
  const share = 'read/' + link.token;
  const read = await a(share + '/pdf', '');
  assert.equal(read.status, 200);
  assert.equal(checksum(new Uint8Array(await read.arrayBuffer())), checksum(bytes));
  const { id } = await (await a(share + '/sessions', '', { visitor: randomUUID() })).json();
  const responses = await Promise.all([20, 100, 10, 60].map((ms, i) =>
    (i % 2 ? a : b)(share + '/sessions/' + id, '', { times: [ms], furthest: 1, depth: ms })));
  assert(responses.every(r => r.status === 204));
  const report = await (await b(address + '/report', cookie)).json();
  assert.equal(report.sessions[0].activeMs, 100);
  assert.equal(report.sessions[0].depth, 100);
  assert.equal((await a(address + '/links/' + link.token, cookie, null, 'DELETE')).status, 204);
  assert.equal((await b(share + '/pdf', '')).status, 404);
  assert.equal((await a(address, cookie, null, 'DELETE')).status, 204);
  assert.equal((await b(address, cookie)).status, 404);
  await assert.rejects(head(ticket.key), BlobNotFoundError);
});

test('fictional SQLite import preserves all relationships, traces and decisions under contention', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'pm-import-'));
  const src = openStore(dir);
  const bytes = await pdf(10);
  const deck = secret(), link = secret(), value = secret(), owner = digest(value);
  const cookie = 'pitchmorgue_owner=' + value;
  const { trace, revision } = JSON.parse(await readFile('docs/agent/fixtures/revised.sample.json', 'utf8'));
  const ids = [secret(), secret(), secret()];
  src.prepare('INSERT INTO decks VALUES (?,?,?,?,?,?)').run(deck, owner, 'Fictional', 10, bytes, 1);
  src.prepare('INSERT INTO links (token,deck_id,label,created_at) VALUES (?,?,?,?)').run(link, deck, 'Angel', 1);
  src.prepare('INSERT INTO agent_slides VALUES (?,?,?)').run(deck, 1, 'Fictional market research');
  for (const id of ids) {
    src.prepare('INSERT INTO readings VALUES (?,?,?,?,?,?,?)').run(id, link, digest(value), 2, 3, 4, 40);
    src.prepare('INSERT INTO attention VALUES (?,?,?)').run(id, 4, 300);
    src.prepare(`INSERT INTO agent_insights (id,reading_id,input_hash,trace_json,revision_json,created_at)
      VALUES (?,?,?,?,?,?)`).run(id, id, digest(id), JSON.stringify(trace), JSON.stringify(revision), 3);
  }
  src.prepare("UPDATE agent_insights SET status='rejected', decided_at=4 WHERE id=?").run(ids[2]);
  src.close();
  const path = join(dir, 'pitchmorgue.sqlite');
  const before = checksum(await readFile(path));
  t.after(async () => {
    await rm(dir, { recursive: true });
    if (await db.prepare('SELECT 1 FROM decks WHERE id=?').get(deck)) await deleteDocument(db, owner, deck);
  });
  assert.equal(await importSqlite(path, db), true);
  assert.equal(await importSqlite(path, db), false);
  assert.equal(checksum(await readFile(path)), before);
  const meta = await db.prepare('SELECT * FROM decks WHERE id=?').get(deck);
  assert.equal(checksum(await documentBytes(storage, meta.object_key, meta.pdf_bytes)), checksum(bytes));
  const a = await server(t), b = await server(t);
  const visit = i => 'agent/decks/' + deck + '/sessions/' + ids[i];
  const saved = async i => (await (await b(visit(i), cookie)).json()).insight;
  assert.deepEqual((await saved(0)).revision, revision);
  assert.deepEqual((await saved(0)).trace, trace);
  assert.equal((await saved(2)).status, 'rejected');
  const approval = { insightId: ids[0], decision: 'approved', version: 'revised', email: 'Hi Mira, can we discuss pricing?' };
  const attempts = await Promise.all([a, b].map(call => call(visit(0) + '/decision', cookie, approval)));
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  assert.equal((await saved(0)).finalEmail, approval.email);
  assert.equal((await a(visit(1) + '/decision', cookie, { insightId: ids[1], decision: 'rejected' })).status, 200);
  assert.equal((await saved(1)).status, 'rejected');
  const report = await (await b('decks/' + deck + '/report', cookie)).json();
  assert.equal(report.summary.reopens, 2);
  assert.equal(report.sessions[0].activeMs, 300);
});
