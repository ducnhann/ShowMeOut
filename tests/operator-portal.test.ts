import test from 'node:test';
import assert from 'node:assert/strict';
import { portalFixture } from './fixtures/retailer-portal.ts';
import { portalPage } from '../apps/retailer-portal/view.ts';

const row = (subject: string, role: 'operator' | 'super_admin', state: 'pending' | 'approved' | 'revoked', email: string | null = null) =>
  ({ subject, email, role, state, requestedAt: '2026-11-15T09:00:00.000Z', decidedAt: null });
const page = (access: Parameters<typeof portalPage>[14]) =>
  portalPage('/access', undefined, {}, { state: 'connected', fields: [] }, undefined, [], undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, access);

test('an operator who is not approved sees their own standing and one way to ask, never the workspace', () => {
  const fresh = page({ subject: 'auth0|new', self: null });
  assert.match(fresh, /<h1>Ask for access<\/h1>/); assert.match(fresh, /action="\/actions\/access-request"/);
  assert.match(fresh, /auth0\|new/); assert.match(fresh, /You have not asked for access yet\./);
  const pending = page({ subject: 'auth0|new', self: row('auth0|new', 'operator', 'pending', 'new@retailer.example') });
  assert.match(pending, /<h1>Waiting for approval<\/h1>/); assert.match(pending, /new@retailer\.example/);
  assert(!pending.includes('action="/actions/access-request"'), 'asking twice is not offered');
  const revoked = page({ subject: 'auth0|new', self: row('auth0|new', 'operator', 'revoked') });
  assert.match(revoked, /<h1>Access revoked<\/h1>/); assert.match(revoked, /ask them directly/);
  // An approved operator who is not a super admin sees the same page about themselves, not the list.
  const approved = page({ subject: 'auth0|new', self: row('auth0|new', 'operator', 'approved') });
  assert(!approved.includes('Who may use this workspace'));
});

test('the super admin page lists everyone, offers one decision per row and never one about themselves', () => {
  const html = page({ subject: 'auth0|boss', self: row('auth0|boss', 'super_admin', 'approved'),
    operators: [row('auth0|boss', 'super_admin', 'approved'), row('auth0|new', 'operator', 'pending', 'new@retailer.example'), row('auth0|old', 'operator', 'approved')],
    history: [{ subject: 'auth0|old', state: 'approved', role: 'operator', actor: 'abc12345', changedAt: '2026-11-15T08:00:00.000Z' }] });
  assert.match(html, /<h1>Who may use this workspace<\/h1>/); assert.match(html, /<span class="badge ">1 request<\/span>/);
  assert.match(html, /auth0\|new[\s\S]*?new@retailer\.example[\s\S]*?Operator[\s\S]*?Waiting for approval/);
  // Approve for the one waiting, Revoke for the one already in, nothing for the super admin's own row.
  assert.equal((html.match(/value="approved"><button class="primary">Approve/g) ?? []).length, 1);
  assert.equal((html.match(/value="revoked"><button class="danger">Revoke/g) ?? []).length, 1);
  const own = html.slice(html.indexOf('auth0|boss</td>'), html.indexOf('auth0|new'));
  assert(!own.includes('<button'), 'the super admin cannot decide their own access');
  assert.match(html, /<span class="badge">you<\/span>/);
  assert.match(html, /abc12345/); assert.match(html, /not an identity/);
  // The page is reachable from the workspace navigation.
  assert.match(html, /<a href="\/access" aria-current="page">Portal access<\/a>/);
});

test('the portal shows the access page from the middleware and decides through it', { timeout: 180000 }, async () => {
  const f = await portalFixture('https://operator.example', undefined, { superAdminSubjects: ['operator'] });
  try {
    const login = await f.portal!.inject({ url: '/login', headers: { host: 'operator.example' } });
    const cookie = String(login.headers['set-cookie']).split(';')[0]!;
    const headers = { host: 'operator.example', cookie };
    // Someone else asks for access directly at the middleware, as a new sign-in would.
    await fetch(new URL('/admin/access/request', f.apiOrigin), { method: 'POST', headers: { authorization: 'Bearer ' + f.foreignToken, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'new@retailer.example' }) });
    const waiting = await f.portal!.inject({ url: '/access', headers });
    assert.equal(waiting.statusCode, 200, waiting.body);
    assert.match(waiting.body, /Who may use this workspace/); assert.match(waiting.body, /new@retailer\.example/); assert.match(waiting.body, /1 request/);
    for (const secret of [f.token, f.foreignToken]) assert(!waiting.body.includes(secret));
    const decide = (fields: Record<string, string>, csrf = f.csrf) => f.portal!.inject({ method: 'POST', url: '/actions/access-decide',
      headers: { ...headers, origin: 'https://operator.example', 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams({ csrf, ...fields }).toString() });
    assert.equal((await decide({ subject: 'foreign', state: 'approved' }, 'wrong-csrf')).statusCode, 403);
    const approved = await decide({ subject: 'foreign', state: 'approved' });
    assert.equal(approved.statusCode, 302); assert.equal(approved.headers.location, '/access#waiting');
    const after = await f.portal!.inject({ url: '/access', headers });
    assert.match(after.body, /None waiting/); assert.match(after.body, /Revoke/);
    // That decision is what the middleware now reports for them.
    const theirs = await fetch(new URL('/admin/access', f.apiOrigin), { headers: { authorization: 'Bearer ' + f.foreignToken } });
    assert.equal(((await theirs.json()) as any).access.state, 'approved');
  } finally { await f.close(); }
});
