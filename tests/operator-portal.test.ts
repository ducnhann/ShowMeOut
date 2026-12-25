import test from 'node:test';
import assert from 'node:assert/strict';
import { portalFixture } from './fixtures/retailer-portal.ts';
import { portalPage } from '../apps/retailer-portal/view.ts';

const row = (subject: string, role: 'operator' | 'super_admin', state: 'pending' | 'approved' | 'revoked' | 'rejected', email: string | null = null) =>
  ({ subject, email, role, state, requestedAt: '2026-11-15T09:00:00.000Z', decidedAt: null });
const page = (access: Parameters<typeof portalPage>[14]) =>
  portalPage('/access', undefined, {}, { state: 'connected', fields: [] }, undefined, [], undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, access);

test('an operator who is not approved sees their own standing and one way to register a shop, never the workspace', () => {
  const fresh = page({ subject: 'auth0|new', self: null });
  assert.match(fresh, /<h1>Đăng ký bán hàng trên ShowMeOut<\/h1>/); assert.match(fresh, /action="\/actions\/access-request"/);
  assert(!fresh.includes('auth0|new'), 'the sign-in id means nothing to a person');
  assert.match(fresh, /<h2>Thông tin shop<\/h2>/); assert(!fresh.includes('Thông tin đã gửi'), 'nothing was sent yet');
  for (const name of ['shopName', 'contactName', 'email', 'phone']) assert.match(fresh, new RegExp('<input name="' + name + '" required'));
  assert.match(fresh, /<select name="orderMode" required/); assert.match(fresh, /<input name="website" (?!required)/, 'a shop without a website can register');
  assert.match(fresh, /<input name="shopCode" aria-describedby/, 'the code may be left empty');
  assert.match(fresh, /<li class="on" aria-current="step">2 Thông tin shop/);
  const pending = page({ subject: 'auth0|new', self: row('auth0|new', 'operator', 'pending', 'new@retailer.example') });
  assert.match(pending, /<h1>Đang chờ ShowMeOut duyệt<\/h1>/); assert.match(pending, /new@retailer\.example/);
  assert(!pending.includes('action="/actions/access-request"'), 'asking twice is not offered');
  const revoked = page({ subject: 'auth0|new', self: row('auth0|new', 'operator', 'revoked') });
  assert.match(revoked, /<h1>Quyền truy cập đã bị thu hồi<\/h1>/); assert.match(revoked, /liên hệ ShowMeOut/);
  assert(!revoked.includes('action="/actions/access-request"'), 'a revocation cannot be undone by registering again');
  // An approved operator who is not a super admin sees the same page about themselves, not the list.
  const approved = page({ subject: 'auth0|new', self: row('auth0|new', 'operator', 'approved') });
  assert(!approved.includes('Ai được dùng trang quản trị này'));
});

test('until a shop is approved, the sidebar offers Portal access and no other tab', () => {
  const tabs = (html: string) => [...html.slice(html.indexOf('<nav'), html.indexOf('</nav>')).matchAll(/<a href="([^"]+)"/g)].map(match => match[1]);
  for (const self of [null, ...(['pending', 'rejected', 'revoked'] as const).map(state => row('auth0|new', 'operator', state))]) assert.deepEqual(tabs(page({ subject: 'auth0|new', self })), ['/access']);
  assert(tabs(page({ subject: 'auth0|new', self: row('auth0|new', 'operator', 'approved') })).includes('/catalog'));
});

test('the super admin page lists everyone, offers one decision per row and never one about themselves', () => {
  const html = page({ subject: 'auth0|boss', self: row('auth0|boss', 'super_admin', 'approved'),
    operators: [row('auth0|boss', 'super_admin', 'approved'), row('auth0|new', 'operator', 'pending', 'new@retailer.example'), row('auth0|old', 'operator', 'approved')],
    history: [{ subject: 'auth0|old', state: 'approved', role: 'operator', actor: 'abc12345', changedAt: '2026-11-15T08:00:00.000Z' }] });
  assert.match(html, /<h1>Ai được dùng trang quản trị này<\/h1>/); assert.match(html, /<span class="badge ">1 yêu cầu<\/span>/);
  assert.match(html, /auth0\|new[\s\S]*?new@retailer\.example[\s\S]*?Nhân viên vận hành[\s\S]*?Chờ duyệt/);
  // Approve for the one waiting, Revoke for the one already in, nothing for the super admin's own row.
  assert.equal((html.match(/value="approved"><button class="primary">Duyệt/g) ?? []).length, 1);
  assert.equal((html.match(/value="revoked"><button class="danger">Thu hồi/g) ?? []).length, 1);
  const own = html.slice(html.indexOf('auth0|boss</td>'), html.indexOf('auth0|new'));
  assert(!own.includes('<button'), 'the super admin cannot decide their own access');
  assert.match(html, /<span class="badge">bạn<\/span>/);
  assert.match(html, /abc12345/); assert.match(html, /bảo mật danh tính/);
  // The page is reachable from the workspace navigation.
  assert.match(html, /<a href="\/access" aria-current="page">Quyền truy cập Portal<\/a>/);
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
    assert.match(waiting.body, /Ai được dùng trang quản trị này/); assert.match(waiting.body, /new@retailer\.example/); assert.match(waiting.body, /1 yêu cầu/);
    for (const secret of [f.token, f.foreignToken]) assert(!waiting.body.includes(secret));
    const decide = (fields: Record<string, string>, csrf = f.csrf) => f.portal!.inject({ method: 'POST', url: '/actions/access-decide',
      headers: { ...headers, origin: 'https://operator.example', 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams({ csrf, ...fields }).toString() });
    assert.equal((await decide({ subject: 'foreign', state: 'approved' }, 'wrong-csrf')).statusCode, 403);
    const approved = await decide({ subject: 'foreign', state: 'approved' });
    assert.equal(approved.statusCode, 302); assert.equal(approved.headers.location, '/access#waiting');
    const after = await f.portal!.inject({ url: '/access', headers });
    assert.match(after.body, /Không có yêu cầu đang chờ/); assert.match(after.body, /Thu hồi/);
    // That decision is what the middleware now reports for them.
    const theirs = await fetch(new URL('/admin/access', f.apiOrigin), { headers: { authorization: 'Bearer ' + f.foreignToken } });
    assert.equal(((await theirs.json()) as any).access.state, 'approved');
  } finally { await f.close(); }
});

const shopRow = (state: 'pending' | 'approved' | 'rejected', reason?: string) => ({ ...row('auth0|shop', 'operator', state, 'owner@shop.example'),
  shopName: 'Saigon Street Style', contactName: 'Lan Nguyen', phone: '0901 234 567', ...(reason ? { reason } : {}) });

test('a new shop registers with its details, sees a rejection reason and can fix it, and once approved is sent to connect its catalog', () => {
  const pending = page({ subject: 'auth0|shop', self: shopRow('pending') });
  assert.match(pending, /Saigon Street Style/); assert.match(pending, /Lan Nguyen/); assert.match(pending, /0901 234 567/);
  assert.match(pending, /<li class="on" aria-current="step">3 Chờ duyệt/);
  assert(!pending.includes('action="/actions/access-request"'));
  const rejected = page({ subject: 'auth0|shop', self: shopRow('rejected', 'Phone number does not answer') });
  assert.match(rejected, /<h1>Đăng ký bị từ chối<\/h1>/); assert.match(rejected, /<strong>Lý do:<\/strong> Phone number does not answer/);
  assert.match(rejected, /Sửa và gửi lại/); assert.match(rejected, /name="shopName" required[^>]*value="Saigon Street Style"/);
  const approved = page({ subject: 'auth0|shop', self: shopRow('approved') });
  assert.match(approved, /<h1>Shop đã được duyệt<\/h1>/); assert.match(approved, /<a class="button" href="\/catalog">Kết nối sản phẩm<\/a>/);
  const failed = page({ subject: 'auth0|new', self: null, error: 'invalid_input', problems: ['phone'], values: { shopName: 'Typed already', phone: '1' } });
  assert.match(failed, /role="alert"[^>]*>Chưa gửi được/); assert.match(failed, /id="phone-error"/); assert.match(failed, /value="Typed already"/);
});

test('the super admin sees each new shop\'s details and rejects only with a reason', () => {
  const html = page({ subject: 'auth0|boss', self: row('auth0|boss', 'super_admin', 'approved'), operators: [row('auth0|boss', 'super_admin', 'approved'), shopRow('pending')],
    history: [{ subject: 'auth0|old', state: 'rejected', role: 'operator', actor: 'abc12345', changedAt: '2026-11-15T08:00:00.000Z', reason: 'Not a real shop' }] });
  assert.match(html, /<strong>Saigon Street Style<\/strong><br><span class="muted">Lan Nguyen<\/span><br><span class="muted">0901 234 567<\/span>/);
  assert.match(html, /value="rejected"><input name="reason" required maxlength="300" aria-label="Lý do từ chối Saigon Street Style"/);
  assert.match(html, /Đã từ chối[\s\S]*?Not a real shop/);
});

test('registration through the portal: the super admin rejects with a reason, the shop sends it again, then it is approved', { timeout: 180000 }, async () => {
  const f = await portalFixture('https://operator.example', undefined, { superAdminSubjects: ['operator'] });
  try {
    const cookie = String((await f.portal!.inject({ url: '/login', headers: { host: 'operator.example' } })).headers['set-cookie']).split(';')[0]!;
    const headers = { host: 'operator.example', cookie };
    const register = (body: Record<string, string>) => fetch(new URL('/admin/access/request', f.apiOrigin), { method: 'POST',
      headers: { authorization: 'Bearer ' + f.foreignToken, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const mine = async () => ((await (await fetch(new URL('/admin/access', f.apiOrigin), { headers: { authorization: 'Bearer ' + f.foreignToken } })).json()) as any).access;
    const shop = { shopName: 'Saigon Street Style', contactName: 'Lan Nguyen', email: 'owner@shop.example', phone: '0901 234 567' };
    assert.equal((await register({ ...shop, phone: 'call me' })).status, 400);
    assert.equal((await register(shop)).status, 200);
    const waiting = await f.portal!.inject({ url: '/access', headers });
    assert.match(waiting.body, /Saigon Street Style/); assert.match(waiting.body, /1 yêu cầu/);
    const decide = (fields: Record<string, string>) => f.portal!.inject({ method: 'POST', url: '/actions/access-decide',
      headers: { ...headers, origin: 'https://operator.example', 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams({ csrf: f.csrf, ...fields }).toString() });
    // A rejection without a reason goes back to the list and says why.
    const bare = await decide({ subject: 'foreign', state: 'rejected' });
    assert.equal(bare.headers.location, '/access?error=reason_required#waiting');
    assert.match((await f.portal!.inject({ url: '/access?error=reason_required', headers })).body, /Ghi lý do/);
    assert.equal((await decide({ subject: 'foreign', state: 'rejected', reason: 'Phone number does not answer' })).headers.location, '/access#waiting');
    assert.deepEqual({ state: (await mine()).state, reason: (await mine()).reason }, { state: 'rejected', reason: 'Phone number does not answer' });
    // Fixed and sent again: back in the queue, the old reason gone.
    assert.equal((await register({ ...shop, phone: '0909 999 888' })).status, 200);
    const again = await mine(); assert.equal(again.state, 'pending'); assert.equal(again.phone, '0909 999 888'); assert.equal(again.reason, undefined);
    assert.equal((await decide({ subject: 'foreign', state: 'approved' })).headers.location, '/access#waiting');
    assert.equal((await mine()).state, 'approved');
    // An approved shop cannot be "rejected" (that answers applications only), and registering again changes nothing.
    assert.equal((await decide({ subject: 'foreign', state: 'rejected', reason: 'late' })).headers.location, '/access?error=only_pending_can_be_rejected#waiting');
    await register({ ...shop, shopName: 'Another name' }); assert.equal((await mine()).shopName, 'Saigon Street Style');
    const history = await f.portal!.inject({ url: '/access', headers });
    assert.match(history.body, /Phone number does not answer/);
  } finally { await f.close(); }
});
