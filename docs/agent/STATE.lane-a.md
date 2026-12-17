# Lane A · Agent core

## Current status
SanjaySagarReddy owns agent/lane-a-sanjay. A0 through A6r and the early live Groq rehearsal are complete on this lane. S1 merged via PR #2 at 5ce3616. S2 merged via PR #4 at 31be3ef. S3 awaits the Lane A merge.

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
- A6r | Owner-only POST /reconsider accepts 1–500 trimmed characters. One revised ACT uses the saved observations and original diagnosis. GET and cached Analyze retain both traces. Identical notes share work and a stored result. Conflicting notes return 409. A decision on any snapshot locks the reading. No new dependencies.
- A6 | Confirmed B2 claimDemo export and S2 evidence on main at d75b3b7. Mounted exact POST /api/agent/demo/claim before the owner routes. Verified development flags, method, path, body, query, owner assignment and one-time use. No new dependencies.
- S3 | Lane A owner GET, analyze, reconsider, decision and local demo claim | A6 core d580c9a, A6r 1e5427e, demo cf8dffb | Both typechecks and 83 tests passed with simulated inference. An isolated HTTP run with B3's Northstar Pantry seed verified claim and repeat denial, Partner / Seed VC / Angel order, wrong owner and deck denial, empty GET and deletion cascade.

## Live backend rehearsal · Dec 17, 2026
- Synced origin/main fd14d31 including B5, B5r and B6 via f8f9720. Confirmed Lane B's S3 entry and 43fd5a9 ancestry. Fixes ca5c396 passed both typechecks and 104 tests. No new dependencies.
- Groq openai/gpt-oss-120b, user-confirmed [Free plan](https://console.groq.com/docs/rate-limits), no fallback or mock. Eight isolated Northstar Pantry runs including diagnostics used 23 provider calls and 30,053 reported tokens. The final two runs each used PLAN, ACT and one revised ACT. No automatic repairs.
- Angel, ask 10 | Analyze 6,505 ms, Reconsider 2,054 ms, cached 26 / 8 ms. Model estimate changed from drop_off to high_interest. Both quotes verified on page 4. Both drafts passed the scanner. Rejected and confirmed the lock after restarting the HTTP server.
- Seed VC, ask 10 | Analyze 4,646 ms, Reconsider 1,491 ms, cached 11 / 7 ms. Model estimate changed from confused to high_interest. Both quotes verified on page 6. Both slide fixes were null. Approved the edited revised draft, verified removal from priorities and confirmed the restart lock. No mail sent.
- Both final runs verified one-time demo claim, ranking, wrong deck and owner denial, immutable observations, cached repeats with zero extra model calls, 409 after decision and isolated deck deletion cascade. These are single-run endpoint timings, not founder time savings.
- Earlier runs exposed an invalid revision (502, exact offending field unknown), a completed reading with a non-null fix (502), intrusive drafts and invented source or region abbreviations. Updated ACT guidance, validation and cache version v3. Kept strict checks and retry semantics.

## Next exact step
Merge the Lane A demo mount and rehearsal fixes via PR. Confirm both S3 entries and code ancestry on fresh main, then run A7 and publish S4 evidence. This lane rehearsal does not close A7.

## Known issues/blockers
Main at fd14d31 lacks the A6 demo mount. Large-deck upload latency remains unmeasured. Verified quotes only confirm text presence. Groq sometimes overstates a snapshot as a permanent exit or confuses founder and viewer. Require founder review. The abbreviation check can reject valid shorthand absent from the excerpt and cannot verify every claim. Lane B should align edited-draft warnings with the new server checks for “I noticed” and “held attention” variants.

## How to run/test
From root on Node >=22.13.0 use `npm ci` on fresh checkout, `npm test`, `npm run dev`. For A6 and A6r run `node --experimental-strip-types --test test/agent-routes.test.js test/agent-reconsider.test.js`. Local default http://127.0.0.1:3000.

## Env setup state
Root .env.example has blank settings. For live analysis, set LLM_PROVIDER, LLM_MODEL and the corresponding key or loopback OLLAMA_BASE_URL in ignored .env. Use a verified free project or installed local open-weight model. Leave LLM_FALLBACK empty unless providers accept the same model ID. Run `node --env-file=.env --experimental-strip-types server.ts`. Keep PORT commented unless supplying a value.
