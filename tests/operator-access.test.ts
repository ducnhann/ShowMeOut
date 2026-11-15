import test from 'node:test';
import assert from 'node:assert/strict';
import { portalFixture } from './fixtures/retailer-portal.ts';
import { scoped } from '../apps/api/db.ts';

// Who may use the portal is decided here, not in the Auth0 dashboard: a signed-in stranger asks, a super admin approves, and a
// revocation takes effect on the very next request.
test('a new operator asks for access, a super admin approves, and a revocation bites at once', { timeout: 180000 }, async () => {
  const f = await portalFixture('https://operator.example', undefined, { superAdminSubjects: ['operator'] });
  const call = async (route: string, proof: string, method: 'GET' | 'POST' | 'PUT' = 'GET', body?: unknown) => {
    const response = await fetch(new URL(route, f.apiOrigin), { method, headers: { authorization: 'Bearer ' + proof, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  try {
    // The configured subject was seeded as the super admin; nobody else exists yet.
    assert.equal((await call('/admin/channels', f.token)).status, 200);
    const seeded = await call('/admin/operators', f.token);
    assert.equal(seeded.status, 200);
    assert.deepEqual(seeded.body.operators.map((row: any) => [row.subject, row.role, row.state]), [['operator', 'super_admin', 'approved']]);

    // A stranger with a valid token may read their own standing and ask once, and nothing else.
    assert.equal((await call('/admin/channels', f.foreignToken)).status, 403);
    const unknown = await call('/admin/access', f.foreignToken);
    assert.equal(unknown.status, 200); assert.deepEqual(unknown.body, { subject: 'foreign', access: null });
    assert.equal((await call('/admin/operators', f.foreignToken)).status, 403);
    const asked = await call('/admin/access/request', f.foreignToken, 'POST', { email: 'new@retailer.example' });
    assert.equal(asked.status, 200);
    assert.equal(asked.body.access.state, 'pending'); assert.equal(asked.body.access.role, 'operator'); assert.equal(asked.body.access.email, 'new@retailer.example');
    // Asking again changes nothing, and asking does not let them in.
    assert.equal((await call('/admin/access/request', f.foreignToken, 'POST', {})).body.access.state, 'pending');
    assert.equal((await call('/admin/channels', f.foreignToken)).status, 403);
    assert.equal((await call('/admin/access/request', f.foreignToken, 'POST', { email: 'x' })).status, 400);

    // Only the super admin decides, never about themselves, and never about a subject that never asked.
    assert.equal((await call('/admin/operators', f.foreignToken, 'PUT', { subject: 'operator', state: 'revoked' })).status, 403);
    assert.equal((await call('/admin/operators', f.token, 'PUT', { subject: 'operator', state: 'revoked' })).status, 409);
    assert.equal((await call('/admin/operators', f.token, 'PUT', { subject: 'nobody', state: 'approved' })).status, 404);
    assert.equal((await call('/admin/operators', f.token, 'PUT', { subject: 'foreign', state: 'banned' })).status, 400);

    const approved = await call('/admin/operators', f.token, 'PUT', { subject: 'foreign', state: 'approved' });
    assert.equal(approved.status, 200); assert.equal(approved.body.access.state, 'approved');
    // In at once, with no restart and no cache to wait for; still not a super admin.
    assert.equal((await call('/admin/channels', f.foreignToken)).status, 200);
    assert.equal((await call('/admin/operators', f.foreignToken)).status, 403);
    assert.equal((await call('/admin/access', f.foreignToken)).body.access.state, 'approved');

    const revoked = await call('/admin/operators', f.token, 'PUT', { subject: 'foreign', state: 'revoked' });
    assert.equal(revoked.body.access.state, 'revoked');
    assert.equal((await call('/admin/channels', f.foreignToken)).status, 403, 'the next request is already refused');
    assert.equal((await call('/admin/access', f.foreignToken)).body.access.state, 'revoked', 'they can still see why');

    // Every decision is kept, newest first, with the actor hashed rather than named.
    const history = await call('/admin/operators/history', f.token);
    assert.deepEqual(history.body.history.map((row: any) => [row.subject, row.state]), [['foreign', 'revoked'], ['foreign', 'approved']]);
    assert(history.body.history.every((row: any) => /^[0-9a-f]{8}$/.test(row.actor)), 'the actor is hashed, not named');
    // The rows are tenant-scoped like everything else.
    await assert.rejects(scoped(f.pool, { tenant: f.scope.tenant, environment: 'demo' }, db =>
      db.query("INSERT INTO operators(tenant_id,environment,subject) VALUES($1,$2,'sneak')", [f.scope.tenant, f.scope.environment])), /row-level security/);
  } finally { await f.close(); }
});

// Without this, a deployment whose configuration names nobody would quietly accept the first person who signs in.
test('an API configured with no operator and no super admin refuses every admin route', { timeout: 180000 }, async () => {
  const f = await portalFixture('https://operator.example', undefined, { operatorSubjects: [], superAdminSubjects: [] });
  try {
    for (const route of ['/admin/channels', '/admin/access', '/admin/operators']) {
      const response = await fetch(new URL(route, f.apiOrigin), { headers: { authorization: 'Bearer ' + f.token } });
      assert.equal(response.status, 403, route);
      assert.equal((await response.json() as any).error, 'operator_binding_required', route);
    }
  } finally { await f.close(); }
});
