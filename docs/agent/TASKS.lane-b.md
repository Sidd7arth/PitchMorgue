# B · Sidd7arth · Frontend and demo

One checkbox per fresh session. Paths are repo-relative. Every task also owns docs/agent/STATE.lane-b.md, docs/agent/TASKS.lane-b.md, conditional docs/agent/HANDOFF.lane-b.md and append-only docs/agent/DECISIONS.md. Run npm test on each change. All required unless marked cuttable. See [gates](TASKS.md).

- [x] **B1 · fixture client** (40 min, S0). Files `public/agent-client.js`, `test/agent-ui.test.js`. Done when checked JSDoc client sends exact GET/analyze/reconsider/decision requests, handles errors and consumes all three fixtures including priorities and versioned approval through injected test fetch without any runtime mock or model call.
- [x] **B2 · demo claim** (45 min, S0). Files `src/agent/demo/claim.ts`, `test/agent-demo.test.js`. Done when exported claimDemo works directly against original decks schema, rejects disabled, remote, wrong method, arbitrary ID and second claims, preserves real owners. Publish S2 for A.
- [x] **B3 · seeded narrative** (60 min, S0, S1 for DB verification). Files `scripts/agent/seed.ts`, `test/agent-demo.test.js`. Done when generated PDF has ten selectable pages with spec excerpts, three links, four ordered readings, correct per-slide sums and one return. Verify isolation, rerun guard and claim with temp DB.
- [x] **B4 · trace panel** (65 min, B1). Files `public/agent-panel.js`, `public/agent.css`, `test/agent-ui.test.js`. Done when fixture supplies exact four headings and footer, facts, excerpts, confidence, tick/warning, telemetry-only and error states. Untrusted strings use textContent. Test no auto-analyze.
- [x] **B4p · priority list** (30 min, B1). Files `public/agent-priority.js`, `public/agent.css`, `test/agent-ui.test.js`. Done when fixture order and reasons render, Review targets the correct reading ID without inference, blank list hides and duplicate labels remain distinct.
- [x] **B5 · review controls** (55 min, B4). Files `public/agent-panel.js`, `public/agent-client.js`, `public/agent.css`, `test/agent-ui.test.js`. Done when ask input, disclosure, explicit Analyze, edit/count, flagged draft, approve then copy, clipboard denial, reject, duplicate and 409 reload work against injected responses. Locked controls persist on saved result.
- [x] **B5r · disagreement** (45 min, B5). Files `public/agent-panel.js`, `public/agent-client.js`, `public/agent.css`, `test/agent-ui.test.js`. Done when alternate explanation, disclosure, cancel, context bounds and explicit Reconsider work with revised.sample.json. Compare both versions in place, preserve edits, require version selection, test failed revision, retry, rejection, approval and locked reload.
- [x] **B6 · mount and metadata** (45 min, B4p + B5r, S1 for live checks). Files `public/deck.js`, `public/client.js`, `public/index.html`, `public/agent.css`. Done when optional name/firm post, old links still work, ranked Review focuses the right panel, decisions refresh priorities, refresh does not analyze or misassociate a session, narrow screen and keyboard checks pass. Publish B side of S3 after B3.
- [x] **B7 · combined rehearsal** (45 min, S3). Files `docs/agent/DEMO.md`, `test/agent-demo.test.js`. Done when real claim, three stories in fixture rank order, founder challenge and version selection, verified evidence, edit/copy, reject, lock after reload, clipboard fallback and no automatic calls checked. Write reproducible shot list and publish B side of S4. Return defects to owning task.
- [x] **B8 · submission** (55 min, S0 for draft, S4 for results). Files `README.md`, `docs/agent/DEMO.md`. Done when clean setup, env, privacy, limitations, attribution check and demo commands verified. Include **Time-Saved Report** with matched manual vs assisted diagnosis + email + slide fix through review, n [ ], manual [ ] s, assisted [ ] s including latency, difference [ ] s, cache state [ ]. **Human Judgment** records original [ ], founder context [ ], revised interpretation [ ], chosen version [ ], edit/reject [ ], rationale [ ], final decision [ ]. Use actual measurements only, label missing values unmeasured. Record demo outside Git.
- [x] **B9 · polish** (20 min, B6, cuttable before freeze). Files `public/agent.css`. Done when extra narrow-screen spacing reviewed without changing existing dashboard styles, or marked cut with reason.

## Founder Inbox · approved Dec 17

One task per session before the 22:00 IST freeze. Keep the existing API, owner checks and explicit inference. Each task includes targeted regression tests, npm test, browser checks and screenshots outside Git.

- [x] **B10 · design system and deck library** — public/index.html, public/base.css, public/workspace.css, public/library.js, public/workspace.js and test/agent-ui.test.js. Explain the AI workflow, polish upload, preserve private navigation and verify empty and populated states.
- [x] **B11 · Founder Inbox dashboard** — public/deck.js, public/agent-priority.js, public/workspace.css, public/agent.css and UI tests. Server-ranked queue and selected reading precede detailed analytics. Share controls, refresh, reading identity and metrics verified.
- [x] **B12 · AI analysis** — public/agent-panel.js, public/agent.css and UI tests. Verified explicit Analyze with AI, disclosure, ask validation, pending and saved states, all four trace sections, evidence, uncertainty and slide suggestions.
- [x] **B13 · disagreement and founder review** — public/agent-panel.js, public/agent.css and UI tests. Verified context and comparison, independent edits, explicit draft choice, warnings, approval, clipboard fallback, rejection and locks.
- [x] **B14 · responsive verification and rehearsal** — verified Theme 01 at 1440, 1280, 1024, 768, 390, 375 and 320 px, with keyboard and reduced motion. Rehearsed the complete fictional workflow with injected replies and verified recovery guidance for missing server configuration.

## B8 submission checklist

Use the [official requirements](https://ai-agents-founders-hetic-26.devpost.com/) and [rules §2](https://ai-agents-founders-hetic-26.devpost.com/rules). Submit before Dec 18, 17:00 Paris / 21:30 IST despite the later page banner.

- [x] Public repository, install steps and no-cost test environment. Second-machine fictional setup confirmed in [Lane A's integration review](STATE.lane-a.md#integration-review--dec-17-2026).
- [ ] Complete the English Devpost entry, verify judge access to the links and confirm submission. Never publish credentials.
- [ ] YouTube or Vimeo video ≤3 minutes showing a complete run, evidence review and a founder decision. Show why the founder edits or rejects a suggestion.
- [x] Architecture diagram in README covering owner checks, SQLite, PLAN, slide lookup, ACT, verification and human review.
- [ ] AI Disclosure Statement covering each tool, model, provider, role, plan and estimated calls or tokens per run. Ranking costs zero calls, normal analysis two, optional revision one more before retries. Include Codex development assistance separately from runtime inference. Report cache hits and retry behavior accurately.
- [ ] Time-Saved Report with measured or reasonably estimated matched savings. The protocol is documented and the time saved remains unmeasured.
- [x] Human Judgment, Responsible AI and reused component documentation.

### B8 verification · Dec 17, 2026

S4 confirmed at 2158361 after PRs #12 and #13. A public clean clone on Sidd7arth's machine passed install, both typechecks, 106 tests, seed, claim, ranking and restart. The [README](../../README.md) and [demo guide](DEMO.md) cover setup, the recorded decision and disclosure. Sidd7arth confirmed reference-only provenance and no matched timings. The timing fields are explicitly unmeasured. Codex model and plan details across sessions remain unverified.

A 2:03 captioned MP4 was checked locally outside Git. Publication and the English Devpost submission remain unverified.

### Final audit · Dec 17, 2026

B9 merged in PR #16 at 876549c. PR #15 contains the PDF.js patch. A clean public clone passed the fictional demo checks after the merge.

- [ ] Record matched manual and assisted times through review using the [timing protocol](DEMO.md#time-saved-report). The current report has zero pairs. Do not substitute request latency or the recording length.
- [ ] Confirm development tools and plans, including Copilot’s assistance on the branch merge. Provide the disclosure in the submission and link to the published location from DEMO.md.
- [x] Coordinate the stale PDF.js references with [PR #17](https://github.com/Sidd7arth/PitchMorgue/pull/17). Lane B owns the README and Lane A owns the agent map.

### Final release audit · Dec 18, 2026

PR #24 merged B12 through B14 at 28635a2. An anonymous clean install passed both typechecks and all 116 tests. npm audit reported zero vulnerabilities. The full Theme 01 workflow passed in Chrome at seven widths using injected replies. The 2:03 local recording is from the previous interface. Its YouTube or Vimeo link and the English Devpost submission remain unverified. The current README omits the disclosure and the demo guide still links to that missing section. Complete the open evidence and publication items above before the official cutoff.

### Hosted deployment · Dec 18, 2026

- [x] Deploy shared Node API, private PDFs, PostgreSQL, real Groq Free and existing UI. Release fa0b0ff, [production](https://pitchmorgue.vercel.app), [protected Preview](https://pitchmorgue-qpo2ugin0-sidd7arths-projects.vercel.app). CLI-linked project under sidd7arths-projects. No main merge.
- [x] Applied migration 001 separately to Neon Preview and Production. Tested repeat runs, fictional read-only SQLite import, SHA-256, cascades, private access, cross-owner denial, concurrent dwell and competing decisions. Four hosted checks and 118 local tests passed. Clean install, npm audit, both typechecks and static build passed.
- [x] Chrome and live Groq verified upload, sharing, PDF.js, activity, quoted evidence, challenge, revision, edit and copy, reload locks, return visit, rejection, revocation and cleanup. Preview checked a 30 MiB byte-for-byte round trip. No QA decks, blobs, outstanding tickets or locks remained. User requested no import of local data.
- Release notes | The CLI initially targeted Production before Preview and the first API build failed on TypeScript paths. Explicit Preview targeting, extension rewriting and including PDF.js native canvas files fixed the build and empty excerpts. Strict Groq ACT formatting addressed malformed revision responses. Final browser runs passed with no console errors. Preview test authorization was revoked. Keep deployments trusted because Preview and Production share a private Blob store and Free inference quota.

### Reader navigation maintenance

- [x] Normalize the slide-number field before scrolling. A browser-event fixture covered fractional, empty, zero and out-of-range entries. Both typechecks and all 118 tests passed with npm test. The static build passed locally.
