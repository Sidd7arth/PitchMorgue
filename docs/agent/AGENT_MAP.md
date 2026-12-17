# PitchMorgue · baseline ef0b552 · 16 Dec 2026

## Runtime and storage
- Runtime update from [PR #15](https://github.com/Sidd7arth/PitchMorgue/pull/15) · [package.json](../../package.json) and [package-lock.json](../../package-lock.json) pin pdf-lib 1.17.1, pdfjs-dist 6.2.108, TypeScript 5.9.3 and @types/node 22.20.8. PDF.js 6.2.108 contains the fix for [GHSA-hq66-cqwq-w95j](https://github.com/advisories/GHSA-hq66-cqwq-w95j).
- Node.js ESM with native HTTP and fetch. The project requires `>=22.13.0`. PDF.js declares `>=22.13.0 || >=24`, which accepts the same versions under npm semver, including Node 23. Prefer a maintained LTS release. No web framework, ORM, bundler or next.config.
- `tsconfig.json:1-16` strict ES2023 NodeNext, erasable TS, explicit .ts imports, no emit. `public/tsconfig.json:1-19` strict checked JS, JSDoc imports, top-level *.js only. `src/app.ts:16-24,56-80` serves flat /assets/[a-z-]+.js or .css, selected /pdfjs/ assets and same-origin CSP. Keep server modules outside public.
- `server.ts:5-17` → `src/app.ts:70-98` opens once before listen, closes with server. `src/config.ts:3-24` defaults 127.0.0.1:3000 and PITCHMORGUE_DATA_DIR=data. `src/store.ts:28-80` creates directory and pitchmorgue.sqlite via node:sqlite DatabaseSync at boot, WAL, 5s busy timeout, foreign keys on. No lazy schema or migrations.
- All DDL verbatim from `src/store.ts:37-73`

```sql
      CREATE TABLE IF NOT EXISTS decks (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        title TEXT NOT NULL,
        pages INTEGER NOT NULL,
        pdf BLOB NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS decks_owner_created ON decks(owner, created_at DESC);

      CREATE TABLE IF NOT EXISTS links (
        token TEXT PRIMARY KEY,
        deck_id TEXT NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        revoked_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS links_deck_created ON links(deck_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS readings (
        id TEXT PRIMARY KEY,
        token TEXT NOT NULL REFERENCES links(token) ON DELETE CASCADE,
        visitor TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        furthest INTEGER NOT NULL DEFAULT 0,
        depth INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS readings_link_started ON readings(token, started_at DESC);
      CREATE INDEX IF NOT EXISTS readings_visitor ON readings(token, visitor, started_at);

      CREATE TABLE IF NOT EXISTS attention (
        reading_id TEXT NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
        page INTEGER NOT NULL,
        milliseconds INTEGER NOT NULL,
        PRIMARY KEY (reading_id, page)
      );
```

## Owner, upload and links
- `src/app.ts:40-54,81-95` strips /api and dispatches. `src/decks.ts:11-31` GET /api/decks creates a browser workspace. `src/owner.ts:5-27` uses pitchmorgue_owner (32 base64url chars, HttpOnly, SameSite=Strict, one year, optional Secure), SHA-256 hex as decks.owner. No account login. Missing cookie 401, mismatched owner/id 404.
- `public/library.js:61-110` → `public/client.js:40-48` POST /api/decks?title=… raw application/pdf. `src/pdf.ts:6-25` checks 30 MiB, header, PDFDocument.load and getPageCount (1–150). `src/decks.ts:30-39` trims title (1–120), secret() generates 24 random bytes for ID, inserts BLOB in positional six-value INSERT, returns 201. No text extraction.
- `public/deck.js:15-25,64-112,174-182` #link-form → `public/client.js:56-63` POST /api/decks/:id/links {label}. `src/links.ts:8-44` checks owner, creates links.token via secret(), label only (1–100), lists with counts, soft revokes. No recipient fields. One token → many readings via readings.token.

## Reader and measurements
- `src/app.ts:58-66` /r/:token → `public/reader.html:1-33`, `public/reader.js:19-104` loads metadata and lazy canvases with PDF.js. `src/reader-access.ts:8-40` GET /api/read/:token and /pdf suffix require unrevoked link.
- `public/reader.js:128-156` measures first qualifying visible page, last qualifying page and viewport depth %. `public/tracking.js:3-54,57-111` stores per-link UUIDv4 in localStorage (fresh if unavailable), caps visible samples at 5s, flushes on start, every visible 3s, visibility change and pagehide.
- `public/client.js:77-91` POST /api/read/:token/sessions {visitor} → {id}, then POST same path + /:id {furthest,depth,times} (rounded cumulative ms through furthest, index 0 = slide 1). Hidden sendBeacon JSON Blob, else keepalive fetch.
- `src/telemetry.ts:13-61` stores digest(token + lowercase UUID), started_at and updated_at in epoch ms. Within 24h validates bounds, updates updated_at, max furthest/depth, upserts max positive attention.milliseconds per 1-based page capped at elapsed + 1s. No event order, explicit exit or stored reopen flag.

## Dashboard and reusable queries
- `public/index.html:8-19` and `public/workspace.js:5-13` load renderDeck(root,id) for /decks/:id. `public/deck.js:26-49,128-172,190-194` loadReport() on load/refresh, #slides table with relative average-time meters (no separate heatmap), #sessions table. CSS variables and responsive rules in `public/base.css:1-16`, `public/workspace.css:86-99`.
- `src/reports.ts:8-31,45-55` GET /api/decks/:id/report counts distinct visitor digests, reopens = opens minus readers, completed = furthest equals pages. Average over positive dwell rows, endedHere = furthest histogram including completions, reached = reverse cumulative count. No ask concept.
- `src/reports.ts:32-43` latest 100 by started_at then rowid descending. Return = earlier same token + visitor (rowid breaks time ties). `src/contracts.ts:48-68` exposes startedAt, label, furthest, depth, reopened 0|1 and activeMs sum, no session ID or per-session times.
- `src/decks.ts:11-17` ownedDeck(db: DatabaseSync, owner: string, id: string): Deck. `src/reader-access.ts:8-16` sharedDeck(db: DatabaseSync, token: string): SharedDeck is public-only. `src/reports.ts:8-55` reportRoute({req,res,db,path}: RouteContext) writes response directly. No standalone analytics query helper.
- `src/store.ts:12-26,82-92` readRow(row,columns) validates typed projections, transaction<T>(db: DatabaseSync, run: () => T): T is synchronous. `src/owner.ts:12-27` currentOwner(req,res,options?) returns digest. `src/http.ts:23-70` missing(), json(), readBody(), readJson().
- `public/client.js:37-66` listDecks(): Promise<DeckList>, getDeck(id: string): Promise<Deck>, listLinks(id: string): Promise<LinkList>, getReport(id: string): Promise<DeckReport>. request and postJson are private.
- `.gitignore:1-5` ignores .env only among env files, plus node_modules/, data/, coverage/, *.log. No dotenv loader. `package.json:9-14` npm start, npm run dev (watch), npm run typecheck, npm test (both checks + node:test). `test/workflow.test.js:30-117` temporary SQLite upload, isolation, reader, cumulative stats, reopen, restart, revoke, delete. Baseline passed locally.
- No Deckpeek, copyright or MIT markers found in tracked code or local history. No obvious copied block identified. External provenance unverified. Ask Sidd7arth about reuse and preserve applicable MIT notice and attribution before shipping copied material.
