# B · Product surface

One checkbox per fresh session. Paths are repo-relative. Every task also owns docs/agent/STATE.lane-b.md, docs/agent/TASKS.lane-b.md, conditional docs/agent/HANDOFF.lane-b.md and append-only docs/agent/DECISIONS.md. Run npm test on each change. All required unless marked cuttable. See [gates](TASKS.md).

- [ ] **B1 · fixture client** (40 min, S0). Files `public/agent-client.js`, `test/agent-ui.test.js`. Done when checked JSDoc client sends exact GET/analyze/decision requests, handles errors and consumes both fixtures through injected test fetch without any runtime mock or model call.
- [ ] **B2 · demo claim** (45 min, S0). Files `src/agent/demo/claim.ts`, `test/agent-demo.test.js`. Done when exported claimDemo works directly against original decks schema, rejects disabled, remote, wrong method, arbitrary ID and second claims, preserves real owners. Publish S2 for A.
- [ ] **B3 · seeded narrative** (60 min, S0, S1 for DB verification). Files `scripts/agent/seed.ts`, `test/agent-demo.test.js`. Done when generated PDF has ten selectable pages with spec excerpts, three links, four ordered readings, correct per-slide sums and one return. Verify isolation, rerun guard and claim with temp DB.
- [ ] **B4 · trace panel** (65 min, B1). Files `public/agent-panel.js`, `public/agent.css`, `test/agent-ui.test.js`. Done when fixture supplies exact four headings and footer, facts, excerpts, confidence, tick/warning, telemetry-only and error states. Untrusted strings use textContent. Test no auto-analyze.
- [ ] **B5 · review controls** (55 min, B4). Files `public/agent-panel.js`, `public/agent-client.js`, `public/agent.css`, `test/agent-ui.test.js`. Done when ask input, disclosure, explicit Analyze, edit/count, flagged draft, approve then copy, clipboard denial, reject, duplicate and 409 reload work against injected responses. Locked controls persist on saved result.
- [ ] **B6 · mount and metadata** (45 min, B5, S1 for live checks). Files `public/deck.js`, `public/client.js`, `public/index.html`, `public/agent.css`. Done when optional name/firm post, old links still work, session ID mounts panel, refresh does not analyze or misassociate a session, narrow screen and keyboard checks pass. Publish B side of S3 after B3.
- [ ] **B7 · combined rehearsal** (45 min, S3). Files `docs/agent/DEMO.md`, `test/agent-demo.test.js`. Done when real claim, three stories, verified evidence, edit/copy, reject, lock after reload, clipboard fallback and no automatic calls checked. Write reproducible shot list and publish B side of S4. Return defects to owning task.
- [ ] **B8 · submission** (55 min, S0 for draft, S4 for results). Files `README.md`, `docs/agent/DEMO.md`. Done when clean setup, env, privacy, limitations, attribution check and demo commands verified. Include **Time-Saved Report** with matched manual vs assisted diagnosis + email + slide fix through review, n [ ], manual [ ] s, assisted [ ] s including latency, difference [ ] s, cache state [ ]. **Human Judgment** records original [ ], edit/reject [ ], rationale [ ], final decision [ ]. Use actual measurements only, label missing values unmeasured. Record demo outside Git.
- [ ] **B9 · polish** (20 min, B6, cuttable before freeze). Files `public/agent.css`. Done when extra narrow-screen spacing reviewed without changing existing dashboard styles, or marked cut with reason.

## B8 submission checklist

Use the [official requirements](https://ai-agents-founders-hetic-26.devpost.com/) and [rules §2](https://ai-agents-founders-hetic-26.devpost.com/rules). Submit before Dec 18, 17:00 Paris / 21:30 IST despite the later page banner.

- [ ] English Devpost page, public repository with install steps and a no-cost test environment. Verify a clean checkout with fictional data on the other machine. Never publish credentials.
- [ ] YouTube or Vimeo video ≤3 minutes showing a complete run, evidence review and a founder decision. Show why the founder edits or rejects a suggestion.
- [ ] Architecture diagram in README covering owner checks, SQLite, PLAN, slide lookup, ACT, verification and human review.
- [ ] AI Disclosure Statement covering each tool, model, provider, role, plan and estimated calls or tokens per run. Include Codex development assistance separately from runtime inference. Report cache hits and retry behavior accurately.
- [ ] Time-Saved Report and Human Judgment evidence per B8. Responsible AI section covering data, privacy, bias, limitations and failure cases. Declare reused components.
