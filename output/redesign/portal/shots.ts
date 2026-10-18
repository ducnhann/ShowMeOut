import { randomBytes, createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { createServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { retailerPortal } from '../../../apps/retailer-portal/server.ts';
const prefix = process.argv[2] ?? 'after';
const { chromium } = await import('file:///C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const names = ['Áo thun xanh', 'Giày chạy bộ', 'Quần short thể thao', 'Túi đeo chéo da', 'Mũ lưỡi trai', 'Dép quai ngang'];
const rows = Array.from({ length: 100 }, (_, i) => ({ item: { title: names[i % 6] + ' ' + (i + 1), variantId: 'BT-' + (1000 + i), priceMinor: 149000 + i * 5000, currency: 'VND', availability: i % 7 === 3 ? 'out_of_stock' : 'in_stock' }, issue: null }));
const mappingId = randomUUID(); let last: any; const mode = { approveFails: false, unavailable: false };
const def = { version: 2, fields: { productId: 'ma_san_pham', variantId: 'ma_bien_the', title: 'ten', price: 'gia_ban', currency: 'tien_te', availability: 'ton_kho', url: 'url', imageUrl: 'anh', sourceRevision: 'revision' }, availabilityValues: { inStock: 'con_hang', outOfStock: 'tam_het' } };
const counts = [2, 5, 3, 0, 8, 6, 4];
const days = counts.map((c, i) => ({ day: `2026-10-${String(12 + i).padStart(2, '0')}`, orderCount: c, orderAmountMinor: c * 389000 }));
const sales = { currency: 'VND', synthetic: true, days: 7, from: '2026-10-12T00:00:00.000Z', to: '2026-10-18T23:59:59.000Z', orderCount: 28, orderAmountMinor: 28 * 389000, pendingCount: 2, byDay: days, byChannel: [{ channel: 'claude', orderCount: 17, orderAmountMinor: 17 * 389000 }, { channel: 'web_agent', orderCount: 9, orderAmountMinor: 9 * 389000 }, { channel: 'unknown', orderCount: 2, orderAmountMinor: 2 * 389000 }] };
const fieldNames = ['ma_san_pham', 'ma_bien_the', 'ten', 'gia_ban', 'tien_te', 'ton_kho', 'url', 'anh', 'revision'];
const app = await retailerPortal({
  origin: 'https://operator.example', middlewareOrigin: 'https://api.example', journalPath: path.resolve('.cache/r2', randomUUID() + '.sqlite'),
  login: { issuer: 'https://identity.example/', clientId: 'portal', clientSecret: 's', audience: 'api' },
  registerLogin: (app, journal) => {
    app.get('/login', async (_q, reply) => {
      const raw = randomBytes(32).toString('base64url');
      journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires,account) VALUES(?,?,?,?,?,?)').run(createHash('sha256').update(raw).digest('hex'), 'operator', 'tok', 'csrf-fixture', Date.now() + 3600000, 'operator@cua-hang-mau.vn');
      return reply.header('set-cookie', `__Host-smo_operator=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax`).redirect('/catalog');
    });
  },
  remote: async (e, _t, method, body) => {
    const p = e.pathname;
    if (p === '/admin/source') return { status: 200, body: mode.unavailable ? { state: 'unavailable', fields: [] } : { state: 'connected', origin: 'https://adapter.cua-hang-mau.vn', fields: fieldNames, total: 1284, revision: 57, checkedAt: '2026-10-18T09:14:00Z' } };
    if (p === '/admin/imports') return method === 'POST' ? { status: 200, body: { id: randomUUID() } } : { status: 200, body: { catalog: { generation: 3, source_revision: 56, activated_at: '2026-10-17T21:02:00Z' }, imports: [{ id: randomUUID(), accepted: 1279, quarantined: 5, created_at: '2026-10-17T21:01:00Z', generation: 3 }], jobs: [{ id: randomUUID(), mapping_id: mappingId, state: 'succeeded', attempts: 1, error_code: null }], quarantine: [{ import_id: randomUUID(), source_id: 'BT-0042', reason: 'invalid_price' }] } };
    if (p === '/admin/mappings') return method === 'POST' ? (mode.approveFails ? { status: 409, body: { error: 'mapping_conflict' } } : (last = body, { status: 200, body: { id: mappingId } })) : { status: 200, body: { mappings: [{ id: mappingId, definition: def, approved_at: '2026-10-17T21:00:00Z' }] } };
    if (p === '/admin/mappings/' + mappingId) return { status: 200, body: { id: mappingId, definition: last } };
    if (p === '/admin/source/preview') return { status: 200, body: { rows, total: 100, sampled: 100, revision: 57 } };
    if (p === '/admin/sales') return { status: 200, body: sales };
    if (p === '/admin/channels') return { status: 200, body: { revision: 4, channels: { claude: true, web_agent: false } } };
    if (p === '/admin/checkout-policy') return { status: 200, body: { state: 'connected', policy: { revision: 2, mode: 'guest_allowed', fields: { name: 'required', phone: 'required', address: 'required', email: 'optional', deliveryNote: 'off' } } } };
    return { status: 403, body: { error: 'x' } };
  },
});
const login = await app.inject({ url: '/login', headers: { host: 'operator.example' } });
const cookie = String(login.headers['set-cookie']).split(';')[0]!; const [cname, cval] = cookie.split('=');
const tls = { key: readFileSync('C:/Users/Admin/AppData/Local/Temp/smo/k.pem'), cert: readFileSync('C:/Users/Admin/AppData/Local/Temp/smo/c.pem') };
const proxy = createServer(tls, (req, res) => {
  const chunks: Buffer[] = []; req.on('data', c => chunks.push(c)); req.on('end', async () => {
    const r = await app.inject({ method: req.method as any, url: req.url!, headers: { ...req.headers, host: 'operator.example' }, payload: Buffer.concat(chunks).toString() || undefined });
    const h: Record<string, any> = {}; for (const [k, v] of Object.entries(r.headers)) if (v !== undefined && k !== 'content-length') h[k] = v; res.writeHead(r.statusCode, h); res.end(r.body);
  });
});
await new Promise<void>(r => proxy.listen(0, '127.0.0.1', r)); const port = (proxy.address() as any).port;
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--host-resolver-rules=MAP operator.example 127.0.0.1:' + port, '--ignore-certificate-errors'] });
const out = 'output/redesign/portal/';
for (const [name, w, h] of [['desktop', 1280, 800], ['mobile', 390, 844]] as const) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, ignoreHTTPSErrors: true });
  await ctx.addCookies([{ name: cname!, value: cval!, url: 'https://operator.example/', secure: true, httpOnly: true }]);
  const page = await ctx.newPage(); mode.approveFails = false; mode.unavailable = false;
  const shot = async (label: string, full = true) => {
    await page.screenshot({ path: `${out}${prefix}-${name}-${label}.png`, fullPage: full });
    console.log(name, label, JSON.stringify(await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, vw: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth }))));
  };
  await page.goto('https://operator.example/'); await shot('overview');
  mode.unavailable = true; await page.goto('https://operator.example/'); await shot('overview-unavailable'); mode.unavailable = false;
  await page.goto('https://operator.example/checkout'); await shot('checkout');
  await page.goto('https://operator.example/channels'); await shot('channels');
  await page.goto('https://operator.example/catalog'); await shot('catalog-initial', false);
  await Promise.all([page.waitForURL(u => u.hash === '#preview'), page.getByRole('button', { name: 'Preview mapping' }).click()]); await page.waitForLoadState('load'); await shot('catalog-preview-anchor', false);
  await Promise.all([page.waitForURL(u => u.hash === '#approval'), page.getByRole('button', { name: 'Approve mapping' }).click()]); await page.waitForLoadState('load'); await shot('catalog-approval-anchor', false); await shot('catalog-full');
  await page.goto('https://operator.example/catalog'); mode.approveFails = true;
  await Promise.all([page.waitForURL('**/actions/approve'), page.getByRole('button', { name: 'Approve mapping' }).click()]); await page.waitForLoadState('load'); await shot('catalog-failed-alert', false); mode.approveFails = false;
  const err = await app.inject({ method: 'POST', url: '/actions/preview', headers: { host: 'operator.example', origin: 'https://operator.example', 'content-type': 'application/x-www-form-urlencoded' }, payload: 'csrf=x' });
  await page.setContent(err.body); await shot('error-card');
  await ctx.close();
}
await browser.close(); proxy.close(); await app.close();
