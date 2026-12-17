# Lane B · Product surface

## Current status
Sidd7arth owns agent/lane-b-sidd7arth. B1 merged in PR #3 at 1ea8997. B2 merged in PR #4 at 31be3ef, confirming S2 on main. B3 complete on the lane as of Dec 17, 2026.

## Completed tasks
- S0 | Frozen v2 schema, routes, types, env and three fixtures | PR #1 merged at 64c847f | Confirmed 10363fc is an ancestor of origin/main. Compared all three fixtures with the contract.
- S1 | Schema, revision types, recipient metadata, reading IDs and ranked priorities | PR #2 merged at 5ce3616 | Confirmed b7f65ca ancestry and Lane A evidence for A1, A2 and A2p. Merged baseline passed both typechecks and 51 tests.
- B1 | public/agent-client.js and test/agent-ui.test.js | Both typechecks and all 60 tests passed, including nine new client tests with injected fetch, all three fixtures and zero live model calls. Zero new dependencies.
- S2 | B2 exports claimDemo(context: RouteContext): Promise<void> from src/agent/demo/claim.ts | cc206d9 | Both typechecks and 68 tests passed. Eight direct tests cover the original decks schema, flag, method, socket and Host gates, arbitrary IDs and owners, secure cookies, missing or duplicate seeds, repeat and competing claims, and preservation of real owners. Isolated loopback HTTP with openStore returned 200 then 404 and stored the expected owner digest.

- B3 | scripts/agent/seed.ts and test/agent-demo.test.js | All 73 tests and both project typechecks passed. The seed also passed a separate strict TypeScript check. Rendered and inspected ten selectable slides. Five new tests cover isolation, text, direct claim, fixture order, dwell, ranking, reruns and rollback. Zero new dependencies.

## In progress
None. The real report ranks Partner (return), Seed VC (sustained), Angel (early_stop). Four readings use three links. The first Analyze will populate slide text.

## Next exact step
B4 is next and has not started. Sync per AGENTS.md, then use TASKS.lane-b.md and AGENT_SPEC.md to build the fixture-backed trace panel.

## Known issues/blockers
No B3 blocker. At 31be3ef Sanjay still owns the A6 demo route mount. The B3 tests call claimDemo and reportRoute directly. S3 remains pending until both lanes supply the remaining service and UI evidence.

## How to run/test
Node 22.16.0 verified. On fresh checkouts use `npm ci`. Run `npm test` or `node --experimental-strip-types --test test/agent-demo.test.js` for the 13 demo checks.
From the repository root run `node --env-file=.env --experimental-strip-types scripts/agent/seed.ts`. Use the same isolated directory for the server. Claim the outstanding demo before seeding again. Use ask page 10.

## Env setup state
Local seed requires NODE_ENV=development, AGENT_DEMO=1 and a dedicated PITCHMORGUE_DATA_DIR below data/ (for example data/demo). Disable the demo flag after claiming. Tests used temporary stores and synthetic data. No model calls or persistent environment changes. Live provider access and second-machine rehearsal remain unverified.
