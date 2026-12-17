# Lane B · Product surface

## Current status
Sidd7arth owns agent/lane-b-sidd7arth. B1 merged in PR #3 at 1ea8997. B2 merged in PR #4 at 31be3ef, confirming S2 on main. B3 merged in PR #5 at df076a8. B4 merged in PR #6 at 971bda6. B4p merged in PR #7 at d75b3b7. B5 complete on the lane as of Dec 17, 2026.

## Completed tasks
- S0 | Frozen v2 schema, routes, types, env and three fixtures | PR #1 merged at 64c847f | Confirmed 10363fc is an ancestor of origin/main. Compared all three fixtures with the contract.
- S1 | Schema, revision types, recipient metadata, reading IDs and ranked priorities | PR #2 merged at 5ce3616 | Confirmed b7f65ca ancestry and Lane A evidence for A1, A2 and A2p. Merged baseline passed both typechecks and 51 tests.
- B1 | public/agent-client.js and test/agent-ui.test.js | Both typechecks and all 60 tests passed, including nine new client tests with injected fetch, all three fixtures and zero live model calls. Zero new dependencies.
- S2 | B2 exports claimDemo(context: RouteContext): Promise<void> from src/agent/demo/claim.ts | cc206d9 | Both typechecks and 68 tests passed. Eight direct tests cover the original decks schema, flag, method, socket and Host gates, arbitrary IDs and owners, secure cookies, missing or duplicate seeds, repeat and competing claims, and preservation of real owners. Isolated loopback HTTP with openStore returned 200 then 404 and stored the expected owner digest.

- B3 | scripts/agent/seed.ts and test/agent-demo.test.js | All 73 tests and both project typechecks passed. The seed also passed a separate strict TypeScript check. Rendered and inspected ten selectable slides. Five new tests cover isolation, text, direct claim, fixture order, dwell, ranking, reruns and rollback. The report ranks Partner (return), Seed VC (sustained), Angel (early_stop). Four readings use three links. The first Analyze will populate slide text.
- B4 | public/agent-panel.js exports createTracePanel. public/agent.css scopes the responsive layout. The B1 client loads one saved insight by reading ID on open or retry. B6 will mount the panel and stylesheet.
- B4 verification | Both typechecks and 79 tests passed. Six new tests in test/agent-ui.test.js cover the four headings and footer, telemetry and caveats, excerpts, confidence, evidence warnings, text safety, telemetry-only mode, empty results and GET-only retries with snapshot retention. Isolated Chrome checks at 1050 and 375 px covered keyboard expansion, ten dwell meters, narrow layout, untrusted text and GET-only loads. Zero new dependencies.

- B4p | public/agent-priority.js exports createPriorityList(report, onReview). It returns a section in server order or null when there are no matching readings. Review passes the exact reading ID to onReview. B6 will mount above Recent sessions, focus the matching panel and refresh after decisions. Responsive rules live in public/agent.css.
- B4p verification | Both typechecks and all 82 tests passed. Three new tests in test/agent-ui.test.js cover fixture order, all four reasons and suggestions, duplicate labels and times, literal markup, empty lists, missing IDs and Review without inference. Isolated Chrome checks covered Tab, Enter, Space, exact IDs and long labels at 320, 375, 720 and 1000 px. Zero new dependencies.

- B5 | createTracePanel(session, client, { pages, writeText }) accepts optional settings. B6 should pass the deck page count for first-use ask validation. writeText defaults to the browser clipboard. Analyze is explicit and discloses provider data. Editing requires a fresh topic check. Only a successful approval copies finalEmail. Locked approvals support manual copy and Copy again. A 409 reloads by GET and blocks stale writes if that read fails.
- B5 verification | Both typechecks and all 91 tests passed. Nine new injected-response tests in test/agent-ui.test.js cover optional ask validation, caching, preserved edits, draft limits and tracking warnings, duplicate requests, approval, clipboard denial, rejection, invalid responses, 409 recovery and locked reload. Isolated Chrome checks at 1000 and 375 px verified keyboard activation, validation, exact requests, selected read-only fallback and repeat copy with a simulated clipboard. Zero new dependencies.

## In progress
None.

## Next exact step
B5r (disagreement) is next and has not started. Sync per AGENTS.md and read the next checkbox in TASKS.lane-b.md.

## Known issues/blockers
No B5 blocker. S3 remains pending until A6, A6r and B3 through B6 are merged with endpoint, seed and dashboard evidence. The B3 tests call claimDemo and reportRoute directly. B4 through B5 used fixture data in isolation. B5 handles original draft approval. Keep browser warnings aligned with Lane A's authoritative approval checks in src/agent/verify.ts.

## How to run/test
Node 22.16.0 verified. On fresh checkouts use `npm ci`. Run `npm test` for both typechecks and the full suite. Run `node --experimental-strip-types --test test/agent-ui.test.js` for the 27 client and UI checks or substitute test/agent-demo.test.js for the 13 demo checks.
From the repository root run `node --env-file=.env --experimental-strip-types scripts/agent/seed.ts`. Use the same isolated directory for the server. Claim the outstanding demo before seeding again. Use ask page 10.

## Env setup state
Local seed requires NODE_ENV=development, AGENT_DEMO=1 and a dedicated PITCHMORGUE_DATA_DIR below data/ (for example data/demo). Disable the demo flag after claiming. Tests used temporary stores and synthetic data. No model calls or persistent environment changes. Live provider access and second-machine rehearsal remain unverified.
