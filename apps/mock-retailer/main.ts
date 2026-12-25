import { database } from '../api/db.ts';
import { importedOffers } from '../api/catalog.ts';
import { ScopeSchema } from '../../packages/contracts/catalog.ts';
import { retailerServer, seedRetailer, seedShopSettings } from './server.ts';
import { marketplaceRetailerItems } from '../../packages/contracts/retailer-fixture.ts';
import { seedBuyer } from './hosted.ts';
import { smtpMailer } from './mailer.ts';
import { shopEmail, shopOpen } from '../api/shops.ts';
import { orderSettings } from './mailer.ts';
const url = process.env.RETAILER_DATABASE_URL; const token = process.env.RETAILER_TOKEN;
if (!url || !token) throw new Error('RETAILER_DATABASE_URL and RETAILER_TOKEN are required');
const commerceEnabled = process.env.MCP_COMMERCE_DEMO === 'enabled' || process.env.UCP_COMMERCE_DEMO === 'enabled';
if (commerceEnabled && !process.env.RETAILER_HOSTED_ORIGIN) {
  throw new Error('Commerce demo requires RETAILER_HOSTED_ORIGIN');
}
if (Boolean(process.env.DEMO_BUYER_SUBJECT) !== Boolean(process.env.DEMO_BUYER_SECRET)) throw new Error('Set both optional retailer buyer credentials or neither');
// Product images point at this retailer's public /assets route when its hosted origin is configured.
const pool = database(url); await seedRetailer(pool, marketplaceRetailerItems(process.env.RETAILER_HOSTED_ORIGIN?.trim() || undefined), 3);
if (commerceEnabled && process.env.DEMO_BUYER_SUBJECT && process.env.DEMO_BUYER_SECRET) await seedBuyer(pool, process.env.DEMO_BUYER_SUBJECT!, process.env.DEMO_BUYER_SECRET!);
// Registered shops that only import a file are priced from ShowMeOut's own catalog. Without its address they cannot be bought.
const catalog = process.env.CATALOG_DATABASE_URL ? database(process.env.CATALOG_DATABASE_URL) : undefined;
const scope = catalog && ScopeSchema.parse({ tenant: process.env.TENANT_ID, environment: process.env.APP_ENVIRONMENT });
// Orders are paid on delivery once email can be sent (ADR 0016). Without it the page confirms simulated orders by itself.
const mailer = commerceEnabled ? smtpMailer(process.env) : undefined;
if (mailer) await seedShopSettings(pool);
const app = retailerServer(pool, token, { hostedOrigin: commerceEnabled ? process.env.RETAILER_HOSTED_ORIGIN!.trim() : undefined,
  importedShops: catalog && importedOffers(catalog, scope!),
  payOnDelivery: mailer && { mailer, ...orderSettings(process.env), ...(catalog ? { shopEmail: seller => shopEmail(catalog, scope!, seller), shopOpen: seller => shopOpen(catalog, scope!, seller) } : {}) } });
await app.listen({ host: '127.0.0.1', port: 3101 });
console.log('Synthetic retailer listening on http://127.0.0.1:3101');
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { void app.close().then(() => Promise.all([pool.end(), catalog?.end()])); });
