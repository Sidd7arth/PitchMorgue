# Agent v1 · contract for review

Freeze on plan PR merge and user approval. All additions below are proposed. Existing behavior is in [AGENT_MAP.md](AGENT_MAP.md). A owns the wire contract and B consumes it. Change via logged PR only. All pages start at 1, timestamps and durations are integer milliseconds, depth is integer percent.

## Integration and persistence

A adds `src/agent/` modules, calls `ensureAgentSchema(db: DatabaseSync): void` from `openStore` after base DDL, adds a best-effort extraction hook after the deck insert, extends the existing links/report projections and dispatches `agentRoute(context: RouteContext): Promise<void>` when path[1] is agent in `src/app.ts` after stripping /api into context.path. B owns `src/agent/demo/`, `scripts/agent/` and flat `public/agent-*.js` / `public/agent.css`. Use the existing /assets rule, JS checkJs and CSP. No new dependencies.

At boot use `PRAGMA table_info(links)` and an allowlisted `ensureColumn` for nullable `links.recipient_name TEXT` and `links.recipient_firm TEXT`, adding only missing columns. No decks changes, data rewrite or migration service. Run idempotently with existing FK enforcement.

```sql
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
  final_email TEXT,
  decided_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (reading_id, input_hash)
);
CREATE UNIQUE INDEX IF NOT EXISTS agent_decision
  ON agent_insights(reading_id) WHERE status <> 'pending';
```

Store immutable Trace as JSON. Return the decided insight first, otherwise newest pending by created_at then rowid descending. Decisions lock the reading even if telemetry changes. Other snapshots stay internal. No long-running DB transactions. IDs use secret(). Never expose input_hash, owner, visitor or provider credentials.

## Wire types · src/agent/contracts.ts

```ts
type Provider = 'gemini' | 'groq' | 'ollama'
type Intent = 'high_interest' | 'diligence' | 'confused' | 'skimming' | 'drop_off'
type Recipient = { recipientName: string | null, recipientFirm: string | null }
type Session = {
  id: string, startedAt: number, label: string, furthest: number,
  depth: number, reopened: 0 | 1, activeMs: number
}
type Telemetry = {
  pages: number, times: number[], activeMs: number, furthest: number,
  depth: number, reopened: 0 | 1, askPage: number | null,
  reachedAsk: 0 | 1 | null, dropOffPage: number | null
}
type PlanOut = { pages: number[], hypothesis: string }
type Quote = { page: number, quote: string }
type LlmOut = {
  diagnosis: { intent: Intent, confidence: number, rationale: string, evidence: Quote[] },
  proposedAction: { email: string, slideFix: { page: number, text: string } | null }
}
type Trace = {
  telemetry: Telemetry,
  plan: PlanOut & { source: 'model' | 'fallback' },
  slides: { page: number, excerpt: string }[],
  telemetryOnly: boolean,
  diagnosis: Omit<LlmOut['diagnosis'], 'evidence'> & { evidence: (Quote & { verified: boolean })[] },
  proposedAction: LlmOut['proposedAction'] & { creepy_flag: boolean },
  model: string, provider: Provider
}
type Insight = {
  id: string, readingId: string, createdAt: number, trace: Trace,
  status: 'pending' | 'approved' | 'rejected', finalEmail: string | null, decidedAt: number | null
}
```

[insight.sample.json](fixtures/insight.sample.json) is one serialized Insight, [sessions.sample.json](fixtures/sessions.sample.json) is the report's `{sessions: Session[]}` slice. Synthetic values only. Example model name is a placeholder. Fixtures are test inputs only. No runtime mock planned. If added later it must require server-side `AGENT_MOCK=1` in development, default off and visibly labeled.

## HTTP

JSON via existing readJson/json. Check currentOwner(req,res), ownedDeck(db,owner,deckId) and join readings.token = links.token with readings.id = :readingId AND links.deck_id = :deckId. Scope insight by both reading and insight ID. Recheck after awaits before writes. No agent data on /api/read. All existing report and link fields remain.

|Method and path|Input|Success|
|---|---|---|
|GET /api/decks/:deckId/report|none|200 DeckReport with sessions extended by id = readings.id|
|POST /api/decks/:deckId/links|{label, recipientName?, recipientFirm?}, optional string or null, trim, empty → null, each ≤100|201 ShareLink & Recipient|
|GET /api/decks/:deckId/links|none|200 {links: (ShareLink & Recipient)[]}|
|GET /api/agent/decks/:deckId/sessions/:readingId|none|200 {insight: Insight or null}, read only|
|POST same path + /analyze|{askPage: integer 1..pages or null}|200 {insight: Insight, cached: boolean}, locked returns decided with cached=true|
|POST same path + /decision|{insightId: string, decision: "approved", email: string} or {insightId: string, decision: "rejected"}|200 {insight: Insight}|
|POST /api/agent/demo/claim|{} with local development gates below|200 {deckId: string}|

Errors `{error: string}`, safe text only. 400 invalid fields, 401 missing owner, 403 cross-site write, 404 absent/foreign/disabled, 409 already decided (reload), 413/415 body limits/type, 422 no furthest or invalid edited email, 502 invalid model response, 503 missing config/exhausted providers. No raw exceptions through app.ts logging. Never retry paid or unconfigured endpoints.

## Observe and analyze

1. Upload uses `extractSlides(bytes: Uint8Array): Promise<string[]>` in `src/agent/pdf.ts`. Dynamically import pdfjs-dist/legacy/build/pdf.mjs, pass a copied Uint8Array to getDocument, read getTextContent() item strings in order, join with spaces, collapse whitespace and trim per page. Destroy the document. Do not render or alter bytes. Store all pages including empty strings in a short transaction. Failures must preserve upload. If rows missing on Analyze, try once from decks.pdf, use empty strings on failure with visible notice. No OCR or LLM on upload.
2. `src/agent/telemetry.ts` uses the report's exact earlier-reading EXISTS test and positive attention values for this reading. times has pages entries, zero-fill missing, activeMs = sum. Drop-off proxy = furthest if 0 < furthest < pages else null. With askPage, reachedAsk = 1 iff times[askPage-1] > 0, else 0 (no recorded dwell), unknown ask → null. Explain that furthest can skip pages and a snapshot may still change.
3. Before PLAN, check lock then SHA-256 via digest(JSON.stringify(array)) over `["v1", deckId, readingId, telemetry, recipientName, recipientFirm, bodies.map(digest), providerOrder, model]`. Construct telemetry in type order, bodies by page, normalized provider order. Bump v1 on prompt/rule changes. Return stored match without inference. Collapse concurrent identical misses per DB/hash into one promise. Snapshot inputs once. Recheck lock and unique key inside transaction before inserting. Clear in-flight on every outcome. Never cache failures.
4. PLAN system message defines JSON schema and asks for a brief tentative hypothesis. User data = Telemetry numbers/nulls only. Require 1–5 unique in-range integer pages and 1–240 character hypothesis. On any failure use top three positive times descending (ties lower page first), then dropOffPage and askPage, remove nulls/duplicates. If empty use furthest. Set source fallback and hypothesis "Check the strongest available reading signals." Same fallback if team logs a quota-driven single-call cut.
5. OBSERVE selects only planned pages, first 600 characters of each stored body. Keep empty excerpts. Set telemetryOnly when all selected excerpts are empty. ACT receives telemetry, plan, slides and Recipient only, as untrusted JSON data separate from instructions. No IDs, link labels, raw PDF, secrets or external tools. Ask for LlmOut JSON only. Treat hypothesis as tentative. No private deliberation in trace. Request calibrated interpretation grounded in given signals, no invented numbers, quotes or claims of identity.
6. Parse exactly one JSON object per call. Validate required keys, no extras, enum, finite confidence 0..1, rationale 1–600 chars, 0–5 nonblank quotes ≤240 chars from selected pages, nonempty email ≤120 whitespace-delimited words, no markup, slideFix null on completion else exactly dropOffPage plus 1–400 chars of suggested copy. If target text unavailable use a generic structural suggestion. In telemetry-only mode require [] evidence and generic follow-up. Invalid ACT fails safely without storing. No silent invented output.
7. For every quote compare lowercased, trimmed, whitespace-collapsed strings with nonempty substring match against that page's full stored body. Attach verified in code. Keep misses visibly unverified, exclude from supporting facts. Never turn a miss into a quote. Store actual ACT provider/model. Confidence is a model estimate.
8. Email may greet recipient and discuss slide topics only. Forbid tracking, views, times, analytics, behavioral inferences and surveillance hints. Server checks original and edited drafts case-insensitively for variants of track, view, open, reopen, clicked, read through, noticed you, spent, linger, dwell, seconds, minutes, scroll, analytics and slide numbers. Set creepy_flag on original match, warn and block approval until edited clean. Require human topic check even if scanner passes.
9. Decision validates trimmed edited email again (1–120 words, ≤4000 chars, same scanner). Atomic pending-only update with no other decision for reading, use transaction and unique index, conflicts 409. Set decided_at and final_email (null for rejection). Preserve original trace. No server clipboard, outbound mail or PDF writes.

## Server environment

- Local ignored .env via `node --env-file=.env --experimental-strip-types server.ts`. npm start inherits existing process env only. A supplies blank placeholders in .env.example. No values in source, logs or browser except public ACT provider/model metadata.
- `LLM_PROVIDER` required, `LLM_FALLBACK` optional comma list of provider names, trim and dedupe in order. `LLM_MODEL` required with **no default**, same exact ID for all attempts. Use only verified free-tier or local open-weight setups. Leave fallback empty if IDs differ. Cross-provider compatibility unverified.
- Gemini `https://generativelanguage.googleapis.com/v1beta/openai` with GEMINI_API_KEY, Groq `https://api.groq.com/openai/v1` with GROQ_API_KEY, Ollama `{OLLAMA_BASE_URL}/v1` on trusted local host without cloud credentials. Validate configured providers before inference. No automatic credential forwarding or redirects.
- One native fetch adapter, POST `{base}/chat/completions`, JSON {model,messages,temperature:0.2}, Bearer for corresponding cloud key only. Read choices[0].message.content. Abort after 30s per attempt including body, advance on 429, 5xx or timeout only. Other failures end that call. PLAN can still fall back. No automatic ACT repair calls.

## Founder interaction

B adds optional name and firm to #link-form. In #sessions append an expandable row per ID. Open fetches saved result only. Ask slide input initially blank (null), show provider data disclosure before explicit Analyze. Disable duplicate requests, show retryable errors and cache hits, retain old snapshot if refresh fails. Use textContent, native details/summary and labeled controls.

1. **Observed Telemetry** — timestamp, session facts, dwell, return, ask and drop-off caveats.
2. **Slide Content Referenced** — selected pages, source, hypothesis, excerpts and "Telemetry only — no slide text available" when applicable.
3. **Diagnosis** — intent, confidence, rationale and evidence chips with ✓ Verified or ⚠ Not found in slide text.
4. **Proposed Action** — text-only slide suggestion, editable email, word count, warning and human topic review. **Approve and Copy** posts first, copies persisted finalEmail only after success. On clipboard denial show selected read-only text and manual copy. **Reject** never copies. Both lock across reload. Approved drafts may be copied again unchanged.

Footer exactly “AI suggestion only. Nothing is sent or changed automatically. Model: {model} via {provider}.”

## Local demo

B runs `node --env-file=.env --experimental-strip-types scripts/agent/seed.ts` using configFromEnvironment and openStore in an isolated PITCHMORGUE_DATA_DIR under data/. Require NODE_ENV=development and AGENT_DEMO=1. Generate a new fictional Northstar Pantry PDF via pdf-lib, no edits to existing PDFs. Use named columns, secret() IDs, one link per recipient, digest(token + lowercase UUIDv4) per visitor. Use fixture times and order, shifting all starts equally into the past, updated_at = started_at + activeMs. Insert only positive attention entries. Leave text for first Analyze. One transaction, refuse a second outstanding seed.

|Slide|Text to include|
|---|---|
|1–3|Northstar Pantry, independent grocer waste, demand forecasting|
|4|Market size / 12,000 independent grocers / Initial focus: regional chains|
|5|Subscription pricing|
|6|Unit economics / Gross margin 68% / CAC payback 8 months|
|7–9|Pilot results, distribution, team|
|10|The ask / Raising $1.5M to expand pilots|

Use askPage 10. Match session fixture totals with these cumulative milliseconds from page 1, padding omitted trailing pages with zero.

|Link and recipient|times|
|---|---|
|Seed VC · Kai, Spruce Ventures|[4000,7000,8000,10000,9000,140000,12000,6000,5000,18000]|
|Angel · Mira, null firm|[4000,6000,7000,45000]|
|Partner · Dev, Orchard Fund · first|[1200,800,900,1100,1000]|
|Partner · same token and visitor · return|[1000,0,0,0,0,33000,0,0,0,21000]|

Seed VC spends 140s on 6 and reaches 10. Angel spends 45s on 4 and stops. Partner skims, then reopens with dwell on 6 and 10. **Three recipient stories, four readings** exercise real reopen logic. Fixture IDs are examples, generate fresh ones in SQLite.

B exports `claimDemo(context: RouteContext): Promise<void>` from `src/agent/demo/claim.ts`. A registers the exact POST path after B's handler lands. Require NODE_ENV=development, AGENT_DEMO=1 and loopback socket and local Host, else 404. Never accept a deck ID or owner from client. Seed owner sentinel `agent-demo-unclaimed-v1` cannot equal a SHA-256 digest. Use currentOwner with create:true and configured secure flag, update only that sentinel once transactionally, 404 if absent. No workspace reset or global bypass. From local library browser console run `fetch('/api/agent/demo/claim',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(r=>r.json()).then(x=>{if(x.deckId) location.assign('/decks/'+x.deckId)})`. Disable demo flag after claiming.
