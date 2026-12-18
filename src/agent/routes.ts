import { HttpError, json, missing, readJson } from '../http.ts';
import type { RouteContext } from '../http.ts';
import { currentOwner, validSecret } from '../owner.ts';
import { claimDemo } from './demo/claim.ts';
import { analyze, decide, getInsight, reconsider } from './insights.ts';
import type { Decision } from './insights.ts';

function parseDecision(body: Record<string, unknown>): Decision {
  const { insightId, decision, version, email } = body;
  if (!validSecret(insightId)) throw new HttpError(400, 'Invalid insight ID.');
  if (decision === 'rejected' && Object.keys(body).length === 2) return { insightId, decision };
  if (decision === 'approved') {
    if (version === undefined) throw new HttpError(409, 'Choose a draft version before approving.');
    if ((version === 'original' || version === 'revised') &&
        typeof email === 'string' && Object.keys(body).length === 4) {
      return { insightId, decision, version, email };
    }
  }
  throw new HttpError(400, 'Invalid decision fields.');
}

export async function agentRoute(context: RouteContext): Promise<void> {
  const { req, res, db, path } = context;
  if (req.method === 'POST' && context.url.pathname === '/api/agent/demo/claim') {
    return claimDemo(context);
  }
  const [, decks, deckId, sessions, readingId, action] = path;
  if (decks !== 'decks' || sessions !== 'sessions' || !validSecret(deckId) || !validSecret(readingId)) {
    throw missing();
  }
  const scope = { owner: currentOwner(req, res), deckId, readingId };
  try {
    if (req.method === 'GET' && path.length === 5) {
      return json(res, { insight: await getInsight(db, scope) });
    }
    if (req.method !== 'POST' || path.length !== 6) throw missing();
    if (action === 'analyze') {
      const body = await readJson(req);
      const { askPage } = body;
      if (Object.keys(body).length !== 1 || (askPage !== null && typeof askPage !== 'number')) {
        throw new HttpError(400, 'Provide an ask slide or null.');
      }
      return json(res, await analyze(db, scope, askPage));
    }
    if (action === 'reconsider') {
      const body = await readJson(req);
      if (Object.keys(body).length !== 2 || !validSecret(body.insightId)) {
        throw new HttpError(400, 'Provide an insight ID and context.');
      }
      return json(res, await reconsider(db, scope, body.insightId, body.context));
    }
    if (action === 'decision') {
      const decision = parseDecision(await readJson(req));
      return json(res, { insight: await decide(db, scope, decision) });
    }
    throw missing();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    // Keep raw provider, input and database errors out of the server's generic logger.
    throw new HttpError(500, 'Unable to process this analysis. Try again.');
  }
}
