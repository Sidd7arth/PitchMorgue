# Lane A · Agent core

## Current status
SanjaySagarReddy owns agent/lane-a-sanjay. A0 through A2p are complete. S1 takes effect on merge to main. Lane B can then pull main and verify the demo seed and link form against the live owner APIs.

## Completed tasks
- S0 | v2 schema, routes, types, env and three fixtures | PR #1 merged at 64c847f | confirmed 10363fc is an ancestor
- A0 | Blank server env template and local ignore rules verified. Zero new dependencies. Installed packages match both manifests. PDF.js 5.7.284 legacy import, both typechecks and workflow test passed on Node 22.13.1.
- A1 | Exported the v2 types in src/agent/contracts.ts. openStore initializes nullable recipient columns, agent_slides, agent_insights and the agent_decision index in one transaction. No new dependencies. Both typechecks and all four tests passed, including fixture compatibility, fresh and legacy reopen, revision persistence, cache and decision uniqueness, and cascading deletes.
- A2 | Owner link POST and GET support nullable recipientName and recipientFirm. Report sessions include readings.id. Both typechecks and all seven tests passed, including label-only compatibility, input limits, owner isolation, public metadata and return visits. Zero new dependencies.
- A2p | Owner reports return up to three priorities from the latest 100 sessions. Fixture order is Partner (return), Seed VC (sustained), Angel (early_stop). No new dependencies.
- S1 | Schema and revision types, recipient metadata, report session IDs and ranked priorities | A1 6ebab39, A2 9fae045, A2p 82abbc3 | Both typechecks and 12 tests passed, including legacy DB reopen, fixture compatibility, owner isolation, ranking ties, privacy and zero model calls.

## In progress
None. S1 evidence is recorded above. No changes to the frozen contract.

## Next exact step
Start A3 in TASKS.lane-a.md. Read Observe and analyze steps 1–2 in AGENT_SPEC.md. Implement src/agent/pdf.ts and src/agent/telemetry.ts, hook upload in src/decks.ts and cover extraction and session facts in test/agent-observe.test.js.

## Known issues/blockers
Free provider/model access unverified. Server PDF.js import passed, extraction unverified. B2 supplies claim handler before mount.

## How to run/test
From root on Node >=22.13.0 use `npm ci` on fresh checkout, `npm test`, `npm run dev`. For A2p alone run `node --experimental-strip-types --test test/agent-priority.test.js`. Local default http://127.0.0.1:3000.

## Env setup state
Root .env.example has blank settings. For local use copy it to .env and run `node --env-file=.env --experimental-strip-types server.ts`. Keep PORT commented unless supplying a value. No credentials needed for A3.
