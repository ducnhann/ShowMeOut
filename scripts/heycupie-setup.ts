import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { apiServer, type ApiConfig } from '../apps/api/server.ts';
import { scoped } from '../apps/api/db.ts';
import type { WebsiteReader } from '../apps/api/shop-website.ts';
import type { Mailer } from '../apps/mock-retailer/mailer.ts';
import { heycupieSite } from '../apps/heycupie/server.ts';
import { heycupieCode, heycupieOrigin, heycupieShop, shipping } from '../packages/contracts/heycupie-shop.ts';
import { demoShops } from '../packages/contracts/demo-shops.ts';
import { websiteHost } from '../packages/contracts/readiness.ts';

// HeyCupie beside the local stack: its own website on port 3103, and the shop that ShowMeOut lists from the same database.
export const heycupieAddress = (env: NodeJS.ProcessEnv = process.env) => {
  const url = new URL(env.HEYCUPIE_ORIGIN?.trim() || heycupieOrigin);
  if (url.protocol !== 'https:' || url.username || url.password || url.href !== url.origin + '/') throw new Error('HEYCUPIE_ORIGIN must be an HTTPS origin such as ' + heycupieOrigin);
  return url.origin;
};
// The product links that ShowMeOut imports lead to the address in use.
export const shopsAt = (origin: string) => demoShops.map(shop => shop.code === heycupieCode ? heycupieShop(origin) : shop);

// The password of the site's own order page. One made here stays the same between starts and is never printed.
async function adminPassword(folder?: string) {
  const own = process.env.HEYCUPIE_ADMIN_PASSWORD?.trim();
  if (own || !folder) return own;
  const file = join(folder, 'heycupie-admin.txt');
  try { return (await readFile(file, 'utf8')).trim(); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const made = randomBytes(15).toString('base64url');
  await writeFile(file, made + '\n', { mode: 0o600, flag: 'wx' });
  console.log('HeyCupie order page password: ' + file);
  return made;
}
export async function openSite(store: Pool, origin: string, folder?: string, proof?: string, mailer?: Mailer) {
  return heycupieSite(store, { origin, adminPassword: await adminPassword(folder), proof, mailer });
}
// Reads the site that runs in this process, at its public address. The demo must not depend on a tunnel that may not be open yet.
export const siteReader = (site: Pick<Awaited<ReturnType<typeof openSite>>, 'inject'>): WebsiteReader => ({ txt: async () => [], page: async url => {
  const reply = await site.inject({ method: 'GET', url: url.pathname + url.search, headers: { host: url.host } });
  return { status: reply.statusCode, text: reply.body.slice(0, 1024), ...(reply.headers.location ? { location: String(reply.headers.location) } : {}) };
} });

// A shop that nobody registered yet goes through the same steps as any other, with a simulated owner: registration, approval, import,
// review, policies and the switch. This private API never listens on a port.
const owner = 'demo:' + heycupieCode, boss = 'demo:admin', host = 'bootstrap.example';
export async function registerHeycupie(pool: Pool, config: Pick<ApiConfig, 'scope' | 'sourceKeys' | 'storePolicies' | 'shopSources' | 'websiteRead'>, origin: string, runImport: () => Promise<unknown>) {
  const website = websiteHost(new URL(origin).hostname);
  const now = await scoped(pool, config.scope, async db => (await db.query('SELECT owner_subject,order_mode,website,website_verified,visibility FROM shops WHERE seller_id=$1', [heycupieCode])).rows[0]);
  // Someone's own registration, or a choice made in the Portal, is left as it is.
  if (now && (now.owner_subject !== owner || now.order_mode !== 'website' || now.website === website && now.website_verified === website && now.visibility !== 'not_live')) return false;
  const app = apiServer(pool, { ...config, origin: 'https://' + host, issuer: 'https://identity.example/', superAdminSubjects: [boss],
    authenticate: async auth => ({ subject: auth!.slice(7), client: 'bootstrap', scopes: ['catalog:read', 'catalog:write'] }) });
  const call = async (path: string, payload?: object, method: 'GET' | 'POST' | 'PUT' = payload ? 'POST' : 'GET', actor = owner) => {
    const reply = await app.inject({ method, url: '/admin/' + path, headers: { host, authorization: 'Bearer ' + actor }, payload });
    if (reply.statusCode >= 300) throw new Error(`HeyCupie ${path}: ${reply.statusCode} ${reply.json().error}`);
    return reply.json();
  };
  try {
    if (now?.website && now.website !== website) await call('shop-orders', { mode: 'website', website });
    if (now && now.website_verified !== website) await call('shop-website/verify', {});
    if (now?.visibility === 'live' || now?.visibility === 'paused') return false;
    if (!now) {
      await call('access/request', { shopCode: heycupieCode, shopName: heycupieShop(origin).name, contactName: 'HeyCupie Demo', email: 'shop@example.com', phone: '0901234567',
        orderMode: 'website', website, industry: 'fashion', acceptTerms: true });
      await call('platform/shops', { sellerId: heycupieCode, state: 'active' }, 'PUT', boss);
      await call('shop-website/verify', {});
    }
    await runImport();
    const review = (await call('platform/review?shop=' + heycupieCode, undefined, 'GET', boss)).selected;
    if (review?.meeting) await call('platform/review', { shop: heycupieCode, digest: review.digest }, 'POST', boss);
    const { policies } = await call('store-policies'), vnd = (n: number) => n.toLocaleString('vi-VN') + 'đ';
    await call('store-policies', { expectedRevision: policies.revision, shipping: `Giao trong 2 đến 4 ngày, phí ${vnd(shipping.fee)}. Miễn phí cho đơn từ ${vnd(shipping.freeFrom)}.`,
      returns: 'Đổi trả trong 7 ngày nếu sản phẩm còn nguyên tem.', contact: website, faq: [] }, 'PUT');
    const products = (await call('readiness')).counts.approvedProducts;
    await call('shop-visibility', { state: 'live', products });
    return true;
  } finally { await app.close(); }
}
