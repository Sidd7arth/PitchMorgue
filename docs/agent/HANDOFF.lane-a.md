# Lane A · free provider rehearsal

A6 is complete. The early live backend check is pending and does not close A7. Use the server adapter in src/agent/provider.ts and the real routes in src/agent/routes.ts. Keep credentials out of Git, chat, logs and command arguments.

1. Confirm the Groq organization is on Free and the local ignored .env has a key. Check presence only with `node --env-file=.env -e "console.log(Boolean(process.env.GROQ_API_KEY?.trim()))"`. Use LLM_PROVIDER=groq, LLM_MODEL=openai/gpt-oss-120b, no fallback or mock.
2. In a fresh directory under data/ set PITCHMORGUE_DATA_DIR, NODE_ENV=development and AGENT_DEMO=1 for the seed and loopback server. Run `node --experimental-strip-types scripts/agent/seed.ts` and `node --env-file=.env --experimental-strip-types server.ts`. Follow AGENT_SPEC.md to claim the fictional seed once, then disable the demo flag. Keep the owner cookie private.
3. Exercise the Angel session with askPage 10. Measure Analyze and Reconsider with fictional context about market sizing assumptions. Check quote flags, unchanged original observations, both cached repeats, rejection and restart lock. Record results in STATE, run `npm test` and remove this handoff when complete.
