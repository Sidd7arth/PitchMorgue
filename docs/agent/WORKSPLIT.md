# Two people, two long-lived branches

Sanjay approved the MVP. Start after the plan PR merges to main.

|Owner|Branch|First task and MVP responsibilities|
|---|---|---|
|SanjaySagarReddy · A|`agent/lane-a-sanjay`|A0 then schema, ranking rules, AI pipeline, reconsideration and decision lock|
|Sidd7arth · B|`agent/lane-b-sidd7arth`|B1 fixture client then demo, priority list, context form, comparison and selection|

Use [the contract](AGENT_SPEC.md), [fixtures](fixtures/) and [sync list](TASKS.md). Budget about 7–8 hours per person including joint checks. Times are estimates.

## File ownership in Phase 2

|Single owner|Paths and responsibility|
|---|---|
|A · Agent core|All src/ except src/agent/demo/. Includes src/store.ts DB init, src/app.ts routing, src/decks.ts upload, src/links.ts metadata, src/contracts.ts and src/reports.ts report ID. Agent logic in src/agent/.|
|A · project infrastructure|server.ts, package.json, package-lock.json, tsconfig.json, any next.config.* (none needed), .gitignore, .gitattributes, AGENTS.md, .env.example, test/ except B tests below. All unlisted paths default to A, subject to task scope.|
|A · planning|docs/agent/AGENT_MAP.md, AGENT_SPEC.md, FEASIBILITY.md, WORKSPLIT.md, TASKS.md, fixtures/, all *.lane-a.md and DECISIONS.md stewardship.|
|B · Product surface|All public/ including public/deck.js dashboard mount and link form, public/client.js metadata transport, public/index.html, public/tsconfig.json, global base.css and workspace.css. Prefer isolated public/agent.css.|
|B · demo and evidence|src/agent/demo/, scripts/agent/, test/agent-demo.test.js, test/agent-ui.test.js, README.md, docs/agent/DEMO.md and all *.lane-b.md.|

No direct cross-lane edits. Ask the owner for a tiny dedicated commit and log the handoff. DECISIONS.md is the only shared append surface. A owns its format, each lane owns only its own new dated lines. Union merge may reorder lines. Check both entries survive. Never rewrite history there.

**Dependencies** — zero additions planned. Existing pdf-lib generates the demo, pdfjs-dist extracts, node:sqlite persists, native fetch calls models, node:test runs checks. A0 is the only deps window. If a dependency proves essential, agree and log it before work, A alone commits both manifests once as `A: deps for agent`. Otherwise record zero in STATE and skip empty commits.

## Parallel path

- A publishes types/schema and report/link changes first. B starts from sessions, insight and revised fixture JSON via injected test transport and independent JSDoc shapes, writes the claim handler without editing the router, then builds the UI. No browser import of docs or server modules. Use Node tests with synthetic data, never a default mock endpoint.
- B can prepare PDF and session arrays before S1. Only DB verification needs S1. A can implement analysis without the claim handler. Register claim after S2. If late, take the next independent task, review the other PR or rehearse the README.
- B hands A a tested claim handler. A hands B the routes. B switches tests to a real owner session at S4, keeping fixtures for regression. A checks persistence, revision races and provider behavior while B checks ranking, comparison, copy and lock UX.
- If ahead, review diffs, run black-box edge cases (wrong browser, blank deck, duplicate click, clipboard denied), share reproduction steps or help narrate and time the video. Only B edits demo docs. Only the owner patches failures.

## Git and clock

From clean main after S0, run `git pull --ff-only`, then `git switch -c agent/lane-a-sanjay` (Sanjay) or `git switch -c agent/lane-b-sidd7arth` (Sidd7arth). Publish with `git push -u origin HEAD`. Commit only owned paths with `A: ` or `B: ` prefix. Push anytime. Never push directly to main, force-push shared history, commit local env files or keys, or reformat unrelated lines.

Open small PRs to main after each Done when check. Use merge commits to keep long-lived branch ancestry. Every few hours and at handoffs run `git fetch origin` then `git merge origin/main` on published lanes. Rebase only unpublished commits. Check `git diff --name-only origin/main...HEAD` before PR. A merge plus producer STATE line signals readiness. If fixes are needed, keep the gate pending.

Dec 17 IST targets — S1 by 12:00, S2 by 13:00, S3 by 19:00. Integrate 19:00–21:00, fix blockers 21:00–22:00, freeze features and contracts at **22:00 IST**. Drop cuttable work before moving integration. Dec 18 rehearse, measure, record, review and submit by 19:30 IST target (deadline 21:30 IST / 17:00 Paris). After freeze allow evidence/docs and agreed release blockers only, rerun affected checks.
