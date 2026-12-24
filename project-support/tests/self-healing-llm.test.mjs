import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildHealingMessages, parseHealingDecision } from '../self-healing/prompt.ts';
import { FakeLlmClient, OpenAiCompatibleLlmClient } from '../self-healing/llm-client.ts';

test('parser accepts only an allowlisted decision with a bounded schema', () => {
  assert.equal(parseHealingDecision('{"candidateId":"one","confidence":0.9,"reason":"match"}', ['one']).candidateId, 'one');
  assert.equal(parseHealingDecision('{"candidateId":null,"confidence":0,"reason":"none"}', ['one']).candidateId, null);
  for (const value of ['```json\n{}\n```', '{', '{"candidateId":"other","confidence":1,"reason":"x"}', '{"candidateId":"one","confidence":2,"reason":"x"}', '{"candidateId":"one","confidence":1,"reason":"x","extra":true}']) {
    assert.throws(() => parseHealingDecision(value, ['one']), { code: 'LLM_INVALID_RESPONSE' });
  }
});

test('prompt specifies the strict decision format and bounds', () => {
  const system = buildHealingMessages({ intent: 'buy', action: 'click', candidates: [] })[0].content;
  assert.match(system, /confidence.*number.*0.*1/i);
  assert.match(system, /reason.*300/i);
  assert.match(system, /no.*(?:extra|additional).*keys/i);
  assert.match(system, /no.*(?:markdown|fence)/i);
});

test('invalid decision errors identify the problem without echoing the response', () => {
  assert.throws(() => parseHealingDecision('secret ```not-json```', ['one']), error => error.code === 'LLM_INVALID_RESPONSE' && /JSON/.test(error.message) && !error.message.includes('secret'));
  assert.throws(() => parseHealingDecision('{"candidateId":"secret","confidence":1,"reason":"x"}', ['one']), error => error.code === 'LLM_INVALID_RESPONSE' && /candidateId/.test(error.message) && !error.message.includes('secret'));
});

test('maps timeout and non-2xx responses without exposing the API key', async () => {
  const request = { intent: 'submit', action: 'click', candidates: [] };
  let calls = 0;
  const timeout = new OpenAiCompatibleLlmClient({ baseUrl: 'https://example.test', apiKey: 'secret', model: 'test', timeoutMs: 10 }, async (_url, init) => {
    calls++;
    return await new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('secret'))));
  });
  await assert.rejects(timeout.decide(request), error => error.code === 'LLM_TIMEOUT' && !String(error).includes('secret'));
  assert.equal(calls, 1);
  const http = new OpenAiCompatibleLlmClient({ baseUrl: 'https://example.test', apiKey: 'secret', model: 'test' }, async () => new Response('secret', { status: 503 }));
  await assert.rejects(http.decide(request), error => error.code === 'LLM_HTTP_ERROR' && !String(error).includes('secret'));
});

test('fake and HTTP clients make one decision without exposing errors', async () => {
  const request = { intent: 'submit', action: 'click', candidates: [{ id: 'one', tag: 'button', text: 'Send', role: '', label: '', attributes: {}, ancestors: [] }] };
  const fake = new FakeLlmClient(() => ({ candidateId: 'one', confidence: 1, reason: 'match' }));
  await fake.decide(request);
  assert.equal(fake.calls, 1);
  let calls = 0;
  const client = new OpenAiCompatibleLlmClient({ baseUrl: 'https://example.test/openai', apiKey: 'secret', model: 'test', timeoutMs: 1000 }, async (url, init) => {
    calls++;
    assert.equal(url, 'https://example.test/openai/chat/completions');
    assert.equal(init.headers.Authorization, 'Bearer secret');
    assert.equal(JSON.parse(init.body).stream, false);
    assert.deepEqual(JSON.parse(init.body).response_format, { type: 'json_object' });
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"candidateId":"one","confidence":1,"reason":"match"}' } }] }));
  });
  assert.equal((await client.decide(request)).candidateId, 'one');
  assert.equal(calls, 1);
  const broken = new OpenAiCompatibleLlmClient({ baseUrl: 'https://example.test', apiKey: 'secret', model: 'test' }, async () => { throw new Error('secret'); });
  await assert.rejects(broken.decide(request), error => error.code === 'LLM_HTTP_ERROR' && !String(error).includes('secret'));
});

test('captures provider token usage without including raw response', async () => {
  const client = new OpenAiCompatibleLlmClient({ baseUrl: 'https://example.test', apiKey: 'secret', model: 'test' }, async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"candidateId":"one","confidence":0.9,"reason":"match"}' } }], usage: { total_tokens: 37, prompt_tokens: 20, completion_tokens: 17 } })));
  const decision = await client.decide({ intent: 'buy', action: 'click', candidates: [{ id: 'one', tag: 'button', text: 'Buy', role: '', label: '', attributes: {}, ancestors: [] }] });
  assert.equal(decision.tokens, 37);
  assert.ok(!JSON.stringify(decision).includes('secret'));
});
