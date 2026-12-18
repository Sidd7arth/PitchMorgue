CREATE TABLE decks (
  id text PRIMARY KEY,
  owner text NOT NULL,
  title text NOT NULL,
  pages integer NOT NULL CHECK (pages BETWEEN 1 AND 150),
  object_key text UNIQUE NOT NULL,
  pdf_bytes integer NOT NULL CHECK (pdf_bytes BETWEEN 1 AND 31457280),
  pdf_sha256 text NOT NULL,
  created_at bigint NOT NULL
);
CREATE INDEX decks_owner_created ON decks(owner, created_at DESC);
CREATE TABLE links (
  token text PRIMARY KEY,
  deck_id text NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
  label text NOT NULL,
  created_at bigint NOT NULL,
  revoked_at bigint,
  recipient_name text,
  recipient_firm text
);
CREATE INDEX links_deck_created ON links(deck_id, created_at DESC);
CREATE TABLE readings (
  id text PRIMARY KEY,
  rowid bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  token text NOT NULL REFERENCES links(token) ON DELETE CASCADE,
  visitor text NOT NULL,
  started_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  furthest integer NOT NULL DEFAULT 0,
  depth integer NOT NULL DEFAULT 0
);
CREATE INDEX readings_link_started ON readings(token, started_at DESC);
CREATE INDEX readings_visitor ON readings(token, visitor, started_at);
CREATE TABLE attention (
  reading_id text NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
  page integer NOT NULL,
  milliseconds integer NOT NULL,
  PRIMARY KEY (reading_id, page)
);
CREATE TABLE agent_slides (
  deck_id text NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
  page integer NOT NULL,
  body text NOT NULL,
  PRIMARY KEY (deck_id, page)
);
CREATE TABLE agent_insights (
  id text PRIMARY KEY,
  rowid bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  reading_id text NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
  input_hash text NOT NULL,
  trace_json text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  revision_json text,
  selected_version text CHECK (selected_version IN ('original','revised')),
  final_email text,
  decided_at bigint,
  created_at bigint NOT NULL,
  UNIQUE (reading_id, input_hash)
);
CREATE UNIQUE INDEX agent_decision ON agent_insights(reading_id) WHERE status <> 'pending';
CREATE TABLE uploads (
  id text PRIMARY KEY,
  owner text NOT NULL,
  object_key text NOT NULL UNIQUE,
  bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 31457280),
  expires_at bigint NOT NULL
);
CREATE INDEX uploads_expiry ON uploads(expires_at);
CREATE TABLE deleted_objects (object_key text PRIMARY KEY);
CREATE TABLE rate_limits (bucket text PRIMARY KEY, hits integer NOT NULL, expires_at bigint NOT NULL);
CREATE INDEX limits_expiry ON rate_limits(expires_at);
CREATE TABLE generation_locks (id text PRIMARY KEY, lease text NOT NULL, expires_at bigint NOT NULL);
CREATE TABLE imports (fingerprint text PRIMARY KEY, imported_at bigint NOT NULL);
