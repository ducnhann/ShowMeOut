import test from 'node:test';
import assert from 'node:assert/strict';
import { portalFixture } from './fixtures/retailer-portal.ts';

test('Become a seller: a new shop registers, the super admin rejects it with a reason under Retailers, it is fixed and approved', { timeout: 180000 }, async () => {
  const f = await portalFixture('https://operator.example', undefined, { superAdminSubjects: ['operator'] });
  try {
    const cookie = String((await f.portal!.inject({ url: '/login', headers: { host: 'operator.example' } })).headers['set-cookie']).split(';')[0]!;
    const headers = { host: 'operator.example', cookie };
    const api = async (route: string, method = 'GET', body?: unknown, token = f.foreignToken) => {
      const response = await fetch(new URL(route, f.apiOrigin), { method, headers: { authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: response.status, body: await response.json() as any };
    };
    const shop = { shopCode: 'saigon-street', shopName: 'Saigon Street Style', contactName: 'Lan Nguyen', email: 'owner@shop.example', phone: '0901 234 567', acceptTerms: true };
    // The terms must be accepted, and the code must be a clean slug.
    assert.equal((await api('/admin/access/request', 'POST', { ...shop, acceptTerms: false })).status, 400);
    assert.equal((await api('/admin/access/request', 'POST', { ...shop, shopCode: 'Bad Code!' })).status, 400);
    const sent = await api('/admin/access/request', 'POST', shop);
    assert.equal(sent.status, 200); assert.deepEqual({ state: sent.body.access.state, sellerId: sent.body.access.sellerId }, { state: 'pending', sellerId: 'saigon-street' });
    // The super admin's own account has a workspace already and cannot register a shop.
    assert.equal((await api('/admin/access/request', 'POST', { ...shop, shopCode: 'boss-shop' }, f.token)).status, 409);
    // Only the super admin reads the registrations.
    assert.equal((await api('/admin/platform/shops')).status, 403);

    const retailers = await f.portal!.inject({ url: '/platform', headers });
    assert.equal(retailers.statusCode, 200, retailers.body);
    assert.match(retailers.body, /id="registrations"/); assert.match(retailers.body, /Saigon Street Style[\s\S]*?saigon-street[\s\S]*?Lan Nguyen/);
    assert.match(retailers.body, /1 đang chờ/);
    // The owner is decided with the shop, not under Portal access.
    const access = await f.portal!.inject({ url: '/access', headers });
    assert.match(access.body, /Duyệt tại mục Nhà bán hàng/);
    const form = { host: 'operator.example', cookie, origin: 'https://operator.example', 'content-type': 'application/x-www-form-urlencoded' };
    const post = (action: string, fields: Record<string, string>) => f.portal!.inject({ method: 'POST', url: '/actions/' + action, headers: form, payload: new URLSearchParams({ csrf: f.csrf, ...fields }).toString() });
    assert.equal((await post('access-decide', { subject: 'foreign', state: 'approved' })).headers.location, '/access?error=decide_shop_in_retailers#waiting');

    assert.equal((await post('shop-decide', { sellerId: 'saigon-street', state: 'rejected' })).headers.location, '/platform?error=reason_required#registrations');
    assert.equal((await post('shop-decide', { sellerId: 'saigon-street', state: 'rejected', reason: 'Phone number does not answer' })).headers.location, '/platform#registrations');
    const rejected = (await api('/admin/access')).body.access;
    assert.deepEqual({ state: rejected.state, reason: rejected.reason }, { state: 'rejected', reason: 'Phone number does not answer' });
    // Rejected: still no workspace.
    assert.equal((await api('/admin/source')).status, 403);
    // Fixed and sent again, then approved: active on the platform, and the owner is an operator of that shop only.
    assert.equal((await api('/admin/access/request', 'POST', { ...shop, phone: '0909 999 888' })).status, 200);
    assert.equal((await api('/admin/access')).body.access.state, 'pending');
    assert.equal((await post('shop-decide', { sellerId: 'saigon-street', state: 'active' })).headers.location, '/platform#registrations');
    const approved = (await api('/admin/access')).body.access;
    assert.deepEqual({ state: approved.state, role: approved.role, sellerId: approved.sellerId }, { state: 'approved', role: 'operator', sellerId: 'saigon-street' });
    assert.equal((await post('shop-decide', { sellerId: 'saigon-street', state: 'rejected', reason: 'late' })).headers.location, '/platform?error=only_pending_can_be_decided#registrations');
    const sellers = (await api('/admin/platform/sellers', 'GET', undefined, f.token)).body.sellers as { id: string; state: string; products: number }[];
    assert.deepEqual(sellers.find(seller => seller.id === 'saigon-street'), { ...sellers.find(seller => seller.id === 'saigon-street'), state: 'active', products: 0 });
    // The audit trail names both decisions, newest first.
    const audit = (await api('/admin/platform/audit', 'GET', undefined, f.token)).body.events as { kind: string; target: string; state: string }[];
    assert.deepEqual(audit.filter(event => event.kind === 'seller' && event.target === 'saigon-street').map(event => event.state), ['active', 'rejected']);
  } finally { await f.close(); }
});
