/** @typedef {import('../src/agent/contracts.ts').Insight} Insight */
/** @typedef {Pick<import('../src/contracts.ts').DeckReport, 'sessions' | 'priorities'>} ReviewReport */
/** @typedef {{ insight: Insight, cached: boolean }} AnalysisResult */
/**
 * @typedef {{ insightId: string, decision: 'rejected' } |
 *   { insightId: string, decision: 'approved', version: 'original' | 'revised', email: string }} Decision
 */

export class AgentApiError extends Error {
  /** @param {number} status @param {string} message */
  constructor(status, message) {
    super(message);
    this.name = 'AgentApiError';
    this.status = status;
  }
}

/**
 * Creating a client makes no requests. Only explicit calls to analyze and
 * reconsider can trigger inference.
 * @param {string} deckId
 * @param {typeof fetch} [fetchImpl]
 */
export function createAgentClient(deckId, fetchImpl = fetch) {
  const deck = encodeURIComponent(deckId);

  /** @param {string} readingId */
  function sessionPath(readingId) {
    return `/api/agent/decks/${deck}/sessions/${encodeURIComponent(readingId)}`;
  }

  /** @param {string} path @param {object} [body] @returns {Promise<Record<string, unknown>>} */
  async function request(path, body) {
    const options = body === undefined ? { method: 'GET' } : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    };
    let response;
    try {
      response = await fetchImpl(path, options);
    } catch {
      throw new AgentApiError(0, 'Unable to connect. Try again.');
    }
    const data = /** @type {unknown} */ (await response.json().catch(() => null));
    if (!response.ok) {
      const message = data && typeof data === 'object' && 'error' in data &&
        typeof data.error === 'string' && data.error.trim() ? data.error : 'The request failed. Try again.';
      throw new AgentApiError(response.status, message);
    }
    if (response.status !== 200 || !data || typeof data !== 'object' || Array.isArray(data)) {
      throw invalidResponse(response.status);
    }
    return /** @type {Record<string, unknown>} */ (data);
  }

  /** @returns {Promise<ReviewReport>} */
  async function getReport() {
    const { sessions, priorities } = await request(`/api/decks/${deck}/report`);
    if (!Array.isArray(sessions) || !Array.isArray(priorities)) throw invalidResponse();
    return { sessions, priorities };
  }

  /** @param {string} readingId @returns {Promise<{ insight: Insight | null }>} */
  async function getInsight(readingId) {
    const { insight } = await request(sessionPath(readingId));
    return { insight: insight === null ? null : readInsight(insight, readingId) };
  }

  /**
   * @param {string} readingId
   * @param {'analyze' | 'reconsider'} action
   * @param {{ askPage: number | null } | { insightId: string, context: string }} body
   * @returns {Promise<AnalysisResult>}
   */
  async function analyzeRequest(readingId, action, body) {
    const { insight, cached } = await request(sessionPath(readingId) + '/' + action, body);
    if (typeof cached !== 'boolean') throw invalidResponse();
    const result = readInsight(insight, readingId);
    if ('insightId' in body && (result.id !== body.insightId || result.revision?.context !== body.context)) {
      throw invalidResponse();
    }
    return { insight: result, cached };
  }

  /** @param {string} readingId @param {number | null} askPage */
  function analyze(readingId, askPage) {
    return analyzeRequest(readingId, 'analyze', { askPage });
  }

  /** @param {string} readingId @param {string} insightId @param {string} context */
  async function reconsider(readingId, insightId, context) {
    const note = context.trim();
    if (!note || note.length > 500) throw new AgentApiError(400, 'Enter 1 to 500 characters of context.');
    return analyzeRequest(readingId, 'reconsider', { insightId, context: note });
  }

  /** @param {string} readingId @param {Decision} input @returns {Promise<{ insight: Insight }>} */
  async function decide(readingId, input) {
    const { insightId, decision } = input;
    const body = decision === 'approved'
      ? { insightId, decision, version: input.version, email: input.email }
      : { insightId, decision };
    const result = await request(sessionPath(readingId) + '/decision', body);
    const insight = readInsight(result.insight, readingId);
    if (insight.id !== insightId || insight.status !== decision) throw invalidResponse();
    if (decision === 'approved' && (insight.selectedVersion !== input.version || !insight.finalEmail)) {
      throw invalidResponse();
    }
    return { insight };
  }

  return { getReport, getInsight, analyze, reconsider, decide };
}

function invalidResponse(status = 200) {
  return new AgentApiError(status, 'Unexpected response from the server. Try again.');
}

/** @param {unknown} value @param {string} readingId @returns {Insight} */
function readInsight(value, readingId) {
  if (!value || typeof value !== 'object' || !('readingId' in value) || value.readingId !== readingId ||
      !('id' in value) || typeof value.id !== 'string' || !('trace' in value) || !value.trace) {
    throw invalidResponse();
  }
  const insight = /** @type {Insight} */ (value);
  if (insight.revision !== null && (!insight.revision?.trace || typeof insight.revision.context !== 'string' ||
      !insight.revision.context.trim() || insight.revision.context.length > 500 ||
      !Number.isInteger(insight.revision.createdAt))) throw invalidResponse();
  if (insight.status === 'approved') {
    if (typeof insight.finalEmail !== 'string' || !insight.finalEmail.trim() ||
        !(insight.selectedVersion === 'original' || (insight.selectedVersion === 'revised' && insight.revision))) {
      throw invalidResponse();
    }
  } else if (insight.status !== 'pending' && insight.status !== 'rejected') {
    throw invalidResponse();
  }
  return insight;
}
