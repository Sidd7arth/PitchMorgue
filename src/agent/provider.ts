import { HttpError } from '../http.ts';
import type { Provider } from './contracts.ts';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface Completion {
  content: string;
  model: string;
  provider: Provider;
}

export interface ModelClient {
  readonly model: string;
  readonly providerOrder: readonly Provider[];
  complete(messages: readonly ChatMessage[], editPage?: number | null): Promise<Completion>;
}

// Constrain ACT on the deployed model. Quote, context and email checks still run locally.
function actFormat(page: number | null) {
  const object = (properties: Record<string, unknown>) => ({
    type: 'object', additionalProperties: false, properties, required: Object.keys(properties),
  });
  const string = { type: 'string' };
  const schema = object({
    diagnosis: object({
      intent: { type: 'string', enum: ['high_interest', 'diligence', 'confused', 'skimming', 'drop_off'] },
      confidence: { type: 'number' }, rationale: string, alternative: string,
      evidence: { type: 'array', items: object({ page: { type: 'integer' }, quote: string }) },
    }),
    proposedAction: object({
      email: string,
      slideFix: page === null ? { type: 'null' } : object({ page: { type: 'integer', enum: [page] }, text: string }),
    }),
  });
  return { type: 'json_schema', json_schema: { name: 'pitch_review', strict: true, schema } };
}

const unavailable = () => new HttpError(503, 'Model service unavailable. Try again later.');
const invalidResponse = () => new HttpError(502, 'Invalid response from the model service.');

function timedOut(signal: AbortSignal, error: unknown): boolean {
  return signal.aborted || (error instanceof Error && error.name === 'TimeoutError');
}

function required(value: string | undefined, name: string): string {
  const trimmed = value?.trim();
  if (!trimmed) throw new HttpError(503, 'Configure ' + name + ' on the server.');
  return trimmed;
}

function providerName(value: string): Provider {
  if (value === 'gemini' || value === 'groq' || value === 'ollama') return value;
  throw new HttpError(503, 'Invalid model provider configuration.');
}

function localBase(value: string | undefined): string {
  const url = URL.parse(required(value, 'OLLAMA_BASE_URL'));
  if (!url || !['http:', 'https:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new HttpError(503, 'Configure a local Ollama server origin.');
  }
  return url.origin + '/v1';
}

function endpoint(provider: Provider, env: NodeJS.ProcessEnv) {
  switch (provider) {
    case 'gemini':
      return {
        provider, base: 'https://generativelanguage.googleapis.com/v1beta/openai',
        key: required(env.GEMINI_API_KEY, 'GEMINI_API_KEY'),
      };
    case 'groq':
      return {
        provider, base: 'https://api.groq.com/openai/v1',
        key: required(env.GROQ_API_KEY, 'GROQ_API_KEY'),
      };
    case 'ollama':
      return { provider, base: localBase(env.OLLAMA_BASE_URL), key: null };
  }
}

function readContent(body: unknown): string {
  if (!body || typeof body !== 'object' || !('choices' in body) || !Array.isArray(body.choices)) {
    throw invalidResponse();
  }
  const content: unknown = body.choices[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw invalidResponse();
  return content;
}

// Construct only for an explicit analysis request. Credentials stay inside the closure.
export function createModelClient(env: NodeJS.ProcessEnv = process.env, send: typeof fetch = fetch): ModelClient {
  const model = required(env.LLM_MODEL, 'LLM_MODEL');
  const primary = required(env.LLM_PROVIDER, 'LLM_PROVIDER');
  const fallback = (env.LLM_FALLBACK ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  const providerOrder = [...new Set([primary, ...fallback].map(providerName))];
  // A local Ollama daemon can also serve cloud-tagged models.
  if (providerOrder.includes('ollama') && /[:-]cloud(?:$|[:-])/i.test(model)) {
    throw new HttpError(503, 'Configure a local Ollama model.');
  }
  const endpoints = providerOrder.map((provider) => endpoint(provider, env));
  const keys = [env.GEMINI_API_KEY?.trim(), env.GROQ_API_KEY?.trim()];
  const containsKey = (text: string) => keys.some((key) => key && text.includes(key));
  if (containsKey(model)) throw new HttpError(503, 'Invalid model configuration.');

  async function complete(messages: readonly ChatMessage[], editPage?: number | null): Promise<Completion> {
    for (const { provider, base, key } of endpoints) {
      const format = provider === 'groq' && model === 'openai/gpt-oss-120b' && editPage !== undefined
        ? actFormat(editPage) : undefined;
      const body = JSON.stringify({ model, messages, temperature: 0.2, response_format: format });
      const signal = AbortSignal.timeout(30_000);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (key) headers.Authorization = 'Bearer ' + key;

      let response: Response;
      try {
        response = await send(base + '/chat/completions', {
          method: 'POST', headers, body, signal, redirect: 'error',
        });
      } catch (error) {
        if (timedOut(signal, error)) continue;
        throw unavailable();
      }
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        if (response.status === 429 || (response.status >= 500 && response.status < 600)) continue;
        throw unavailable();
      }

      let content: string;
      try {
        content = readContent(await response.json());
        signal.throwIfAborted();
      } catch (error) {
        if (timedOut(signal, error)) continue;
        throw invalidResponse();
      }
      if (containsKey(content)) throw invalidResponse();
      return { content, model, provider };
    }
    throw unavailable();
  }

  return { model, providerOrder, complete };
}
