# Lane A · Agent core

## Current status
SanjaySagarReddy owns agent/lane-a-sanjay. A0 through A4 are complete. S1 takes effect on merge to main. Update this file and TASKS after every task, append new decisions and use HANDOFF only for unfinished work.

## Completed tasks
- S0 | v2 schema, routes, types, env and three fixtures | PR #1 merged at 64c847f | confirmed 10363fc is an ancestor
- A0 | Blank server env template and local ignore rules verified. Zero new dependencies. Installed packages match both manifests. PDF.js 5.7.284 legacy import, both typechecks and workflow test passed on Node 22.13.1.
- A1 | Exported the v2 types in src/agent/contracts.ts. openStore initializes nullable recipient columns, agent_slides, agent_insights and the agent_decision index in one transaction. No new dependencies. Both typechecks and all four tests passed, including fixture compatibility, fresh and legacy reopen, revision persistence, cache and decision uniqueness, and cascading deletes.
- A2 | Owner link POST and GET support nullable recipientName and recipientFirm. Report sessions include readings.id. Both typechecks and all seven tests passed, including label-only compatibility, input limits, owner isolation, public metadata and return visits. Zero new dependencies.
- A2p | Owner reports return up to three priorities from the latest 100 sessions. Fixture order is Partner (return), Seed VC (sustained), Angel (early_stop). No new dependencies.
- S1 | Schema and revision types, recipient metadata, report session IDs and ranked priorities | A1 6ebab39, A2 9fae045, A2p 82abbc3 | Both typechecks and 12 tests passed, including legacy DB reopen, fixture compatibility, owner isolation, ranking ties, privacy and zero model calls.
- A3 | Upload extracts page text from a copy using PDF.js, storing all pages atomically. Both typechecks and 16 tests passed including unchanged PDF bytes, blank pages, rollback, legacy backfill, owner isolation, sparse dwell, return visits, skipped asks and drop-off. Zero new dependencies.

- A4 | Server-only native fetch adapter for Gemini, Groq and local Ollama. Both typechecks and 23 tests passed, including seven provider tests using stubbed fetch and a local HTTP server. No new dependencies. [Google pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite) lists free input and output for gemini-3.5-flash-lite as of Dec 17. No live inference verified.

## In progress
None. For A6, call readTelemetry(db, owner, deckId, readingId, askPage) from src/agent/telemetry.ts after checking ownership. Reject furthest = 0 with 422 before inference. Await loadSlideTexts(db, owner, deckId) from src/agent/pdf.ts for ordered bodies. Empty selected excerpts require the telemetry-only notice. Recheck ownership before writes.

## Next exact step
Start A5 in TASKS.lane-a.md. Read Observe and analyze and Disagree / Add context in AGENT_SPEC.md. Inject ModelClient from src/agent/provider.ts. createModelClient(env?, send?) returns model, providerOrder and complete(messages) → {content, model, provider}. Use the normalized order and model for hashing, parse content in A5 and keep the successful ACT provider in Trace. Use synthetic test responses.

## Known issues/blockers
No cloud credentials configured or local Ollama models installed at A4. Account eligibility and quota remain unverified. A7 requires a live free run. No OCR. Large-deck upload latency remains unmeasured. A6 wires the Analyze endpoint. B2 supplies the claim handler before mount.

## How to run/test
From root on Node >=22.13.0 use `npm ci` on fresh checkout, `npm test`, `npm run dev`. For A4 alone run `node --experimental-strip-types --test test/agent-provider.test.js`. Local default http://127.0.0.1:3000.

## Env setup state
Root .env.example has blank settings. For live analysis, set LLM_PROVIDER, LLM_MODEL and the corresponding key or loopback OLLAMA_BASE_URL in ignored .env. Use a verified free project or installed local open-weight model. Leave LLM_FALLBACK empty unless providers accept the same model ID. Run `node --env-file=.env --experimental-strip-types server.ts`. Keep PORT commented unless supplying a value.
