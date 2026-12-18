# PitchMorgue

**Which investor visit deserves a follow-up, and what should I actually ask?** PitchMorgue is a self-hosted pitch deck tracker for founders. Share a PDF through separate links, see which slides drew attention and review up to three visits first. Open a visit to ask for a diagnosis, a draft email and, where applicable, a suggested slide edit.

In our fictional demo, Mira spent 45 of 62 active seconds on the market slide. The model guessed she had dropped off. The founder knew she had asked about the market estimate. That detail changed the follow-up. **Only the founder can approve a draft for copying or reject it.** PitchMorgue never sends email or edits the PDF.

[Run the Northstar Pantry demo](docs/agent/DEMO.md) · [Review the live results](docs/agent/DEMO.md#recorded-walkthrough) · [Measure time saved](docs/agent/DEMO.md#time-saved-report)

## Try it locally

Use Git, Node.js **22.13.0 or later in 22.x** and npm. These commands work in PowerShell and Git Bash. The tests use temporary data and injected model responses. They require no API key or paid service.

```sh
git clone https://github.com/Sidd7arth/PitchMorgue.git
cd PitchMorgue
npm ci
npm test
```

- **Inspect a complete run without credentials.** Run `node --experimental-strip-types --test test/agent-demo.test.js` for the fictional PDF, HTTP claim, ranked visits, analysis, revision and decision checks.
- **Use the dashboard.** Follow the [seed and claim instructions](docs/agent/DEMO.md#prepare-the-run) to open ten fictional slides with four visits. Ranking works without AI. For a live run, configure a free provider as below.
- **Open an empty library.** Run `npm start` and visit [127.0.0.1:3000](http://127.0.0.1:3000/). The process uses shell variables and defaults to local storage in `data/`. Stop with Ctrl+C before starting the demo server.

> **For evaluation, use the generated demo PDF and keep the server on loopback.** The [lockfile](package-lock.json) pins `pdfjs-dist` 6.2.108, which includes the fix for [GHSA-hq66-cqwq-w95j](https://github.com/advisories/GHSA-hq66-cqwq-w95j). If you have an older checkout, pull the update, stop the server, run `npm ci` and restart it.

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

## Deploy to Vercel

Use Node 22.13 or later in the 22.x line. Local `npm start` uses SQLite and the original PDF upload route. Vercel serves the existing HTML, CSS, checked JavaScript and PDF.js assets from `dist/`. One Node Function handles the API without starting a listener. Both paths share the routes, model validation and decision locks.

```mermaid
flowchart LR
  Founder[Founder browser] -->|HTTPS and owner cookie| API[Node 22 Function in iad1]
  Founder -->|Scoped direct PDF upload| Blob[(Private Vercel Blob)]
  Reader[Reader at /r/token] -->|Share token and activity| API
  API -->|Owner, links, readings, slide text, traces and decisions| Database[(Neon PostgreSQL)]
  API -->|Validate upload or stream authorized PDF| Blob
  API -->|Explicit PLAN and ACT| Groq[Groq Free]
  Groq -->|Validated draft and evidence| API
  API -->|Founder review and decision| Founder
```

### Provision and verify

1. Create a Vercel project with the Other preset, Node 22.x, Fluid Compute and standard memory. Keep Preview protected. Use a private project scope. The repository sets a 120-second function timeout, Virginia region, explicit API rewrites and an asset-only output directory. Confirm Hobby eligibility and usage limits for your intended use.
2. Connect **two Neon Free** PostgreSQL databases through Marketplace in Virginia, scoped separately to Preview and Production. Choose pooled connections. Connect a **private** Vercel Blob store in the same region. The current project shares a store between the two trusted deployments and uses random immutable keys. Keep deployment rights restricted. For untrusted previews isolate the stores and credentials too.
3. Configure the following settings on both targets. Never put credentials in public build variables, the repository or screenshots. Confirm [Groq Free availability and quota](https://console.groq.com/docs/rate-limits) before use. Stop on exhausted quota. The deployed model uses [strict structured ACT output](https://console.groq.com/docs/structured-outputs), followed by local validation. PLAN uses the existing numeric inputs and deterministic page selection if necessary.

| Server setting | Hosted configuration |
| --- | --- |
| `DATABASE_URL` | Pooled connection from the corresponding Neon integration |
| `BLOB_READ_WRITE_TOKEN` | Private store connection |
| `GROQ_API_KEY` | Sensitive Vercel variable for the verified Free account |
| `LLM_PROVIDER`, `LLM_MODEL` | `groq`, `openai/gpt-oss-120b` |
| `LLM_FALLBACK` | Empty |
| `NODE_ENV`, `PITCHMORGUE_SECURE_COOKIES` | `production`, `1` |
| `AGENT_DEMO`, `AGENT_MOCK` | Both `0` |

4. Install dependencies and verify the linked project. Confirm both database connections are distinct without printing them. Run migrations separately before deploying. The runner takes a transaction lock and verifies checksums. Add a new numbered SQL file for future changes. Use a trusted shell without conflicting exported settings. Pulled files contain secrets. Keep them ignored and remove them after use.

```sh
npm ci
npm run typecheck
npm test
npm run build
npx vercel link
npx vercel project inspect
npx vercel env pull .vercel/.env.preview.local --environment=preview
node --env-file=.vercel/.env.preview.local --experimental-strip-types scripts/migrate.ts
node --env-file=.vercel/.env.preview.local --experimental-strip-types --test checks/persistence.js
npx vercel deploy --target=preview
```

5. Run the acceptance checks below. Only after Preview passes, verify the Production project and apply its migration. Deploy the same reviewed checkout. **Specify the target explicitly**, especially on the first CLI deployment.

```sh
npx vercel env pull .vercel/.env.production.local --environment=production
node --env-file=.vercel/.env.production.local --experimental-strip-types scripts/migrate.ts
npx vercel deploy --prod
```

### Acceptance and operations

- With the test database and Blob settings already exported, `npm run test:storage` runs the integration suite. It writes generated PDFs and fictional data, tests separate connection pools, concurrent updates, approvals and rejection, then deletes its test decks. Use a dedicated test environment. These checks do not call a model.
- For live acceptance, use a fictional text PDF. Open the library, upload, create a link and open it in a separate browser context. Confirm the worker renders slides, wait for activity, refresh the report and run Analyze. Check actual excerpts, provider and quote verification. Add context, Reconsider, select a version, edit, confirm and approve. Check clipboard text. Reload and select **Detailed reading activity → Review** to reopen the locked visit. Test rejection on a separate visit. Revoke and confirm the PDF endpoint returns 404. Delete the test deck. Inspect browser errors and Function logs without copying URLs containing share tokens.
- The browser gets a ten-minute write token for a single path, exact byte limit and PDF MIME type. Finalization checks the owner, expiry, actual length, PDF structure and 1–150 pages. Direct uploads support 30 MiB. Legacy binary POSTs remain subject to [Function limits](https://vercel.com/docs/functions/limitations). File reads stream through an active link check. The application stores the path, length and SHA-256 in PostgreSQL. See [private Blob delivery](https://vercel.com/docs/vercel-blob/private-storage).
- Deleting a deck queues its object in the same statement that cascades relational deletion. The server attempts deletion immediately. Upload reservations expire and are collected with a grace period during later uploads. Run `npm run cleanup` with the corresponding database and Blob environment exported for maintenance, including idle periods and failed storage deletes. Monitor quotas and run cleanup after interruptions.
- Server configuration errors return 503. Confirm the intended environment, exact model and private credentials, then redeploy. For 502, review the input and retry explicitly. Malformed model replies are rejected. No paid fallback runs. For 429, wait for the rate window. For missing excerpts, check whether the document has text, then check PDF.js worker, CMaps, fonts and native canvas packaging. For 413, verify the direct-upload build is served. Never make the store public to fix a 403.
- The owner cookie is the workspace credential. Share tokens grant access until revoked. Keep logs and backups private. Lost cookies have no automated recovery. Rate limits use hashed network identifiers per operation and minute. Shared networks can hit the same limit.

### Migration, backups and recovery

Stop local writes and back up SQLite with its backup API or a consistent offline snapshot including any WAL. With a migrated destination and its storage environment exported, run `npm run import:sqlite -- /path/to/snapshot.sqlite` **only for a deliberately selected snapshot**. The tool reads the source read-only, checks relationships, copies PDFs to private storage, verifies hashes and inserts the six related tables in one database transaction. Identical snapshots are skipped. Conflicting IDs abort the import. It preserves owner hashes, revoked and active links, traces and decisions. A localhost cookie will not move to a hosted domain. Plan secure ownership continuity before transferring real data. No local database is uploaded by deploying the app.

For hosted backups, pause writes and cleanup. Take a consistent encrypted PostgreSQL backup with `pg_dump -Fc` using the direct Neon connection through secure libpq settings. Back up every referenced private object separately under its original key and compare length and SHA-256 with the deck row. Keep access-controlled copies outside the deployment. Restore using `pg_restore` into a separate empty database, restore the matching private store, verify checksums, apply outstanding migrations and test access and revocation before switching credentials. A code rollback alone cannot recover deleted records or files. Retain a tested backup until the restored system passes acceptance.

## How it works locally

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

Sidd7arth built the frontend and demo. SanjaySagarReddy built the backend and AI workflow. The team extended its own PDF sharing and analytics application.

[pdf-lib](https://github.com/Hopding/pdf-lib) (MIT) handles PDF structure and the generated demo. [Mozilla PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0) extracts text. The hosted adapter uses [node-postgres](https://node-postgres.com/) and [Vercel Blob](https://vercel.com/docs/vercel-blob). [esbuild](https://esbuild.github.io/) bundles the direct upload client. Development uses [TypeScript](https://github.com/microsoft/TypeScript) (Apache-2.0) and [Node type definitions](https://github.com/DefinitelyTyped/DefinitelyTyped) (MIT). See the [locked versions](package-lock.json).
