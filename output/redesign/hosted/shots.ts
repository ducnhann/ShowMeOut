import { randomUUID } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { portalFixture } from '../../../tests/fixtures/retailer-portal.ts';
import { retailerJourney, hiddenField } from '../../../tests/fixtures/checkout-policy.ts';
const prefix = process.argv[2] ?? 'after';
const { chromium } = await import('file:///C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const f = await portalFixture('https://operator.example', 'https://retailer.example');
const pages: Record<string, string> = {};
try {
  const { call: base, checkout } = retailerJourney(f.checkoutOrigin!, f.checkoutProof);
  const html = (route: string, cookie?: string) => fetch(f.checkoutOrigin! + route, { redirect: 'manual', headers: { accept: 'text/html', origin: 'https://retailer.example', ...(cookie ? { cookie } : {}) } });
  const ck = (r: Response) => r.headers.get('set-cookie')!.split(';')[0]!;
  const rec = { name: 'Nguyễn Thị Lan Anh', phone: '0900000000', address: '12 Lê Lợi, Quận 1, Thành phố Hồ Chí Minh', email: 'lan.anh@example.test', deliveryNote: 'Giao giờ hành chính' };
  // Richer policy: email and note optional.
  let policy = await (await base('/commerce/checkout-policy')).json() as any;
  await base('/commerce/checkout-policy', { expectedRevision: policy.revision, mode: 'guest_allowed', fields: { ...policy.fields, email: 'optional', deliveryNote: 'optional' } }, undefined, 'PUT');
  const bind = async () => {
    const t = await checkout(), ref = new URL(t.continueUrl);
    const begin = await html(ref.pathname + ref.search), beginHtml = await begin.text();
    const post = await fetch(f.checkoutOrigin! + '/checkout/guest', { method: 'POST', redirect: 'manual', headers: { origin: 'https://retailer.example', cookie: ck(begin), 'content-type': 'application/json' }, body: JSON.stringify({ token: ref.searchParams.get('token'), csrf: hiddenField(beginHtml, 'csrf'), ...rec }) });
    return { t, ref, beginHtml, guest: ck(post), status: post.status };
  };
  // Checkout A: continue, requirements, review, confirmed.
  const a = await bind(); console.log('bind A', a.status);
  pages['continue-guest'] = a.beginHtml;
  pages['requirements'] = await (await html('/checkout/' + a.t.id + '/requirements', a.guest)).text();
  pages['review'] = await (await html('/checkout/' + a.t.id, a.guest)).text();
  const csrf = hiddenField(pages['review']!, 'csrf');
  const conf = await fetch(f.checkoutOrigin! + '/checkout/' + a.t.id + '/confirm', { method: 'POST', redirect: 'manual', headers: { origin: 'https://retailer.example', cookie: a.guest, 'content-type': 'application/json' }, body: JSON.stringify({ csrf }) });
  console.log('confirm', conf.status, conf.headers.get('location'));
  pages['confirmed'] = await (await html(conf.headers.get('location')!, a.guest)).text();
  pages['already-placed'] = await (await html('/checkout/' + a.t.id, a.guest)).text();
  // Checkout C bound as guest, then login required.
  const c = await bind();
  policy = await (await base('/commerce/checkout-policy')).json() as any;
  await base('/commerce/checkout-policy', { expectedRevision: policy.revision, mode: 'storefront_login_required', fields: policy.fields }, undefined, 'PUT');
  pages['login-required'] = await (await html('/checkout/' + c.t.id + '/requirements', c.guest)).text();
  const d = await checkout(), dref = new URL(d.continueUrl);
  pages['continue-login-only'] = await (await html(dref.pathname + dref.search)).text();
  pages['error'] = await (await fetch(f.checkoutOrigin! + '/checkout/' + c.t.id + '/confirm', { method: 'POST', redirect: 'manual', headers: { accept: 'text/html', origin: 'https://retailer.example', cookie: c.guest, 'content-type': 'application/json' }, body: JSON.stringify({ csrf: 'x'.repeat(30) }) })).text();
  const bad = await html('/checkout/continue?token=' + 'x'.repeat(30)); pages['error-invalid-link'] = await bad.text();
  pages['policy-page'] = await (await html('/policies/terms')).text();
} finally { await f.close(); }
mkdirSync(`output/redesign/hosted/${prefix}-html`, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
for (const [name, w, h] of [['desktop', 1280, 800], ['mobile', 390, 844]] as const) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  for (const [key, body] of Object.entries(pages)) {
    writeFileSync(`output/redesign/hosted/${prefix}-html/${key}.html`, body);
    await page.setContent(body);
    await page.screenshot({ path: `output/redesign/hosted/${prefix}-${name}-${key}.png`, fullPage: true });
    console.log(name, key, JSON.stringify(await page.evaluate(() => ({ title: document.querySelector('h1')?.textContent, scrollW: document.documentElement.scrollWidth, vw: innerWidth }))));
  }
  await page.close();
}
await browser.close();
