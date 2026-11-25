import assert from 'node:assert/strict';
import test from 'node:test';
import { gemini } from '../apps/demo-client/agent.ts';
import { ModelUnavailableError, dailyQuotaSpent, retryAfter } from '../apps/demo-client/model-availability.ts';

// A spent daily allowance and a passing demand spike both arrive as an HTTP error, and the turn has to tell them
// apart: one is worth trying again inside the same turn, the other has to be said out loud to the shopper.
const quotaBody = JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED',
  message: 'You exceeded your current quota.\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, description: Generate content requests per day limit exceeded on Free Tier.\nPlease retry in 1h37m28.266752429s.' } });

const reply = { candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] } }] };
const ok = () => new Response(JSON.stringify(reply), { status: 200 });
const withFetch = async (responses: (() => Response | Promise<Response>)[], run: () => Promise<unknown>) => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { const next = responses[Math.min(calls, responses.length - 1)]!; calls += 1; return next(); }) as typeof fetch;
  process.env.GEMINI_API_KEY = 'test-key';
  process.env.GEMINI_MODEL = 'test-model';
  try { return { result: await run(), calls }; } finally { globalThis.fetch = original; }
};

test('an overloaded model is retried inside the same turn instead of ending it', async () => {
  const { result, calls } = await withFetch(
    [() => new Response('overloaded', { status: 503 }), ok],
    () => gemini([{ role: 'user', parts: [{ text: 'tìm áo' }] }], false));
  assert.equal(calls, 2);
  assert.deepEqual(result, reply);
});

test('a one-minute burst limit is retried, since it clears on its own', async () => {
  const { calls } = await withFetch(
    [() => new Response(JSON.stringify({ error: { message: 'Quota exceeded for requests per minute' } }), { status: 429 }), ok],
    () => gemini([{ role: 'user', parts: [{ text: 'tìm áo' }] }], false));
  assert.equal(calls, 2);
});

test('a spent daily quota says so and when it returns, rather than retrying into the same wall', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls += 1; return new Response(quotaBody, { status: 429 }); }) as typeof fetch;
  process.env.GEMINI_API_KEY = 'test-key';
  process.env.GEMINI_MODEL = 'test-model';
  try {
    const error = await gemini([{ role: 'user', parts: [{ text: 'tìm áo' }] }], false).then(() => undefined, (thrown: unknown) => thrown);
    assert(error instanceof ModelUnavailableError);
    assert.equal(error.reason, 'quota');
    assert.equal(error.retryAfter, '1h37m');
    assert.match(error.shopperMessage, /quota for today/);
    assert.match(error.shopperMessage, /1h37m/);
    // The shopper is pointed at what still works, and never at the provider or a key.
    assert.match(error.shopperMessage, /Category button/);
    assert.doesNotMatch(error.shopperMessage, /test-key|gemini|google/i);
    assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});

test('an overload that never clears ends as a stated condition, not an anonymous failure', async () => {
  const { result } = await withFetch([() => new Response('overloaded', { status: 503 })],
    () => gemini([{ role: 'user', parts: [{ text: 'tìm áo' }] }], false).then(() => undefined, (thrown: unknown) => thrown));
  assert(result instanceof ModelUnavailableError);
  assert.equal(result.reason, 'busy');
  assert.match(result.shopperMessage, /busy right now/);
});

test('a genuine client error is still a bug and is not dressed up as unavailability', async () => {
  const { result, calls } = await withFetch([() => new Response('bad request', { status: 400 })],
    () => gemini([{ role: 'user', parts: [{ text: 'tìm áo' }] }], false).then(() => undefined, (thrown: unknown) => thrown));
  assert(result instanceof Error);
  assert(!(result instanceof ModelUnavailableError));
  assert.equal(result.message, 'gemini_http_400');
  assert.equal(calls, 1);
});

// The free tier reports a one-minute burst against the very same metric as a spent day, so the metric name must
// not be what decides it: only the stated period may, or a passing burst would be called a used-up day.
const burstBody = JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED',
  message: '* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 5, description: Generate content requests per minute limit exceeded on Free Tier.' } });

test('a burst limit reported against the free-tier metric is not mistaken for a spent day', async () => {
  assert.equal(dailyQuotaSpent(burstBody), false);
  const { calls } = await withFetch([() => new Response(burstBody, { status: 429 }), ok],
    () => gemini([{ role: 'user', parts: [{ text: 'tìm áo' }] }], false));
  assert.equal(calls, 2);
});

// A model slow enough to time out must not cost the shopper the sum of every attempt: one budget covers them all.
test('a slow model gives up inside its budget rather than retrying for the sum of the attempts', async () => {
  const original = globalThis.fetch;
  process.env.GEMINI_API_KEY = 'test-key';
  process.env.GEMINI_MODEL = 'test-model';
  process.env.GEMINI_BUDGET_MS = '1500';
  let calls = 0;
  globalThis.fetch = ((_url: string, init: { signal?: AbortSignal }) => {
    calls += 1;
    // Never answers, so only the caller's own timeout ends the attempt, exactly as a hanging model does.
    return new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' })));
    });
  }) as unknown as typeof fetch;
  const started = Date.now();
  // AbortSignal.timeout's timer does not keep Node alive, and the fake fetch holds nothing else open: without this the test
  // process can run out of work and end before the timeout fires (seen on the Linux CI runner).
  const keepAlive = setInterval(() => {}, 1000);
  try {
    const error = await gemini([{ role: 'user', parts: [{ text: 'tìm áo' }] }], false).then(() => undefined, (thrown: unknown) => thrown);
    const elapsed = Date.now() - started;
    assert(error instanceof ModelUnavailableError);
    assert.equal(error.reason, 'busy');
    assert(elapsed < 4000, `gave up after ${elapsed}ms, which is past its budget`);
    assert(calls >= 1);
  } finally { clearInterval(keepAlive); globalThis.fetch = original; delete process.env.GEMINI_BUDGET_MS; }
});

test('the quota and retry readers only claim a daily limit when the report says so', () => {
  assert.equal(dailyQuotaSpent(quotaBody), true);
  assert.equal(dailyQuotaSpent('Quota exceeded for requests per minute'), false);
  assert.equal(retryAfter(quotaBody), '1h37m');
  assert.equal(retryAfter('no advice here'), undefined);
  assert.equal(retryAfter('input tokens per minute limit exceeded on Free Tier. Please retry in 51.8s.'), '52s');
  assert.match(new ModelUnavailableError('busy', '52s').shopperMessage, /again in about 52s/);
});
