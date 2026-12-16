import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import ts from 'typescript';
import { openStore } from '../src/store.ts';

async function fixture(name) {
  const url = new URL(`../docs/agent/fixtures/${name}.sample.json`, import.meta.url);
  return JSON.parse(await readFile(url, 'utf8'));
}

test('the report, original insight and revised insight satisfy the exported wire types', async () => {
  // Check literal JSON shapes without widening discriminants or writing generated files.
  const source = `
    import type { Insight, Priority, Session } from './src/agent/contracts.ts';
    const report: { sessions: Session[]; priorities: Priority[] } = ${JSON.stringify(await fixture('sessions'))};
    const original: Insight = ${JSON.stringify(await fixture('insight'))};
    const revised: Insight = ${JSON.stringify(await fixture('revised'))};
  `;
  const options = { strict: true, noEmit: true, types: [], skipLibCheck: true, target: ts.ScriptTarget.ES2023 };
  const host = ts.createCompilerHost(options);
  const readSource = host.getSourceFile;
  host.getSourceFile = (name, ...args) => name === 'fixtures.ts'
    ? ts.createSourceFile(name, source, options.target)
    : readSource(name, ...args);
  const program = ts.createProgram(['fixtures.ts'], options, host);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(diagnostics.length, 0, ts.formatDiagnostics(diagnostics, host));
});

async function storeDirectory(t) {
  const dir = await mkdtemp(join(tmpdir(), 'pitchmorgue-agent-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function addReading(db) {
  db.exec(`
    INSERT INTO decks VALUES ('deck', 'owner', 'Pitch', 1, X'504446', 1);
    INSERT INTO links (token, deck_id, label, created_at) VALUES ('link', 'deck', 'Angel', 2);
    INSERT INTO readings VALUES ('visit', 'link', 'visitor', 3, 103, 1, 100);
    INSERT INTO attention VALUES ('visit', 1, 100);
  `);
}

test('boot upgrades a populated pre-agent store and preserves old and new data on reopen', async (t) => {
  const dir = await storeDirectory(t);
  const legacy = new DatabaseSync(join(dir, 'pitchmorgue.sqlite'));
  try {
    legacy.exec(`
      CREATE TABLE decks (id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL,
        pages INTEGER NOT NULL, pdf BLOB NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE links (token TEXT PRIMARY KEY, deck_id TEXT NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
        label TEXT NOT NULL, created_at INTEGER NOT NULL, revoked_at INTEGER);
      CREATE TABLE readings (id TEXT PRIMARY KEY, token TEXT NOT NULL REFERENCES links(token) ON DELETE CASCADE,
        visitor TEXT NOT NULL, started_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        furthest INTEGER NOT NULL DEFAULT 0, depth INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE attention (reading_id TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
        page INTEGER NOT NULL, milliseconds INTEGER NOT NULL, PRIMARY KEY (reading_id, page));
    `);
    addReading(legacy);
  } finally {
    legacy.close();
  }

  const upgraded = openStore(dir);
  try {
    const link = upgraded.prepare('SELECT * FROM links').get();
    assert.equal(link.recipient_name, null);
    assert.equal(link.recipient_firm, null);
    upgraded.exec("UPDATE links SET recipient_name = 'Mira', recipient_firm = 'Spruce'");
  } finally {
    upgraded.close();
  }

  const db = openStore(dir);
  try {
    const row = db.prepare(`
      SELECT d.owner, hex(d.pdf) AS pdf, l.label, l.recipient_name, l.recipient_firm, r.visitor, a.milliseconds
      FROM decks d JOIN links l ON l.deck_id = d.id JOIN readings r ON r.token = l.token
      JOIN attention a ON a.reading_id = r.id
    `).get();
    assert.deepEqual({ ...row }, {
      owner: 'owner', pdf: '504446', label: 'Angel', recipient_name: 'Mira',
      recipient_firm: 'Spruce', visitor: 'visitor', milliseconds: 100,
    });
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});

test('fresh stores persist revisions, enforce cache and decision uniqueness, and cascade deletes', async (t) => {
  const dir = await storeDirectory(t);
  const insight = await fixture('revised');
  const initial = openStore(dir);
  try {
    addReading(initial);
    initial.exec("INSERT INTO agent_slides VALUES ('deck', 1, 'Market size')");
    const insert = initial.prepare(`
      INSERT INTO agent_insights (id, reading_id, input_hash, trace_json, revision_json, created_at)
      VALUES (?, 'visit', ?, ?, ?, 104)
    `);
    insert.run('first', 'hash1', JSON.stringify(insight.trace), JSON.stringify(insight.revision));
    insert.run('second', 'hash2', '{}', null);
    assert.throws(() => insert.run('duplicate', 'hash1', '{}', null), /UNIQUE constraint failed/);
    assert.equal(initial.prepare("SELECT status FROM agent_insights WHERE id = 'first'").get().status, 'pending');
    initial.prepare(`
      UPDATE agent_insights SET status = 'approved', selected_version = 'revised',
        final_email = ?, decided_at = 105 WHERE id = 'first'
    `).run(insight.revision.trace.proposedAction.email);
  } finally {
    initial.close();
  }

  const db = openStore(dir);
  try {
    const saved = db.prepare("SELECT * FROM agent_insights WHERE id = 'first'").get();
    assert.deepEqual(JSON.parse(saved.trace_json), insight.trace);
    assert.deepEqual(JSON.parse(saved.revision_json), insight.revision);
    assert.equal(saved.selected_version, 'revised');
    assert.equal(saved.final_email, insight.revision.trace.proposedAction.email);
    assert.equal(saved.decided_at, 105);
    assert.equal(db.prepare('SELECT body FROM agent_slides').get().body, 'Market size');
    assert.throws(() => db.exec("UPDATE agent_insights SET status = 'rejected' WHERE id = 'second'"),
      /UNIQUE constraint failed: agent_insights.reading_id/);
    db.exec("DELETE FROM decks WHERE id = 'deck'");
    assert.equal(db.prepare('SELECT * FROM agent_insights').get(), undefined);
    assert.equal(db.prepare('SELECT * FROM agent_slides').get(), undefined);
  } finally {
    db.close();
  }
});
