# Lane A · Agent core

## Current status
SanjaySagarReddy owns agent/lane-a-sanjay. A0 through A7 are complete. S1 merged via PR #2 at 5ce3616. S2 merged via PR #4 at 31be3ef. S3 confirmed at ab86c94. S4 confirmed at 2158361.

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

## A7 · combined backend integration · Dec 17, 2026
- Confirmed both S3 entries on origin/main. PR #11 at ab86c94 includes Lane A 7da2ee2 and PR #10 at fd14d31 with Lane B 43fd5a9. Verified required ancestry and fast-forwarded Lane A. Both typechecks and all 104 tests passed on the unmodified merge with Node 22.13.1.
- S4 | Lane A backend integration | ab86c94 live run, 35db734 HTTP regression | Both typechecks and 105 tests passed after adding the regression. No production code or dependency changes.
- Three isolated Northstar Pantry seeds, one-time HTTP claims, ranked Partner / Seed VC / Angel. Groq openai/gpt-oss-120b on Free, no fallback or mocks. Eight live calls, 9,798 reported tokens. Ask page 10. Single-run endpoint times include first-use PDF extraction. No messages sent.
- Partner return | Analyze 5,050 ms, cached 15 ms. Two verified quotes. No slide fix. Approved edited original.
- Seed VC | Analyze 3,559 ms, Reconsider 1,678 ms, cached 9 / 8 ms. One verified quote per version. No slide fix. Approved edited revision.
- Angel | Analyze 4,844 ms, Reconsider 1,959 ms, cached 12 / 4 ms. One verified quote per version. Slide 4 fix. Rejected both.
- Verified wrong-owner and wrong-deck denial, frozen observations, repeated cache hits without inference, removal from priorities, retained traces and decision locks after HTTP server restart, and deletion cascades in the isolated stores. The route regression also checks a different owned deck survives. Browser clipboard and UI rehearsal belong to B7.

## Integration review · Dec 17, 2026
- S4 | Combined backend and browser rehearsal | A7 PR #12 ca4f481 and B7 PR #13 2158361 | Confirmed both STATE records, checked B7 completion and verified 35db734, 1d01d73, f4d6c6c and e238a59 ancestry on main. B7 records live Groq, cached repeats, ranked sessions, verified quotes, revised approval, native paste, clipboard fallback, rejection, restart locks and owner isolation.
- Synced main e3e1ab9 including the B8 documents from PR #14 at 8b67ded. Node 22.13.1 passed both typechecks and all 106 tests. Matched manual and assisted review time remains unmeasured.
- Clean setup on Sanjay's machine | Exported tracked files from e3e1ab9 into a new temporary directory without local credentials or dependencies. npm ci, both typechecks and all 106 tests passed. The 14 demo tests also passed separately with the generated fictional PDF, real HTTP and simulated inference.
- A8 | Cut the optional second provider rehearsal. No Gemini key or installed Ollama model was available. Groq remains the only live-tested provider. No changes to .env or dependencies.

## PDF.js maintenance · Dec 17, 2026
- Sanjay approved updating pdfjs-dist 5.7.284 to 6.2.108 for [GHSA-hq66-cqwq-w95j](https://github.com/advisories/GHSA-hq66-cqwq-w95j). The lockfile resolves optional @napi-rs/canvas to 1.2.1. No new direct dependencies.
- Node 22.13.1 passed both typechecks and 106 tests including upload, extraction, blank pages and unchanged bytes. Repeated with npm ci in a fresh temporary export using the patched manifests. Browser loaded the ten-page Northstar Pantry PDF, navigated to slides 4, 7 and 10 and displayed text and artwork with no console errors or warnings.
- PR #15 merged at 39514b7. PR #17 merged at 01bd7ef and updates the README warning with Sanjay's approval and the runtime section of AGENT_MAP to match the 6.2.108 lockfile. No runtime or dependency change.
- npm semver confirmed both engine ranges accept Node 23. An isolated export passed npm ci --engine-strict on Node 23.11.1. Both typechecks and all 106 tests passed on Node 22.13.1 and 23.11.1.

## Submission review · Dec 17, 2026
- Synced main 01bd7ef. No open GitHub issues or PRs at review. Six successful Actions runs, no reported checks on the merge commit. Both local typechecks and 106 tests passed on Node 22.13.1.
- B5 follow-up | Sanjay approved the Lane A fix for edited original and revised drafts. Both UI regressions failed before the fix and passed afterward. The panel now matches the server on “noticed” and “held attention” variants. Clean edits require fresh confirmation. Both typechecks and 108 tests passed on Node 22.13.1.
- Next, time the matched Angel reviews in DEMO.md and verify the video link and English entry. PR #19 removed the README disclosure, breaking one demo link. Sanjay deferred that item. Revisit before submitting.
## Known issues/blockers
Large-deck upload latency remains unmeasured. Quotes verify text presence only. Groq can overstate a snapshot as a permanent exit or infer a request from reaching the ask slide. Require founder review. Abbreviation checks may reject valid shorthand.

## How to run/test
From root on Node >=22.13.0 use `npm ci` on fresh checkout, `npm test`, `npm run dev`. For A6 and A6r run `node --experimental-strip-types --test test/agent-routes.test.js test/agent-reconsider.test.js`. Local default http://127.0.0.1:3000.

## Env setup state
Root .env.example has blank settings. For live analysis, set LLM_PROVIDER, LLM_MODEL and the corresponding key or loopback OLLAMA_BASE_URL in ignored .env. Use a verified free project or installed local open-weight model. Leave LLM_FALLBACK empty unless providers accept the same model ID. Run `node --env-file=.env --experimental-strip-types server.ts`. Keep PORT commented unless supplying a value.
