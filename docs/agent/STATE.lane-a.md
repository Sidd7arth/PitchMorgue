# Lane A · Agent core

## Current status
SanjaySagarReddy owns agent/lane-a-sanjay. A0 and A1 are complete on this branch. A2 is next. S1 requires A1, A2 and A2p merged into main.

## Completed tasks
- S0 | v2 schema, routes, types, env and three fixtures | PR #1 merged at 64c847f | confirmed 10363fc is an ancestor
- A0 | Blank server env template and local ignore rules verified. Zero new dependencies. Installed packages match both manifests. PDF.js 5.7.284 legacy import, both typechecks and workflow test passed on Node 22.13.1.
- A1 | Exported the v2 types in src/agent/contracts.ts. openStore initializes nullable recipient columns, agent_slides, agent_insights and the agent_decision index in one transaction. No new dependencies. Both typechecks and all four tests passed, including fixture compatibility, fresh and legacy reopen, revision persistence, cache and decision uniqueness, and cascading deletes.

## In progress
None. A1 implements the agreed contract without changes. Existing report and link APIs still use their pre-agent shapes.

## Next exact step
Start A2 in TASKS.lane-a.md. Read the HTTP contract and src/agent/contracts.ts. Expose session IDs in the owner report and handle optional recipient metadata for new and legacy links. Test bounds, round trips and ownership in test/agent-links.test.js. Leave ranking to A2p.

## Known issues/blockers
Free provider/model access unverified. Server PDF.js import passed, extraction unverified. B2 supplies claim handler before mount.

## How to run/test
From root on Node >=22.13.0 use `npm ci` on fresh checkout, `npm test`, `npm run dev`. For A1 alone run `node --experimental-strip-types --test test/agent-schema.test.js`. Local default http://127.0.0.1:3000.

## Env setup state
Root .env.example has blank settings. For local use copy it to .env and run `node --env-file=.env --experimental-strip-types server.ts`. Keep PORT commented unless supplying a value. No credentials needed for A2.
