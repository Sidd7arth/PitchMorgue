# Lane B · Product surface

## Current status
Sidd7arth owns agent/lane-b-sidd7arth. B1 merged in PR #3 at 1ea8997. B2 complete on the lane as of Dec 17, 2026. S2 takes effect when B2 merges into main.

## Completed tasks
- S0 | Frozen v2 schema, routes, types, env and three fixtures | PR #1 merged at 64c847f | Confirmed 10363fc is an ancestor of origin/main. Compared all three fixtures with the contract.
- S1 | Schema, revision types, recipient metadata, reading IDs and ranked priorities | PR #2 merged at 5ce3616 | Confirmed b7f65ca ancestry and Lane A evidence for A1, A2 and A2p. Merged baseline passed both typechecks and 51 tests.
- B1 | public/agent-client.js and test/agent-ui.test.js | Both typechecks and all 60 tests passed, including nine new client tests with injected fetch, all three fixtures and zero live model calls. Zero new dependencies.
- S2 | B2 exports claimDemo(context: RouteContext): Promise<void> from src/agent/demo/claim.ts | cc206d9 | Both typechecks and 68 tests passed. Eight direct tests cover the original decks schema, flag, method, socket and Host gates, arbitrary IDs and owners, secure cookies, missing or duplicate seeds, repeat and competing claims, and preservation of real owners. Isolated loopback HTTP with openStore returned 200 then 404 and stored the expected owner digest.

## In progress
None. B2 uses currentOwner and a short SQLite transaction. Zero new dependencies. Sanjay can mount the exact POST /api/agent/demo/claim in A6 after confirming the S2 line on main.

## Next exact step
B3 is next and has not started. Sync the lane per AGENTS.md and follow TASKS.lane-b.md and the Local demo section of AGENT_SPEC.md. Use an isolated data directory for seed verification.

## Known issues/blockers
No B2 implementation blocker. The application route awaits Lane A's mount after S2. The HTTP check invoked the handler directly in a temporary server. S3 still needs the remaining service and UI evidence.

## How to run/test
Node 22.16.0 verified. On fresh checkouts use `npm ci`. Run `npm test` for both typechecks and all tests, or `node --experimental-strip-types --test test/agent-demo.test.js` for B2.

## Env setup state
B2 tests set NODE_ENV=development and AGENT_DEMO=1 only within test processes. No credentials or persistent environment changes. Live provider access and second-machine rehearsal remain unverified.
