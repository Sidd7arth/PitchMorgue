# Lane B · Product surface

## Current status
Sidd7arth owns this lane. Sanjay approved the v2 MVP scope. No feature work yet. Start after the agent/plan PR merges into main.

## Completed tasks
- Phase 1 baseline and contract review prepared. No Phase 2 boxes checked.
- S0 | v2 contract and three fixtures effective on plan merge | agent/plan | baseline npm test passed on ef0b552

## In progress
None. Contract update for both lanes — report.priorities, diagnosis.alternative, POST /reconsider, insight.revision, approval version and selectedVersion. See AGENT_SPEC.md and DECISIONS.md.

## Next exact step
After S0, branch from updated main as agent/lane-b-sidd7arth and start B1 in TASKS.lane-b.md. Read all three fixtures and build a checked client with test-injected responses.

## Known issues/blockers
S1 needed for live metadata and seed verification. Claim handler export must match spec. Verify free test setup on second machine.

## How to run/test
From root on Node >=22.13.0 use `npm ci` on fresh checkout, `npm test`, `npm run dev`. Local default http://127.0.0.1:3000. See AGENT_SPEC.md for planned env-file launch.

## Env setup state
No env changes in Phase 1. Keys and quota unverified. No secrets in docs. Use isolated demo data directory and local dev flags only after implementation.
