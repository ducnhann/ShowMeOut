import assert from 'node:assert/strict';
import test from 'node:test';
import { negotiate, platformProfile, validateCatalogResponse } from '../apps/demo-client/ucp.ts';
import { businessProfile } from '../apps/api/ucp.ts';
import { ucpValidator } from '../packages/contracts/ucp/validate.ts';
import { encodeFormBody, isBlockedAddress } from '../packages/contracts/ucp/remote.ts';
import { runAgent } from '../apps/demo-client/agent.ts';
import { auth0TokenExchangeFailure } from '../apps/demo-client/auth.ts';
import { catalogLookupResponseFixture, catalogProductResponseFixture, catalogSearchResponseFixture } from '../packages/contracts/ucp/fixtures.ts';

test('independent UCP profiles negotiate only the pinned catalog version and safe endpoint', async () => {
  const origin = 'https://business.example';
  const url = `${origin}/.well-known/ucp`;
  const business = businessProfile(origin);
  const ajv = await ucpValidator();
  assert(ajv.getSchema('https://ucp.dev/schemas/ucp.json#/$defs/business_schema')!(business.ucp));
  assert(ajv.getSchema('https://ucp.dev/schemas/ucp.json#/$defs/platform_schema')!(platformProfile().ucp));
  assert.equal(negotiate(business, url), `${origin}/ucp`);
  assert.throws(() => negotiate({ ...business, ucp: { ...business.ucp, version: '2026-04-08' } }, url), /ucp_negotiation_failed/);
  assert.throws(() => negotiate({ ...business, ucp: { ...business.ucp, services: { 'dev.ucp.shopping': [{ version: '2026-08-25', transport: 'rest', endpoint: 'https://foreign.example/ucp' }] } } }, url), /ucp_negotiation_failed/);
  assert.throws(() => negotiate({ ...business, ucp: { ...business.ucp, services: { 'dev.ucp.shopping': [{ version: '2026-08-25', transport: 'rest', endpoint: `${origin}/ucp?redirect=1` }] } } }, url), /ucp_negotiation_failed/);
});

test('UCP address safety does not reject public IPv4 alongside IPv6 rules', () => {
  assert.equal(isBlockedAddress('18.136.148.247', 4), false);
  assert.equal(isBlockedAddress('192.168.1.10', 4), true);
  assert.equal(isBlockedAddress('2001:db8::1', 6), true);
});

test('Auth0 token exchange failures expose only a safe error code for diagnosis', () => {
  assert.equal(auth0TokenExchangeFailure(403, { error: 'access_denied', error_description: 'sensitive detail' }), 'access_denied');
  assert.equal(auth0TokenExchangeFailure(401, { error: 'invalid_client', error_description: 'secret value' }), 'invalid_client');
  assert.equal(auth0TokenExchangeFailure(500, { error: 'bad value', error_description: 'secret value' }), 'http_500');
  assert.equal(auth0TokenExchangeFailure(200, {}), 'invalid_token_response');
});

test('Auth0 token exchange body uses form encoding and escapes callback and credentials', () => {
  const body = encodeFormBody({ grant_type: 'authorization_code', code: 'one&two', client_secret: 'secret+value',
    redirect_uri: 'https://client.example/auth/callback' });
  assert.match(body, /grant_type=authorization_code/);
  assert.match(body, /code=one%26two/);
  assert.match(body, /client_secret=secret%2Bvalue/);
  assert.match(body, /redirect_uri=https%3A%2F%2Fclient\.example%2Fauth%2Fcallback/);
});

test('independently authored catalog responses satisfy the client contract', async () => {
  assert.equal((await validateCatalogResponse('search', catalogSearchResponseFixture)).products, catalogSearchResponseFixture.products);
  assert.equal((await validateCatalogResponse('lookup', catalogLookupResponseFixture)).products, catalogLookupResponseFixture.products);
  assert.equal((await validateCatalogResponse('product', catalogProductResponseFixture)).product, catalogProductResponseFixture.product);
  await assert.rejects(validateCatalogResponse('search', { ...catalogSearchResponseFixture, products: [{ id: 'missing-fields' }] }), /ucp_invalid_response/);
});

test('model-driven agent must call UCP and may only use validated read tools', async () => {
  const calls: unknown[] = [];
  const answer = await runAgent('Find a blue shirt', async (_history, forced) => forced ?
    { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'search_catalog', args: { query: 'áo thun xanh' } } }] } }] } :
    { candidates: [{ content: { role: 'model', parts: [{ text: 'Found a blue shirt.' }] } }] },
  async (path, body) => { calls.push({ path, body }); return { products: [{ title: 'Áo thun xanh' }] }; });
  assert.equal(answer.calls, 1);
  assert.deepEqual(calls, [{ path: 'search', body: { query: 'áo thun xanh' } }]);
  await assert.rejects(runAgent('Find a shirt', async () => ({ candidates: [{ content: { role: 'model', parts: [{ text: 'I made this up' }] } }] }),
    async () => { throw new Error('must not run'); }), /agent_did_not_answer_from_ucp/);
  await assert.rejects(runAgent('Find a shirt', async () => ({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'get_product', args: { id: 'x', secret: 'leak' } } }] } }] }),
    async () => { throw new Error('must not run'); }), /unrecognized_keys/);
});

