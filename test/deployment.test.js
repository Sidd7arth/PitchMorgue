import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import handler from '../api/handler.ts';
import { createModelClient } from '../src/agent/provider.ts';
import { connect } from '../src/database.ts';

test('the serverless entry point fails closed on unsafe or incomplete configuration', async t => {
  const app = createServer(handler);
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  const expected = {
    NODE_ENV: 'production', AGENT_MOCK: '0', AGENT_DEMO: '0', PITCHMORGUE_SECURE_COOKIES: '1',
    LLM_MODEL: 'openai/gpt-oss-120b', LLM_PROVIDER: 'groq', LLM_FALLBACK: '',
    DATABASE_URL: 'unusable', BLOB_READ_WRITE_TOKEN: 'unusable', GROQ_API_KEY: 'unusable',
  };
  const old = { ...process.env };
  t.after(() => { process.env = old; });
  for (const override of [
    { AGENT_MOCK: '1' }, { AGENT_DEMO: '1' }, { LLM_PROVIDER: 'ollama' }, { LLM_FALLBACK: 'gemini' },
    { PITCHMORGUE_SECURE_COOKIES: '0' }, { DATABASE_URL: '' }, { BLOB_READ_WRITE_TOKEN: '' }, { GROQ_API_KEY: '' },
  ]) {
    Object.assign(process.env, expected, override);
    const response = await fetch('http://127.0.0.1:' + app.address().port + '/api/decks');
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { error: 'Service configuration incomplete.' });
  }
  process.env.VERCEL = '1';
  assert.throws(() => connect('postgres://localhost/test'), /Remote database required/);
});

test('Groq ACT constrains the edit target and keeps PLAN separate', async () => {
  const requests = [];
  const client = createModelClient({
    LLM_PROVIDER: 'groq', LLM_MODEL: 'openai/gpt-oss-120b', GROQ_API_KEY: 'synthetic',
  }, async (_, init) => {
    requests.push(JSON.parse(init.body));
    return Response.json({ choices: [{ message: { content: '{}' } }] });
  });
  await client.complete([]);
  await client.complete([], 3);
  await client.complete([], null);
  assert.equal(requests[0].response_format, undefined);
  const [edit, completed] = requests.slice(1).map(r => r.response_format.json_schema);
  assert.equal(edit.strict, true);
  assert.deepEqual(edit.schema.properties.proposedAction.properties.slideFix.properties.page.enum, [3]);
  assert.equal(completed.schema.properties.proposedAction.properties.slideFix.type, 'null');
  assert.equal(edit.schema.properties.diagnosis.properties.evidence.items.additionalProperties, false);
});
