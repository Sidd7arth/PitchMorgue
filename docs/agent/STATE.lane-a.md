# Lane A · Agent core

## Current status
SanjaySagarReddy owns agent/lane-a-sanjay. A0 is complete. A1 can start on this branch. S1 requires A1, A2 and A2p merged into main.

## Completed tasks
- S0 | v2 schema, routes, types, env and three fixtures | PR #1 merged at 64c847f | confirmed 10363fc is an ancestor
- A0 | Blank server env template and local ignore rules verified. Zero new dependencies. Installed packages match both manifests. PDF.js 5.7.284 legacy import, both typechecks and workflow test passed on Node 22.13.1.

## In progress
None. Contract update for both lanes — report.priorities, diagnosis.alternative, POST /reconsider, insight.revision, approval version and selectedVersion. See AGENT_SPEC.md and DECISIONS.md.

## Next exact step
Start A1 in TASKS.lane-a.md. Read the persistence and wire types sections of AGENT_SPEC.md and all three fixtures. Implement src/agent/contracts.ts and src/agent/schema.ts, hook openStore in src/store.ts and test with test/agent-schema.test.js.

## Known issues/blockers
Free provider/model access unverified. Server PDF.js import passed, extraction unverified. B2 supplies claim handler before mount.

## How to run/test
From root on Node >=22.13.0 use `npm ci` on fresh checkout, `npm test`, `npm run dev`. Local default http://127.0.0.1:3000. See AGENT_SPEC.md for planned env-file launch.

## Env setup state
Root .env.example has blank settings. For local use copy it to .env and run `node --env-file=.env --experimental-strip-types server.ts`. Keep PORT commented unless supplying a value. No credentials needed for A1.
