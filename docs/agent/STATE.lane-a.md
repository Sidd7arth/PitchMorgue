# Lane A · Agent core

## Current status
Planning complete on agent/plan. No implementation. Await user approval, lane assignment and plan merge. This file is the lane's current record.

## Completed tasks
- Phase 1 baseline and contract review prepared. No Phase 2 boxes checked.
- S0 | schema, routes, types, env and fixtures frozen on approval + merge only | agent/plan | baseline npm test passed on ef0b552

## In progress
None. No release gate beyond S0 prepared.

## Next exact step
After S0, branch from updated main as agent/lane-a-name and start A0 in TASKS.lane-a.md. Confirm installed packages, prepare blank env template and record zero new dependencies.

## Known issues/blockers
Free provider/model access unverified. Server PDF.js import passed, extraction unverified. B2 supplies claim handler before mount.

## How to run/test
From root on Node >=22.13.0 use `npm ci` on fresh checkout, `npm test`, `npm run dev`. Local default http://127.0.0.1:3000. See AGENT_SPEC.md for planned env-file launch.

## Env setup state
No env changes in Phase 1. Keys and quota unverified. No secrets in docs. A0 owns template.
