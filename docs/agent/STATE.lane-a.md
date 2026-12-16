# Lane A · Agent core

## Current status
SanjaySagarReddy owns agent/lane-a-sanjay. A0 through A5 are complete. S1 takes effect on merge to main. Update this file and TASKS after every task, append new decisions and use HANDOFF only for unfinished work.

## Completed tasks
- S0 | v2 schema, routes, types, env and three fixtures | PR #1 merged at 64c847f | confirmed 10363fc is an ancestor
- A0 | Blank server env template and local ignore rules verified. Zero new dependencies. Installed packages match both manifests. PDF.js 5.7.284 legacy import, both typechecks and workflow test passed on Node 22.13.1.
- A1 | Exported the v2 types in src/agent/contracts.ts. openStore initializes nullable recipient columns, agent_slides, agent_insights and the agent_decision index in one transaction. No new dependencies. Both typechecks and all four tests passed, including fixture compatibility, fresh and legacy reopen, revision persistence, cache and decision uniqueness, and cascading deletes.
- A2 | Owner link POST and GET support nullable recipientName and recipientFirm. Report sessions include readings.id. Both typechecks and all seven tests passed, including label-only compatibility, input limits, owner isolation, public metadata and return visits. Zero new dependencies.
- A2p | Owner reports return up to three priorities from the latest 100 sessions. Fixture order is Partner (return), Seed VC (sustained), Angel (early_stop). No new dependencies.
- S1 | Schema and revision types, recipient metadata, report session IDs and ranked priorities | A1 6ebab39, A2 9fae045, A2p 82abbc3 | Both typechecks and 12 tests passed, including legacy DB reopen, fixture compatibility, owner isolation, ranking ties, privacy and zero model calls.
- A3 | Upload extracts page text from a copy using PDF.js, storing all pages atomically. Both typechecks and 16 tests passed including unchanged PDF bytes, blank pages, rollback, legacy backfill, owner isolation, sparse dwell, return visits, skipped asks and drop-off. Zero new dependencies.

- A4 | Server-only native fetch adapter for Gemini, Groq and local Ollama. Both typechecks and 23 tests passed, including seven provider tests using stubbed fetch and a local HTTP server. No new dependencies. [Google pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite) lists free input and output for gemini-3.5-flash-lite as of Dec 17. No live inference verified.

- A5 | Implemented PLAN, deterministic fallback, selected excerpts, strict ACT and quote checks. Both typechecks and all 30 tests passed, including seven pipeline tests using injected responses. No live calls or new dependencies.

## In progress
None. A5 exposes runAnalysis(client, telemetry, bodies, recipient) → Promise<Trace> in src/agent/pipeline.ts. For A6r, reconsiderAnalysis(client, original, bodies, recipient, context) runs ACT once with saved observations. Routes, revision limits and persistence are still pending.

## Next exact step
Start A6 in TASKS.lane-a.md. Read the HTTP contract and Observe and analyze steps 3 and 9. Implement owner-scoped GET, analyze and decision in src/agent/insights.ts and routes.ts, dispatch in src/app.ts and test in test/agent-routes.test.js.
- Check ownership and decision lock first. Use readTelemetry(db, owner, deckId, readingId, askPage) and loadSlideTexts(db, owner, deckId). Reject zero furthest with 422. Hash the snapshot with createModelClient().providerOrder and model before PLAN. Coalesce duplicate misses.
- Recheck ownership and lock before writes. Use validateApprovalEmail(value) from src/agent/verify.ts on the actual edited draft. It trims or throws 422. Persist the selected version and lock atomically. Keep GET inference-free.

## Known issues/blockers
S2 is needed only for mounting B2's demo claim handler. Confirm its merge before importing. No cloud credentials or installed Ollama models at A4. A7 needs a live free run. Large-deck upload latency remains unmeasured. Substring checks establish quote presence only. Language scans may miss paraphrases, so require founder review.

## How to run/test
From root on Node >=22.13.0 use `npm ci` on fresh checkout, `npm test`, `npm run dev`. For A5 alone run `node --experimental-strip-types --test test/agent-pipeline.test.js`. Local default http://127.0.0.1:3000.

## Env setup state
Root .env.example has blank settings. For live analysis, set LLM_PROVIDER, LLM_MODEL and the corresponding key or loopback OLLAMA_BASE_URL in ignored .env. Use a verified free project or installed local open-weight model. Leave LLM_FALLBACK empty unless providers accept the same model ID. Run `node --env-file=.env --experimental-strip-types server.ts`. Keep PORT commented unless supplying a value.
