# Lane A · Agent core

## Current status
SanjaySagarReddy owns agent/lane-a-sanjay. A0 through A2 are complete on this branch. A2p is next. S1 requires A1, A2 and A2p merged into main.

## Completed tasks
- S0 | v2 schema, routes, types, env and three fixtures | PR #1 merged at 64c847f | confirmed 10363fc is an ancestor
- A0 | Blank server env template and local ignore rules verified. Zero new dependencies. Installed packages match both manifests. PDF.js 5.7.284 legacy import, both typechecks and workflow test passed on Node 22.13.1.
- A1 | Exported the v2 types in src/agent/contracts.ts. openStore initializes nullable recipient columns, agent_slides, agent_insights and the agent_decision index in one transaction. No new dependencies. Both typechecks and all four tests passed, including fixture compatibility, fresh and legacy reopen, revision persistence, cache and decision uniqueness, and cascading deletes.

- A2 | Owner link POST and GET support nullable recipientName and recipientFirm. Report sessions include readings.id. Both typechecks and all seven tests passed, including label-only compatibility, input limits, owner isolation, public metadata and return visits. Zero new dependencies.

## In progress
None. The owner report still needs priorities before S1. No changes to the frozen contract.

## Next exact step
Start A2p in TASKS.lane-a.md. Read Investor priorities in AGENT_SPEC.md and fixtures/sessions.sample.json. Implement src/agent/priority.ts, add priorities to src/contracts.ts and src/reports.ts, then test ordering, deduplication and privacy in test/agent-priority.test.js. Include S1 evidence in the delivering PR.

## Known issues/blockers
Free provider/model access unverified. Server PDF.js import passed, extraction unverified. B2 supplies claim handler before mount.

## How to run/test
From root on Node >=22.13.0 use `npm ci` on fresh checkout, `npm test`, `npm run dev`. For A2 alone run `node --experimental-strip-types --test test/agent-links.test.js`. Local default http://127.0.0.1:3000.

## Env setup state
Root .env.example has blank settings. For local use copy it to .env and run `node --env-file=.env --experimental-strip-types server.ts`. Keep PORT commented unless supplying a value. No credentials needed for A2p.
