# Lane B · Product surface

## Current status
Sidd7arth owns agent/lane-b-sidd7arth. Phase 2 approved. B1 complete from merged main 5ce3616 on Dec 17, 2026.

## Completed tasks
- S0 | Frozen v2 schema, routes, types, env and three fixtures | PR #1 merged at 64c847f | Confirmed 10363fc is an ancestor of origin/main. Compared all three fixtures with the contract.
- S1 | Schema, revision types, recipient metadata, reading IDs and ranked priorities | PR #2 merged at 5ce3616 | Confirmed b7f65ca ancestry and Lane A evidence for A1, A2 and A2p. Merged baseline passed both typechecks and 51 tests.
- B1 | public/agent-client.js and test/agent-ui.test.js | Both typechecks and all 60 tests passed, including nine new client tests with injected fetch, all three fixtures and zero live model calls. Zero new dependencies.

## In progress
None. createAgentClient(deckId, fetchImpl) exposes getReport (sessions and priorities), getInsight, analyze, reconsider and decide. AgentApiError.status retains HTTP errors including 409. The dashboard mount belongs to B6.

## Next exact step
B2 only. Sync the lane per AGENTS.md. Implement claimDemo(context: RouteContext): Promise<void> in src/agent/demo/claim.ts and direct gate tests in test/agent-demo.test.js. Follow AGENT_SPEC.md Local demo. Record S2 with checks and publish a PR. Sanjay mounts the route in A6 after S2 merges.

## Known issues/blockers
No B1 or B2 blocker. S2 is pending. The demo route is unavailable until the B2 handler and Lane A mount land. S3 needs the remaining service and UI evidence.

## How to run/test
Node 22.16.0 verified. Installed dependencies matched the manifests. On fresh checkouts use `npm ci`. Run `npm test` for both typechecks and all tests, or `node --experimental-strip-types --test test/agent-ui.test.js` for B1.

## Env setup state
B1 uses native fetch in the browser and injected responses in tests. No credentials needed. Live provider access and second-machine rehearsal remain unverified.
