import type { DatabaseSync } from 'node:sqlite';

const linkColumns = {
  recipient_name: 'ALTER TABLE links ADD COLUMN recipient_name TEXT',
  recipient_firm: 'ALTER TABLE links ADD COLUMN recipient_firm TEXT',
} as const;

function ensureColumn(db: DatabaseSync, column: keyof typeof linkColumns): void {
  const columns = db.prepare('PRAGMA table_info(links)').all();
  if (!columns.some((row) => row.name === column)) db.exec(linkColumns[column]);
}

export function ensureAgentSchema(db: DatabaseSync): void {
  ensureColumn(db, 'recipient_name');
  ensureColumn(db, 'recipient_firm');
  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_slides (
      deck_id TEXT NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
      page INTEGER NOT NULL,
      body TEXT NOT NULL,
      PRIMARY KEY (deck_id, page)
    );

    CREATE TABLE IF NOT EXISTS agent_insights (
      id TEXT PRIMARY KEY,
      reading_id TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
      input_hash TEXT NOT NULL,
      trace_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      revision_json TEXT,
      selected_version TEXT CHECK (selected_version IN ('original','revised')),
      final_email TEXT,
      decided_at INTEGER,
      created_at INTEGER NOT NULL,
      UNIQUE (reading_id, input_hash)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS agent_decision
      ON agent_insights(reading_id) WHERE status <> 'pending';
  `);
}
