# Lane B · additional live browser check

B7's repeatable regression, Chrome rehearsal and shot list are in f4d6c6c. The S4 record in f2bf055 distinguishes simulated B7 replies from A7's live Groq run. The additional live B7 browser run is pending. There was no root .env, configured provider or local Ollama service at the last check.

1. Follow AGENTS.md on agent/lane-b-sidd7arth. Confirm the free provider is ready without printing keys. Use a fresh isolated store as in docs/agent/DEMO.md.
2. Run the shot list with the fictional seed through createApp and the real HTTP claim. Record actual evidence, cache hits and any failures separately from the simulated run. Keep the warning discrepancy with B5.
3. Update DEMO.md and STATE.lane-b.md, remove this handoff when finished, run `npm test` and `git diff --check`, commit and verify the remote tip. Confirm both S4 producer PRs on main before advancing. Do not start B8 in this task.
