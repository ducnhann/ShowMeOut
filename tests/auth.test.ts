import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { authenticator } from '../apps/api/auth.ts';

test('JWT auth verifies issuer, audience, client, expiry, scope and user permission', async () => {
  const keys = await generateKeyPair('RS256');
  const jwk = await exportJWK(keys.publicKey); jwk.kid = 'test';
  const auth = authenticator({ issuer: 'https://identity.example/', audience: 'https://demo.example/mcp', clients: ['claude'] }, createLocalJWKSet({ keys: [jwk] }));
  const issue = (claims: Record<string, unknown> = {}) => new SignJWT({ sub: 'person-a', azp: 'claude', scope: 'catalog:read', permissions: ['catalog:read'], ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' }).setIssuer('https://identity.example/').setAudience('https://demo.example/mcp').setIssuedAt().setExpirationTime('5m').sign(keys.privateKey);
  assert.equal((await auth(`Bearer ${await issue()}`, 'catalog:read')).subject, 'person-a');
  for (const permissions of [undefined, [], ['catalog:write']]) {
    await assert.rejects(auth(`Bearer ${await issue({ permissions })}`, 'catalog:read'), /insufficient_scope/);
  }
  assert.equal((await auth(`Bearer ${await issue({ azp: 'proxy', client_id: 'claude' })}`, 'catalog:read')).client, 'claude');
  for (const claims of [{ azp: 'foreign' }, { gty: 'client-credentials' }]) await assert.rejects(auth(`Bearer ${await issue(claims)}`, 'catalog:read'), /unauthorized/);
  await assert.rejects(auth(`Bearer ${await issue()}`, 'catalog:write'), /insufficient_scope/);
  await assert.rejects(auth('Bearer claimed-user', 'catalog:read'), /unauthorized/);
  const wrong = await new SignJWT({ sub: 'person-a', azp: 'claude', scope: 'catalog:read' }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setIssuer('https://attacker.example/').setAudience('https://demo.example/mcp').setIssuedAt().setExpirationTime('5m').sign(keys.privateKey);
  await assert.rejects(auth(`Bearer ${wrong}`, 'catalog:read'), /unauthorized/);
  for (const [audience, expiration] of [['https://foreign.example/mcp', '5m'], ['https://demo.example/mcp', '0']] as const) {
    const token = await new SignJWT({ sub: 'person-a', azp: 'claude', scope: 'catalog:read' }).setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer('https://identity.example/').setAudience(audience).setIssuedAt().setExpirationTime(expiration === '0' ? 0 : expiration).sign(keys.privateKey);
    await assert.rejects(auth(`Bearer ${token}`, 'catalog:read'), /unauthorized/);
  }
});
