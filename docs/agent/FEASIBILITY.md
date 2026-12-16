# Feasibility · 17 Dec 2026

**With changes.** The existing HTTP server, SQLite joins, browser workspace and PDF libraries support an isolated wrapper. Keep the viewer, database and dashboard. Add a session key to the report, optional link metadata, local slide text and owner-only agent endpoints. No framework change. See [the baseline map](AGENT_MAP.md) and [contracts](AGENT_SPEC.md).

## Risks in priority order

|Risk|Impact by demo day|Smallest mitigation|
|---|---|---|
|Medium · free quota, latency, malformed JSON|Two initial model rounds, an optional revised ACT and retries may stall or exhaust the demo. Provider access, model compatibility and quota are unverified.|Confirm a free exact model early. Button only, deduplicate and cache before PLAN, bound each attempt, validate ACT, use deterministic PLAN fallback. Rehearse with a real cached result.|
|High · privacy and ownership|Cookie-only ownership prevents a CLI seed from appearing by itself. Public share links, logs or demo shortcuts must never expose insights or keys.|Check owner and reading join on every operation. Claim only a marked fictional deck once on local dev. Use fictional data for cloud demos and disclose excerpts and metadata before analysis.|
|High · invented evidence or intrusive email|A plausible diagnosis can be wrong. Substring matching verifies wording only. A word list can miss paraphrases.|Compute facts and excerpts locally, mark each quote, reject unsafe approvals, require manual topic review and atomic decision lock. Never send mail or edit PDFs.|
|High · missing or unreadable text|PDFs are BLOBs. pdf-lib counts pages only here. Server PDF.js legacy import succeeded locally, extraction quality and other machines are unverified.|Test a generated text deck and blank deck first. Extract once at upload or first analysis. Store empty pages, show telemetry-only mode, skip OCR.|
|Medium · delivery and storage|No deployment target verified. Ephemeral or multi-instance hosting can lose SQLite, ownership continuity and cache. Two people have one integration evening.|Demo on one persistent Node host, preferably localhost, same browser profile. Verify the free test setup on the second machine. Merge fixtures first, freeze Dec 17 and record early.|
|Medium · incomplete telemetry|Report omits session IDs and individual slide times. A jump, a still-open session or blocked localStorage can distort the inference.|Expose reading ID to owner only, join attention, reuse derived reopen logic, label snapshots and furthest as proxies. Use null ask until founder supplies a page. No claims about exact order or identity.|
|Medium · schema and recipient gaps|Links have only labels. A decks column would break its positional insert. Two sessions for Partner require four physical rows overall.|Add nullable link columns idempotently, store ask in analysis input, keep decks unchanged. Show three recipient stories across four readings. Test old data.|
|Low · presentation and provenance|Clipboard permissions vary. Code origin outside the local history is unverified.|Offer select-and-copy after approval. Confirm any Deckpeek reuse with original author, include applicable MIT notice and attribution.|

## Scope for Dec 18, 17:00 Paris / 21:30 IST

- **MUST** keep the two-call loop with deterministic fallback, one fetch adapter with failover, strict output validation, input cache, quote verifier, telemetry-only path and manual edit / approve-and-copy / reject with persistent lock. These are the agent demonstration and safety boundary.
- **MUST** expose session ID, derive facts, allow optional ask page and recipient name/firm, provide the four-section trace and claimable demo. Preserve old uploads and label-only links. Include a tested runbook, timed comparison and human review examples with blanks until measured.
- **MUST** prioritize up to three recent share links for review using measured activity. Explain the order and avoid claims about investment intent. The existing report already has the signals, so ranking costs zero model calls.
- **MUST** let founders disagree, add context, compare a single revised interpretation and choose either version or reject both. Preserve the original evidence and enforce the same safeguards. One optional ACT keeps the extra work bounded. Cut multi-turn chat and automated scoring.
- **SHOULD** rehearse a second free provider, polish narrow screens and capture a backup recording. Drop extra polish and second live-provider rehearsal first if behind. Keep failover tests.
- **CUT** OCR, vector search, event replay, cross-device identity, scoring dashboards, bulk analysis, streaming, background jobs and a hosting migration. None is required to show one grounded decision. If quota makes PLAN impractical, log a switch to deterministic selection plus one ACT without changing the trace.
- **Excluded throughout** paid inference, agent SDKs, sending email and modifying the source deck. No missing measurement may be filled with a guess.
