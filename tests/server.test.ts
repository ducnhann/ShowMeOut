import test from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { apiServer } from '../apps/api/server.ts';
import { AppError } from '../packages/contracts/errors.ts';
import {productionGate} from '../apps/api/production-gate.ts';
import {spawnSync} from 'node:child_process';

test('API and worker refuse production before startup and report every unmet condition without credentials',()=>{
  const env={APP_ENVIRONMENT:'production',SOURCE_SECRETS_KEY:'invalid-secret-sentinel',UCP_COMMERCE_DEMO:'enabled',ALLOW_LOCAL_SOURCES:'true'};
  const unmet=['production_readiness_review_not_passed','invalid_source_secrets_key','commerce_demo_enabled','local_sources_enabled'];
  assert.deepEqual(productionGate(env),unmet);
  assert.deepEqual(productionGate({APP_ENVIRONMENT:'production',SOURCE_SECRETS_KEY:Buffer.alloc(32).toString('base64')}),[unmet[0]]);
  for(const mode of ['demo','test'])assert.deepEqual(productionGate({...env,APP_ENVIRONMENT:mode}),[]);
  for(const app of ['api','worker']){
    const result=spawnSync(process.execPath,['--import','tsx',`apps/${app}/main.ts`],
      {env:{...process.env,...env},encoding:'utf8',windowsHide:true,timeout:30000});
    assert.equal(result.status,1);
    for(const code of unmet)assert(result.stderr.includes(code));
    assert(!result.stderr.includes(env.SOURCE_SECRETS_KEY));
  }
});

test('admin retains its OAuth challenge even when the database is unavailable', async () => {
  const pool = { connect: async () => { throw new Error('database unavailable'); } } as unknown as Pool;
  const app = apiServer(pool, {
    origin: 'https://showmeout.example', issuer: 'https://identity.example/',
    scope: { tenant: '00000000-0000-4000-8000-000000000001', environment: 'test' },
    authenticate: async () => { throw new Error('authentication should reject before database access'); },
  });
  const response = await app.inject({ url: '/admin/imports', headers: { host: 'showmeout.example' } });
  assert.equal(response.statusCode, 401);
  assert.match(String(response.headers['www-authenticate'] ?? ''), /oauth-protected-resource\/admin/);
  await app.close();
});

test('public MCP never advertises OAuth or challenges callers, including catalog-only mode and query strings', async () => {
  const pool = { connect: async () => { throw new Error('database unavailable'); } } as unknown as Pool;
  const app = apiServer(pool, {
    origin: 'https://showmeout.example', issuer: 'https://identity.example/',
    scope: { tenant: '00000000-0000-4000-8000-000000000001', environment: 'test' },
    authenticate: async () => { throw new Error('MCP must never invoke shopper authentication'); },
  });
  try {
    const headers = { host: 'showmeout.example' };
    for (const url of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
      const response = await app.inject({ url, headers });
      assert.equal(response.statusCode, 404); assert.equal(response.headers['www-authenticate'], undefined);
      assert(!response.body.includes('identity.example'));
    }
    const admin = await app.inject({ url: '/.well-known/oauth-protected-resource/admin', headers });
    assert.equal(admin.statusCode, 200); assert.equal(admin.json().resource, 'https://showmeout.example/admin');
    for (const url of ['/mcp', '/mcp?client=anonymous']) {
      const response = await app.inject({ method: 'POST', url, headers, payload: {} });
      assert.equal(response.statusCode, 500); // Database failure, not authentication failure.
      assert.equal(response.headers['www-authenticate'], undefined); assert.equal(response.headers.location, undefined);
    }
    assert.equal((await app.inject({ url: '/health', headers })).json().mcpAuth, 'none');
  } finally { await app.close(); }
});

test('request log records route patterns, status and error codes but never query strings or credentials', async () => {
  const pool = { connect: async () => { throw new Error('database unavailable'); } } as unknown as Pool;
  const entries: Record<string, unknown>[] = [];
  const app = apiServer(pool, {
    origin: 'https://showmeout.example', issuer: 'https://identity.example/',
    scope: { tenant: '00000000-0000-4000-8000-000000000001', environment: 'test' },
    operatorSubjects: ['operator'],
    authenticate: async header => { if(header !== 'Bearer operator-secret') throw new AppError('unauthorized',401); return {subject:'operator',client:'test',scopes:['catalog:write']}; }, requestLog: entry => { entries.push(entry); },
  });
  try {
    const headers = { host: 'showmeout.example' };
    const get = await app.inject({ url: '/mcp?continuation=secret-token', headers });
    assert.equal(get.statusCode, 405);
    await app.inject({ method: 'POST', url: '/mcp?continuation=secret-token', headers, payload: { jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'get_cart', arguments: { shoppingSession: 'P'.repeat(43) } } } });
    await app.inject({ url: '/admin/imports', headers: { ...headers, authorization: 'Bearer operator-secret', cookie: 'a=b' } });
    await app.inject({ url: '/not-a-route/secret-path', headers });
    const denied = await app.inject({ url: '/health', headers: { ...headers, origin: 'https://evil.example' } });
    assert.equal(denied.statusCode, 403); assert.match(String(denied.headers['x-request-id']), /^[0-9a-f-]{36}$/);
    assert.deepEqual(entries.map(entry => [entry.method, entry.route, entry.status, entry.error]), [
      ['GET', '/mcp', 405, undefined], ['POST', '/mcp', 500, 'internal_error'],
      ['GET', '/admin/imports', 500, 'internal_error'], // A bearer request reaches rate limiting, which needs the database.
      ['GET', '(unmatched)', 401, 'unauthorized'], ['GET', '/health', 403, 'origin_denied']]);
    assert.equal(new Set(entries.map(entry => entry.id)).size, entries.length);
    for (const entry of entries) assert(typeof entry.ms === 'number' && Number.isFinite(entry.ms));
    const text = JSON.stringify(entries);
    for (const secret of ['secret-token', 'PPPP', 'operator-secret', 'a=b', 'secret-path', 'evil.example']) assert(!text.includes(secret), secret);
  } finally { await app.close(); }
});
