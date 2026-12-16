# Task index

- [A · Agent core](TASKS.lane-a.md)
- [B · Product surface](TASKS.lane-b.md)
- [Ownership and timing](WORKSPLIT.md) · [Contract](AGENT_SPEC.md) · [Decision log](DECISIONS.md)

## Sync points

Ready only when the producer PR is merged to main and its STATE contains `S# | deliverable | PR or commit | checks`. Consumers pull main and confirm both. Include the line in the delivering PR, effective on merge. If blocked, continue independent tasks.

|Gate|Producer and evidence|Consumer|
|---|---|---|
|S0 · contract|Both review, user approves, plan PR merged. Both STATE files reference frozen schema, routes, types, env and fixtures.|Both branch from updated main. B can start fixture work immediately.|
|S1 · schema|A1 + A2 merged. A STATE confirms schema re-open, metadata, report ID and types.|B verifies seed inserts and form against real DB.|
|S2 · demo handler|B2 merged. B STATE confirms claimDemo export and negative gate tests.|A wires exact demo POST in A6.|
|S3 · services and UI|A6 and B3–B6 merged. A STATE confirms real endpoints, B STATE confirms dashboard and seed checks.|Both run combined flow on fresh main.|
|S4 · integration|Dec 17 19:00–21:00 IST. A7 and B7 PRs merged with results in both STATE files. Real Analyze, cache, verification, edit, copy, reject, restart and cross-owner checks pass.|Freeze Dec 17 22:00 IST. B finalizes evidence and recording, A reviews.|
