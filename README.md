# PitchMorgue

**Which investor visit deserves a follow-up, and what should I actually ask?** PitchMorgue is a self-hosted pitch deck tracker for founders. Share a PDF through separate links, see which slides drew attention and review up to three visits first. Open a visit to ask for a diagnosis, a draft email and, where applicable, a suggested slide edit.

In our fictional demo, Mira spent 45 of 62 active seconds on the market slide. The model guessed she had dropped off. The founder knew she had asked about the market estimate. That detail changed the follow-up. **Only the founder can approve a draft for copying or reject it.** PitchMorgue never sends email or edits the PDF.

[Run the Northstar Pantry demo](docs/agent/DEMO.md) · [Review the live results](docs/agent/DEMO.md#recorded-walkthrough) · [Measure time saved](docs/agent/DEMO.md#time-saved-report)

## Try it locally

Use Git, Node.js **22.13.0+** and npm. These commands work in PowerShell and Git Bash. The tests use temporary data and injected model responses. They require no API key or paid service.

```sh
git clone https://github.com/Sidd7arth/PitchMorgue.git
cd PitchMorgue
npm ci
npm test
```

- **Inspect a complete run without credentials.** Run `node --experimental-strip-types --test test/agent-demo.test.js` for the fictional PDF, HTTP claim, ranked visits, analysis, revision and decision checks.
- **Use the dashboard.** Follow the [seed and claim instructions](docs/agent/DEMO.md#prepare-the-run) to open ten fictional slides with four visits. Ranking works without AI. For a live run, configure a free provider as below.
- **Open an empty library.** Run `npm start` and visit [127.0.0.1:3000](http://127.0.0.1:3000/). The process uses shell variables and defaults to local storage in `data/`. Stop with Ctrl+C before starting the demo server.

> **Use the generated demo PDF only for evaluation.** The locked `pdfjs-dist` 5.7.284 falls in the range flagged by [GHSA-hq66-cqwq-w95j](https://github.com/advisories/GHSA-hq66-cqwq-w95j). Keep the server on loopback and avoid untrusted PDFs until the dependency is updated and retested.

### Server configuration

Create an ignored `.env` once in the repository root. This command refuses to overwrite an existing file.

```sh
node -e "require('node:fs').copyFileSync('.env.example','.env',require('node:fs').constants.COPYFILE_EXCL)"
```

Edit [the example settings](.env.example) **in your local copy**. The model ID must match the selected provider. There is no default model. Use only a verified free account or a locally installed open-weight model.

| `LLM_PROVIDER` | `LLM_MODEL` | Additional server setting |
| --- | --- | --- |
| `groq` | `openai/gpt-oss-120b` in the live rehearsal | `GROQ_API_KEY` on the [Free plan](https://console.groq.com/docs/rate-limits). Check availability and quota first. |
| `ollama` | Exact tag of an installed local model | `OLLAMA_BASE_URL=http://127.0.0.1:11434` with Ollama running locally. Omit `/v1` and avoid cloud models. |
| `gemini` | A model available on your free tier | `GEMINI_API_KEY` for a project with free access. |

Leave `LLM_FALLBACK` and `AGENT_MOCK` empty. Keep `AGENT_DEMO` disabled outside the one-time claim. Start with `node --env-file=.env --experimental-strip-types server.ts` to load the file. Restart after changes. Existing shell variables take precedence. Keep credentials out of the browser, Git and recordings.

## How it works

A Node.js server runs TypeScript directly. The browser uses type-checked JavaScript. SQLite stores decks, links, reading activity, extracted text, insights and decisions.

```mermaid
flowchart TD
  Reader["Reader with active link"] -->|View PDF and report activity| DB[("SQLite")]
  Founder["Founder dashboard"] --> Owner{"Owner cookie matches deck?"}
  Owner -->|No| Deny["Deny access"]
  Owner -->|Yes| DB
  DB --> Rank["Rank visits locally"]
  Rank -->|Review| Review["Open session and saved trace"]
  Review -->|Analyze| Cache{"Matching inputs or locked decision?"}
  Cache -->|Yes| Human["Founder checks quotes, alternatives and draft"]
  Cache -->|No| Plan["PLAN with numeric activity"]
  Plan --> Lookup["Look up text for up to five slides"]
  DB --> Lookup
  Lookup --> Act["ACT generates diagnosis, email and possible slide suggestion"]
  Act --> Verify["Validate fields, check quotes and flag tracking language"]
  Verify --> Save["Store trace in SQLite"]
  Save --> Human
  Human -->|Reconsider once| Revise["Same observations plus founder context and original diagnosis"]
  Revise --> Act
  Human -->|Choose and edit| Approve["Approve, lock and copy email"]
  Human -->|Reject| Reject["Lock without copying"]
```

Every private operation checks ownership. The ranking takes the newest visit per link in the report, skips revoked links, decided visits and visits without usable activity, then orders returns, sustained visits (at least 90 seconds), early stops and other visits. Longer active time breaks ties, followed by recency. **Review** opens the matching reading. Only **Analyze** and **Reconsider** request inference.

## AI Disclosure Statement

| Tool and provider | Role and access | Calls per run |
| --- | --- | --- |
| Groq Free · OpenAI `openai/gpt-oss-120b` | Live model for planning, diagnosis, drafting and optional revision | Two per fresh analysis, one more for a revision |
| Gemini free tier or local open-weight Ollama | Optional alternatives through the same server adapter. Neither was used for the reported live browser run. | Same budget if selected |
| Local application code, SQLite and PDF.js | Ranking, text lookup, verification, caching, decisions and copying | Zero model calls |
| OpenAI Codex | Development assistance with code, tests, documentation and rehearsal. The submission documentation session used a GPT-6-based agent. Earlier model versions and the development account plan are unverified. | Zero at application runtime |

The [recorded walkthrough](docs/agent/DEMO.md#recorded-walkthrough) used **seven calls and 8,342 reported tokens** for three analyses and one revision. The earlier browser rehearsal used seven calls and 8,032 tokens. Both ran without fallback. Opening, editing and refreshing used zero calls. Identical Analyze inputs reuse a stored result keyed by visit, telemetry including ask page, recipient details, slide hashes, provider order and model. An identical saved revision also costs zero. Each insight allows one saved revision.

A timeout (30 seconds per attempt), HTTP 429 or 5xx can advance to the next configured provider in `LLM_FALLBACK`. Each must support the same model ID and may receive the same data. Budget one attempt per distinct provider per stage. A failed or invalid PLAN falls back to a local selection using dwell, drop-off and ask. Invalid ACT output fails without automatic repair. A manual retry can incur new calls.

## Human Judgment

In the [Angel walkthrough](docs/agent/DEMO.md#human-judgment), the founder challenged a drop-off diagnosis. The revised answer suggested high interest. An earlier run with the same context suggested confusion. The founder selected the revision for its useful suggestion to explain the market estimate, checked the topics and approved a neutral question about the assumptions. The founder rejected the Seed VC draft. Both decisions stayed locked after refresh.

## Time-Saved Report

The manual task is to interpret the visit, write an email, suggest a slide change and review all three. The assisted task includes model latency, checking evidence, challenging the result if needed, editing and deciding. **No matched pairs were timed (n = 0).** Manual time, assisted time, their difference and matched cache state are unmeasured. [The measurement protocol](docs/agent/DEMO.md#time-saved-report) separates request latency from time saved.

## Responsible AI

- **Access and retention.** The browser's HttpOnly, SameSite=Strict cookie controls the workspace. Losing it can mean losing access. Anyone with an active share link can read the deck. Revocation prevents future access through that link but cannot recall downloads. Protect the data directory and backups. Use fictional data for evaluation.
- **What leaves the server.** PLAN gets numeric reading facts. ACT also gets the plan, up to 600 characters per selected slide and optional recipient name and firm. Reconsider adds the original diagnosis and the founder's note (1–500 characters). The full PDF stays out of model requests. Excerpts may still contain sensitive information. Check provider policies and obtain permission before sharing data.
- **Uncertainty and bias.** A per-link browser identifier in local storage helps detect returns. Shared links, blocked storage, distractions, accessibility needs and reading speed can distort the ranking. Time and scroll depth cannot establish intent. Confidence is a model estimate. A verified quote confirms only that the text appears on the cited slide.
- **Limits and failures.** Uploads are capped at 30 MiB and 150 pages. There is no OCR. Empty excerpts trigger telemetry-only analysis. Treat slide text and generated claims as untrusted. Inspect warnings, compare alternatives and keep the email to business topics and at most 120 words. Server checks can reject wording the browser missed. If clipboard access fails, copy the selected saved draft manually.

## Credits and reuse

Sidd7arth built the frontend and demo. SanjaySagarReddy built the backend and AI workflow. The team extended its own PDF sharing and analytics application. Sidd7arth confirmed an independent implementation using [Deck-Inspector](https://github.com/Sidd7arth/Deck-Inspector) and its upstream DeckPeek by Alvaro Balbin and contributors as references only. No code or assets were copied from those projects.

[pdf-lib](https://github.com/Hopding/pdf-lib) (MIT) handles PDF structure and the generated demo. [Mozilla PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0) extracts text. Development uses [TypeScript](https://github.com/microsoft/TypeScript) (Apache-2.0) and [Node type definitions](https://github.com/DefinitelyTyped/DefinitelyTyped) (MIT). See the [locked versions](package-lock.json).
