# Lane B · Product surface

## Current status
Sidd7arth owns agent/lane-b-sidd7arth. B1 merged in PR #3 at 1ea8997. B2 merged in PR #4 at 31be3ef, confirming S2 on main. B3 merged in PR #5 at df076a8. B4 merged in PR #6 at 971bda6. B4p merged in PR #7 at d75b3b7. B5 merged in PR #8 at c9c4643. B5r merged in PR #9 at 820e630. B6 merged in PR #10 at fd14d31. B7 browser checks complete on the lane as of Dec 17, 2026.

## Completed tasks
- S0 | Frozen v2 schema, routes, types, env and three fixtures | PR #1 merged at 64c847f | Confirmed 10363fc is an ancestor of origin/main. Compared all three fixtures with the contract.
- S1 | Schema, revision types, recipient metadata, reading IDs and ranked priorities | PR #2 merged at 5ce3616 | Confirmed b7f65ca ancestry and Lane A evidence for A1, A2 and A2p. Merged baseline passed both typechecks and 51 tests.
- B1 | public/agent-client.js and test/agent-ui.test.js | Both typechecks and all 60 tests passed, including nine new client tests with injected fetch, all three fixtures and zero live model calls. Zero new dependencies.
- S2 | B2 exports claimDemo(context: RouteContext): Promise<void> from src/agent/demo/claim.ts | cc206d9 | Both typechecks and 68 tests passed. Eight direct tests cover the original decks schema, flag, method, socket and Host gates, arbitrary IDs and owners, secure cookies, missing or duplicate seeds, repeat and competing claims, and preservation of real owners. Isolated loopback HTTP with openStore returned 200 then 404 and stored the expected owner digest.

- B3 | scripts/agent/seed.ts and test/agent-demo.test.js | All 73 tests and both project typechecks passed. The seed also passed a separate strict TypeScript check. Rendered and inspected ten selectable slides. Five new tests cover isolation, text, direct claim, fixture order, dwell, ranking, reruns and rollback. The report ranks Partner (return), Seed VC (sustained), Angel (early_stop). Four readings use three links. The first Analyze will populate slide text.
- B4 | public/agent-panel.js exports createTracePanel. public/agent.css scopes the responsive layout. The B1 client loads one saved insight by reading ID on open or retry.
- B4 verification | Both typechecks and 79 tests passed. Six new tests in test/agent-ui.test.js cover the four headings and footer, telemetry and caveats, excerpts, confidence, evidence warnings, text safety, telemetry-only mode, empty results and GET-only retries with snapshot retention. Isolated Chrome checks at 1050 and 375 px covered keyboard expansion, ten dwell meters, narrow layout, untrusted text and GET-only loads. Zero new dependencies.

- B4p | public/agent-priority.js exports createPriorityList(report, onReview). It returns a section in server order or null when there are no matching readings. Review passes the exact reading ID to onReview. Responsive rules live in public/agent.css.
- B4p verification | Both typechecks and all 82 tests passed. Three new tests in test/agent-ui.test.js cover fixture order, all four reasons and suggestions, duplicate labels and times, literal markup, empty lists, missing IDs and Review without inference. Isolated Chrome checks covered Tab, Enter, Space, exact IDs and long labels at 320, 375, 720 and 1000 px. Zero new dependencies.

- B5 | createTracePanel(session, client, { pages, writeText }) accepts optional settings. B6 passes the deck page count for first-use ask validation. writeText defaults to the browser clipboard. Analyze is explicit and discloses provider data. Editing requires a fresh topic check. Only a successful approval copies finalEmail. Locked approvals support manual copy and Copy again. A 409 reloads by GET and blocks stale writes if that read fails.
- B5 verification | Both typechecks and all 91 tests passed. Nine new injected-response tests in test/agent-ui.test.js cover optional ask validation, caching, preserved edits, draft limits and tracking warnings, duplicate requests, approval, clipboard denial, rejection, invalid responses, 409 recovery and locked reload. Isolated Chrome checks at 1000 and 375 px verified keyboard activation, validation, exact requests, selected read-only fallback and repeat copy with a simulated clipboard. Zero new dependencies.

- B5r | public/agent-panel.js and public/agent.css compare original and revised diagnoses, alternatives, evidence and actions in the same panel. Founder context is separate from evidence. Only explicit Reconsider submits a trimmed 1–500 character note. public/agent-client.js checks the returned insight and context. Edits stay in memory per version for the current insight. Approval requires a version and fresh topic check. Reject locks both. Locked reloads show both traces and the approved version when applicable.
- B5r verification | Both typechecks and all 101 tests passed. Ten new tests in test/agent-ui.test.js cover disclosure, cancellation, input bounds, one explicit POST, failure and retry, conflicts, original approval after failure, independent edits, both approvals, rejection and locked reload. Isolated Chrome at 1000 and 375 px verified keyboard selection, request bodies, comparison layout, manual copy fallback and reload with fixtures and a simulated clipboard. Zero new dependencies.

- B6 | public/deck.js mounts priorities above Recent sessions and one panel per reading ID. It refreshes the report after decisions and revocations and ignores stale responses. public/client.js preserves label-only requests and trims optional recipient fields. public/index.html loads public/agent.css for the responsive form and session rows.
- S3 | Lane B seeded dashboard, metadata, ranked Review and session controls | B3 4d3738f, B6 3720112 | Both typechecks and 101 tests passed. Isolated Chrome with a temporary B3 seed and real HTTP routes verified Partner / Seed VC / Angel order, four readings on three links, label-only and recipient POSTs, owner-only recipient display, public metadata and PDF access, Enter/Space focus and layout from 320 to 1160 px.
- S3 checks | A fifth reading with a duplicate label preserved the original Angel draft on refresh. Approval and rejection each removed Angel from the priorities. A failed refresh kept edits and a delayed report could not restore old priorities. Revoking the other ranked links hid the list and kept all visits. No Analyze or Reconsider calls and zero new dependencies.
- S3 confirmed | Fresh origin/main ca4f481 | Verified both STATE entries and ancestry of A6 demo cf8dffb, A6r 1e5427e, B3 through B6 including B4p and B5r, and B6 evidence 43fd5a9. PR #11 ab86c94 brought in A6. PR #12 added A7 evidence 1d01d73 and HTTP regression 35db734. Both typechecks and the 105-test baseline passed.

## B7 · Dec 17, 2026
- S4 | Lane B combined dashboard rehearsal and reproducible shot list | ca4f481 browser run, f4d6c6c regression and docs/agent/DEMO.md | Both typechecks and 106 tests passed with Node 22.16.0. No new dependencies. Lane A's live Groq A7 evidence is merged in PR #12.
- Chrome used isolated Northstar Pantry seeds, real HTTP claim and SQLite, and injected provider replies. Partner, Seed VC and Angel in order with ask 10. Three PLAN, three ACT and one revised ACT. Identical repeats added no calls. Verified 1, 1, 2 and 2 quotes respectively including Angel revision. No automatic analysis or reconsideration.
- Founder challenge, separate drafts, explicit version choice and renewed topic check passed. Headless Chrome pasted the saved edited revision exactly. Simulated clipboard denial selected the full read-only email and Copy again worked. Reject copied nothing. Partner remained ranked. Locked reload and restart, repeat claim 404, foreign owner 404 and competing decision 409 passed.

- S4 | Lane B live browser rehearsal | e238a59 on ca4f481 | Headless Chrome, fresh B3 seed, real HTTP claim, Groq openai/gpt-oss-120b with no fallback or model mocks. All seven calls succeeded with 8,032 reported tokens. Partner, Seed VC, Angel and the Angel revision had 2, 2, 1 and 1 verified quotes. All Analyze repeats and the identical revision were cached. No automatic inference.
- Live checks | Approved the edited Angel revision, verified exact native paste and selected manual fallback on simulated denial, rejected Seed VC without copy and retained both locks on reload and restart. Repeat claim and foreign owner returned 404, duplicate decision 409. See DEMO.md for measurements and unsupported inferences about the timing of Mira's question and her intent.

## In progress
None.

## Next exact step
Verify B7 merge and both S4 producer entries on fresh origin/main before marking S4 ready. B8 has not started.

## Known issues/blockers
S4 remains pending until the B7 PR merges. Returned a warning mismatch to B5. The browser allowed “I noticed” and “held your attention” variants. The server rejected both with 422 before any copying. No B5 or Lane A files changed.

## How to run/test
Node 22.16.0 verified. On fresh checkouts use `npm ci`. Run `npm test` for both typechecks and the full suite. Run `node --experimental-strip-types --test test/agent-ui.test.js` for the 37 client and UI checks or substitute test/agent-demo.test.js for the 14 demo checks.
From the repository root run `node --env-file=.env --experimental-strip-types scripts/agent/seed.ts`. Use the same isolated directory for the server. Claim the outstanding demo before seeding again. Use ask page 10.

## Env setup state
Use docs/agent/DEMO.md for the isolated development setup. Keep keys server-side and disable AGENT_DEMO after claiming. The repeatable test uses temporary stores and simulated provider responses. Local Groq settings are in the ignored .env. The browser rehearsal used process-only demo flags and a temporary data directory.
