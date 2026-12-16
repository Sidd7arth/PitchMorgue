import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { createModelClient } from '../src/agent/provider.ts';
import { HttpError } from '../src/http.ts';

const config = {
  LLM_PROVIDER: 'gemini',
  LLM_MODEL: 'fixture-model',
  GEMINI_API_KEY: 'synthetic-gemini-key',
  GROQ_API_KEY: 'synthetic-groq-key',
  OLLAMA_BASE_URL: 'http://127.0.0.1:11434/',
};
const messages = [{ role: 'system', content: 'Respond with JSON.' }, { role: 'user', content: 'Test' }];
const content = '{"ok":true}';
const success = () => Response.json({ choices: [{ message: { content } }] });
const failure = (status) => new Response('sensitive upstream detail', { status });

function safeError(status) {
  return (error) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.status, status);
    assert.doesNotMatch(error.stack + JSON.stringify(error), /synthetic-|sensitive upstream detail/);
    return true;
  };
}

test('all providers use the configured model and send only their own credentials', async () => {
  for (const [provider, base, key] of [
    ['gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', config.GEMINI_API_KEY],
    ['groq', 'https://api.groq.com/openai/v1', config.GROQ_API_KEY],
    ['ollama', 'http://127.0.0.1:11434/v1', null],
  ]) {
    let request;
    const client = createModelClient({ ...config, LLM_PROVIDER: provider }, async (url, init) => {
      request = { url, init };
      return success();
    });
    assert.deepEqual(await client.complete(messages), { provider, model: config.LLM_MODEL, content });
    const { url, init } = request;
    assert.equal(url, base + '/chat/completions');
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
    assert.deepEqual(init.headers, {
      'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}),
    });
    assert.deepEqual(JSON.parse(init.body), { model: config.LLM_MODEL, messages, temperature: 0.2 });
    assert.doesNotMatch(JSON.stringify(client), /synthetic-/);
  }
});

test('configuration fails before fetch for missing model, bad providers, keys or nonlocal Ollama', () => {
  let calls = 0;
  const send = async () => { calls++; return success(); };
  for (const override of [
    { LLM_MODEL: undefined }, { LLM_MODEL: '  ' }, { LLM_PROVIDER: '' },
    { LLM_PROVIDER: 'unknown' }, { LLM_FALLBACK: 'groq,unknown' },
    { GEMINI_API_KEY: ' ' }, { LLM_FALLBACK: 'groq', GROQ_API_KEY: undefined },
    { LLM_MODEL: config.GEMINI_API_KEY },
    { LLM_PROVIDER: 'ollama', LLM_MODEL: 'fixture:cloud' },
    { LLM_FALLBACK: 'ollama', LLM_MODEL: 'fixture:large-cloud' },
  ]) {
    assert.throws(() => createModelClient({ ...config, ...override }, send), safeError(503));
  }
  for (const url of [undefined, 'invalid', 'https://example.org', 'file:///tmp',
    'http://user:synthetic-password@localhost', 'http://localhost/?q=synthetic-key', 'http://localhost/v1']) {
    assert.throws(() => createModelClient({
      ...config, LLM_FALLBACK: 'ollama', OLLAMA_BASE_URL: url,
    }, send), safeError(503));
  }
  assert.equal(calls, 0);
});

test('429 and 5xx advance in deduplicated order, reporting the successful provider', async () => {
  const attempts = [];
  const client = createModelClient({
    ...config, LLM_PROVIDER: ' gemini ', LLM_FALLBACK: 'groq, gemini, ,groq, ollama,',
  }, async (url, init) => {
    attempts.push([url, init.headers.Authorization]);
    if (attempts.length === 1) return failure(429);
    if (attempts.length === 2) return failure(503);
    return success();
  });
  assert.deepEqual(client.providerOrder, ['gemini', 'groq', 'ollama']);
  assert.deepEqual(await client.complete(messages), { provider: 'ollama', model: config.LLM_MODEL, content });
  assert.deepEqual(attempts, [
    ['https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', 'Bearer ' + config.GEMINI_API_KEY],
    ['https://api.groq.com/openai/v1/chat/completions', 'Bearer ' + config.GROQ_API_KEY],
    ['http://127.0.0.1:11434/v1/chat/completions', undefined],
  ]);
});

test('each attempt has a fresh 30s timeout covering both headers and response body', async (t) => {
  const controllers = [];
  const timeout = t.mock.method(AbortSignal, 'timeout', () => {
    const controller = new AbortController();
    controllers.push(controller);
    return controller.signal;
  });
  const signals = [];
  const client = createModelClient({ ...config, LLM_FALLBACK: 'groq,ollama' }, async (_, { signal }) => {
    signals.push(signal);
    if (signals.length === 1) {
      controllers[0].abort();
      signal.throwIfAborted();
    }
    if (signals.length === 2) {
      return {
        ok: true,
        async json() {
          controllers[1].abort();
          signal.throwIfAborted();
        },
      };
    }
    return success();
  });
  assert.equal((await client.complete(messages)).provider, 'ollama');
  assert.deepEqual(timeout.mock.calls.map((call) => call.arguments), [[30000], [30000], [30000]]);
  signals.forEach((signal, i) => assert.equal(signal, controllers[i].signal));
});

test('non-retryable errors and invalid output stop immediately without leaking raw data', async () => {
  for (const [status, reply] of [
    [503, () => failure(400)], [503, () => failure(401)], [503, () => failure(403)],
    [503, () => failure(302)], [503, () => { throw new Error(config.GEMINI_API_KEY); }],
    [502, () => new Response('sensitive upstream detail')],
    [502, () => Response.json({ choices: [] })],
    [502, () => Response.json({ choices: [{ message: { content: '  ' } }] })],
    [502, () => Response.json({ choices: [{ message: { content: config.GROQ_API_KEY } }] })],
  ]) {
    let calls = 0;
    const client = createModelClient({ ...config, LLM_FALLBACK: 'groq' }, async () => {
      calls++;
      return reply();
    });
    await assert.rejects(client.complete(messages), safeError(status));
    assert.equal(calls, 1);
  }
});

test('exhaustion returns a safe 503 and never retries the same provider', async () => {
  let calls = 0;
  const client = createModelClient({ ...config, LLM_FALLBACK: 'groq,gemini' }, async () => {
    calls++;
    return failure(500);
  });
  await assert.rejects(client.complete(messages), safeError(503));
  assert.equal(calls, 2);
});

test('native fetch works against a local OpenAI-compatible server with no cloud headers', async (t) => {
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ path: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const client = createModelClient({
    ...config, LLM_PROVIDER: 'ollama', OLLAMA_BASE_URL: 'http://127.0.0.1:' + server.address().port,
  });
  assert.equal((await client.complete(messages)).content, content);
  assert.deepEqual(requests, [{
    path: '/v1/chat/completions', auth: undefined, body: { model: config.LLM_MODEL, messages, temperature: 0.2 },
  }]);
});
