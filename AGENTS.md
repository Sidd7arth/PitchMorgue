# PitchMorgue · agent work

Founders share PDF decks and review viewer sessions. Add a founder-controlled diagnosis, follow-up draft and text-only slide suggestion to the existing dashboard. Deadline Dec 18 2026, 21:30 IST. Cut optional scope first.
Sanjay approved the MVP scope. Keep agent/plan documentation-only. Start lane tasks after the plan PR merges (S0).

## Session start

1. Use the named collaborator or lane branch to establish the lane. Ask only if unclear.
2. Check `git status --short --branch` and `git branch --show-current`. On the intended tracking branch run `git pull --ff-only` and verify branch again. For first setup pull main and create your lane per WORKSPLIT.
3. Read this file → docs/agent/STATE.lane-{a|b}.md → corresponding HANDOFF if present → next checkbox in TASKS.lane-{a|b}.md → sync points in TASKS.md.
4. Consult only relevant AGENT_SPEC.md, AGENT_MAP.md, WORKSPLIT.md, FEASIBILITY.md, DECISIONS.md and fixtures under docs/agent/. Then read targeted code ranges. No whole-repo rescan.
5. Execute one approved lane task. Stop and ask if a required prerequisite is missing or another owner's file must change. Never guess schema, contracts or function names.

## Boundaries

- Existing Node ESM, erasable TypeScript, checked browser JS and node:sqlite. Keep new logic in src/agent/, public/agent-*.js, public/agent.css and scripts/agent/ with minimal existing hooks.
- Never add another language, service, framework, agent or AI SDK, DB migration stack, paid model credits, email sender, PDF editor, background analysis, default mock or hardcoded model/key.
- Free Gemini/Groq or local open-weight Ollama only. One server fetch adapter, server env only, never log or expose keys. LLM_MODEL required. AGENT_MOCK=1 only for explicit dev mocks.
- Owner checks on every private operation. Explicit button only, hash inputs before inference. Code computes facts and excerpts. Numeric PLAN → observe ≤5 pages → strict ACT. See spec for fallback.
- MVP includes a deterministic top-three review list per deck and Disagree / Add context. Only explicit Reconsider may request one revised ACT per insight. Keep original and revision separate, verify both, and lock after the founder decides.
- Verify each quote against stored page text, warn on misses, show telemetry-only notice for empty text. No fabricated quotes, measurements or claims.
- Email topics only, ≤120 words, scan tracking language. Founder edits and chooses Approve and Copy or Reject. Lock decisions. Never send mail or alter uploaded PDFs.
- Preserve applicable attribution and MIT notices. Label unverified claims. Keep commands compatible with PowerShell and Git Bash.

## Ownership and Git

- SanjaySagarReddy owns A (backend and AI). Sidd7arth owns B (frontend and demo). Commit on behalf of the person running the lane. On Sanjay's checkout verify both Git identities are SanjaySagarReddy. Never add a Codex author, committer or co-author trailer. Preserve existing history. Disclose AI development assistance separately in the submission.
- A owns server, schema, dependencies, config, .env.example, core tests, contracts, fixtures and planning docs. B owns public/, src/agent/demo/, scripts/agent/, UI/demo tests, README and DEMO.md. See WORKSPLIT for exact exceptions.
- Each owns its STATE, HANDOFF and lane TASKS. Both may append their own DECISIONS lines. No other cross-lane edits. Coordinate via owner commits.
- Stable AGENT_MAP, AGENT_SPEC and FEASIBILITY change only with reality via PR plus decision entry. Flag contract changes in next STATE and notify other lane.
- Use agent/lane-a-sanjay or agent/lane-b-sidd7arth, prefix commits A: or B: respectively. Push anytime. Small owned-file PRs to main after Done when passes.
- Sync main every few hours. Merge origin/main into published lanes. Rebase only unpublished work. Never commit directly to main, force-push shared branches, commit local env files or keys, or reformat unrelated code.
- Only A handles manifests in one early deps commit if needed. Integration Dec 17 19:00–21:00 IST, freeze 22:00 IST.

## Session end

1. Run available checks including npm test. Verify Done when, update own TASKS and rewrite own STATE (≤60 lines). Record blockers and sync evidence.
2. Append decisions with date, lane, reason and alternatives rejected. Write HANDOFF only at session end with unfinished work or low context. Delete it when the task completes cleanly.
3. At ~70% context start no new work. Record exact half-finished files/functions, next three steps and recheck commands in HANDOFF. Commit, push lane and request a fresh session.
4. Commit scoped files and push lane branch in Phase 2. Report checks, blockers, touched files and new dependencies with one-line reasons. Never publish credentials.
