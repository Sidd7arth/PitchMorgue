# Northstar Pantry · combined rehearsal

Use a separate browser profile and a fresh, isolated database for this fictional deck. Keep the same browser profile and loopback hostname throughout the run. A claim assigns ownership to the browser cookie, and a saved decision locks that reading.

## Prepare the run

From the repository root on Node 22.13.0 or later, install dependencies with `npm ci` on a fresh checkout. For the live path, use a verified free project or local open-weight model. Set these values in the ignored root `.env` on the server only.

```dotenv
HOST=127.0.0.1
PORT=3000
NODE_ENV=development
AGENT_DEMO=1
PITCHMORGUE_DATA_DIR=data/rehearsal-01
LLM_FALLBACK=
```

Add `LLM_PROVIDER`, `LLM_MODEL` and the matching `GROQ_API_KEY`, `GEMINI_API_KEY` or loopback `OLLAMA_BASE_URL`. Leave `AGENT_MOCK` unset. Use a new directory under `data/` for a fresh run. Keep the provider, model, deck, readings and ask page unchanged for cache checks. Run these commands in PowerShell or Git Bash.

```sh
node --env-file=.env --experimental-strip-types scripts/agent/seed.ts
node --env-file=.env --experimental-strip-types server.ts
```

Open [the local library](http://127.0.0.1:3000/). In its browser console, run this one-time request.

```js
const claim = await fetch('/api/agent/demo/claim', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
})
if (!claim.ok) throw new Error('Claim failed with HTTP ' + claim.status)
location.assign('/decks/' + (await claim.json()).deckId)
```

A second claim before reseeding should return 404. Stop the server, set `AGENT_DEMO=0` and restart with the same directory. Reload the dashboard. Keep credentials, cookies, private URLs and developer tools out of the recording.

## Shot list

These are planned cuts. Label any cached result shown. Run the full checks below before capturing the short sequence.

| Target | Dashboard action | What to show |
| --- | --- | --- |
| 0:00–0:15 | Open Northstar Pantry and show **Who to review first**. | Three links, four visits. The activity ranking cannot establish investment intent. |
| 0:15–0:35 | Review **Partner** using the ranked button. Enter ask slide **10** and select **Analyze**. | The return visit has 55 s active, including 33 s on slide 6 and 21 s on slide 10. The earlier 5 s visit is separate. |
| 0:35–0:55 | Review **Seed VC** and analyze with ask slide 10. | 219 s active, including 140 s on unit economics. Check the cited page before trusting a claim. Leave this decision pending. |
| 0:55–1:25 | Review **Angel** and analyze with ask slide 10. Expand time per slide, then inspect the evidence and alternative explanation. | 45 of 62 s on slide 4, no recorded dwell on the ask. A possible drop-off is a snapshot. A verified quote establishes text presence only. |
| 1:25–1:55 | Edit the original draft. Choose **Disagree / Add context**, read the disclosure, paste the note below and select **Reconsider** once. | Compare both diagnoses, alternatives, quote badges, slide 4 suggestions and separate drafts against the same observations. The founder note is separate from evidence. |
| 1:55–2:25 | Select **Use revised**, edit the email, check its topics and choose **Approve and Copy**. Paste into a blank local scratch field. | The rehearsal edit asks about market assumptions without describing reader behavior. Only the saved email is copied. No mail is sent and the deck stays unchanged. |
| 2:25–2:50 | Show Partner and Seed VC remaining. Reject Seed VC, then reload and expand both decided sessions. | Rejection copies nothing. Partner remains ranked. Angel retains both versions, the chosen version and the locked email. Seed VC remains rejected. |

**Angel context** from [the revision fixture](fixtures/revised.sample.json)

> Mira asked for the assumptions behind our market estimate before our next meeting.

**Rehearsal edit**

> Hi Mira, would a short breakdown of the market size estimate and the regional rollout assumptions help? Best, Ari

## Checks outside the shot list

- Inspect the Network panel for `/analyze` and `/reconsider`. Expanding a session, typing, cancelling, refreshing, switching versions and reloading must never initiate either request. Opening a session reads its saved insight.
- Repeat each **Analyze** with ask slide 10 before a decision. Check for a cache hit. Reconsider once on Angel. The repeated identical note is tested over HTTP because the UI removes Reconsider after the first saved revision.
- Before approval, confirm neither version is preselected. Choose the original, check topics, then switch to revised. The check must clear. Compare the two drafts and confirm the approved text matches the saved edit.
- With clipboard access denied in a test browser, confirm the approved email is read-only and fully selected for manual copy. **Copy again** must reuse the saved text without a second decision.
- Restart the server with the same database and refresh both decided panels. A different owner must not be able to retrieve Angel's insight. Live language and quote counts may vary. Do not present a missing quote as verified.

## B7 evidence · Dec 17, 2026

S3 was confirmed on merged main `ca4f481`. The [Lane A record](STATE.lane-a.md) covers the live Groq A7 run. The following checks used the merged application with isolated B3 seeds.

- **Repeatable regression** — `node --experimental-strip-types --test test/agent-demo.test.js` exercises the seed, real one-time HTTP claim and cookie, ranked browser client requests, PDF extraction, quote verification, versioned approval, rejection, cache and lock checks. Only the model transport uses test replies. No credentials or quota are needed.
- **Chrome with test replies** — Partner, Seed VC and Angel ran in order with ask 10. Three PLAN, three ACT and one revised ACT requests reached the test transport. Repeating all analyses and the same revision added zero calls. Verified quote counts were 1, 1, 2 and 2 for the revision. The fixture changed Angel from drop-off to diligence.
- **Browser safeguards** — edited revised approval pasted exactly as saved in headless Chrome. Simulated clipboard denial on approval and on repeat copy selected the full read-only email. Retry reused the saved text. Reject copied nothing. Reload and server restart retained locks, another owner received 404 and a competing decision received 409.
- **Returned to B5** — the client allowed the topic check for “I noticed the market sizing question.” and “The idea held your attention.” The server rejected both with 422 and neither copied text. Align the edited-draft warnings with the server rules in the owning task.

### Live Chrome run · Dec 17, 2026

On Lane B at `e238a59`, headless Chrome claimed a new Northstar Pantry seed over HTTP. The server used Groq `openai/gpt-oss-120b` with no fallback or model mocks. All seven provider calls returned 200 and reported 8,032 tokens in total. No extra inference occurred on repeat requests, editing, refresh, reload or restart.

| Ranked visit or action | First request | Cached repeat | Model interpretation | Verified quotes |
| --- | ---: | ---: | --- | ---: |
| Partner return | 4,729 ms | 42 ms | High interest | 2 |
| Seed VC | 2,728 ms | 36 ms | High interest | 2 |
| Angel | 2,473 ms | 40 ms | Drop-off | 1 |
| Angel reconsideration | 2,397 ms | Cache hit, untimed | Confused | 1 |

These are single browser measurements from starting the click to receiving response headers. The first analysis includes initial PDF extraction. All three Analyze repeats were browser clicks. An identical Reconsider request through the owner HTTP session returned the saved revision.

The Angel note and edit above were used. Both interpretations cited the same verified slide 4 text. The revision recommended explaining how the 12,000-grocer estimate was derived and citing its source. Its rationale assumed that Mira asked **after** the visit and was confused. The note gives no such timeline and the reading cannot establish her mental state. Keep those assumptions out of the follow-up. The verified badge checks text presence only.

The browser preserved the original edit and required a version choice and renewed topic check. It approved the edited revision, pasted exactly the persisted text and selected it for manual copying when a repeat clipboard write was deliberately denied. Rejecting Seed VC caused no copy. Only Partner remained ranked. Both decisions survived page reload and a server restart. Repeat claim and foreign-owner access returned 404. Another decision on Angel returned 409. Nothing was sent to a recipient.
