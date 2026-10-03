import test from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { apiServer } from '../apps/api/server.ts';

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
