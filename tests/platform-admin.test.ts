import { approveFixtureMapping as approveMapping } from './fixtures/channels.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { localPostgres } from '../scripts/local-postgres.ts';
import { database } from '../apps/api/db.ts';
import { catalogCategories, getCatalogItem, searchCatalog } from '../apps/api/catalog.ts';
import { auditLog, decideProduct, decideSeller, platformProducts, platformSellers, qualityReport } from '../apps/api/platform-admin.ts';
import { defaultMapping, mapItem, type Scope } from '../packages/contracts/catalog.ts';
import { mapCategory } from '../packages/contracts/system-taxonomy.ts';
import { marketplaceRetailerItems } from '../packages/contracts/retailer-fixture.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { portalPage } from '../apps/retailer-portal/view.ts';

test('retailer category words in any spelling map to one system taxonomy anchored to Google, and unknown words are never guessed', () => {
  assert.deepEqual(mapCategory('tops'), { category: 'tops', google: { id: 212, path: 'Apparel & Accessories > Clothing > Shirts & Tops' } });
  for (const [word, category] of [['Áo', 'tops'], ['Áo thun', 'tops'], ['Tops & Tees', 'tops'], ['Quần', 'bottoms'], ['Váy đầm', 'dresses'], ['Tất vớ', 'socks'],
    ['Giày dép', 'shoes'], ['Footwear', 'shoes'], ['Phụ kiện', 'accessories'], ['Hosiery', 'socks']] as const) {
    const mapped = mapCategory(word);
    assert.equal(mapped.category, category, word); assert.equal(mapped.sourceCategory, word);
  }
  // A finer Google node for a type when Google has one.
  assert.equal(mapCategory('Giày dép', 'sandals').google?.id, 187);
  assert.equal(mapCategory('Quần', 'shorts').google?.id, 207);
  // No substring guessing: a word the taxonomy does not know stays unmapped and keeps the retailer's word.
  assert.deepEqual(mapCategory('Gadgets'), { sourceCategory: 'Gadgets' });
  assert.deepEqual(mapCategory('Áo mưa siêu nhẹ'), { sourceCategory: 'Áo mưa siêu nhẹ' });
  // An operator-approved override maps a word the built-in list does not know, and only to a real system category.
  assert.equal(mapCategory('Gadgets', undefined, { gadgets: 'accessories' }).category, 'accessories');
  assert.equal(mapCategory('Gadgets', undefined, { gadgets: 'toys' }).category, undefined);
  // On import every shop's word lands in the same category; the word itself is kept.
  const items = marketplaceRetailerItems('https://shop.example/');
  const viet = mapItem(items.find(item => item.nguoi_ban?.ma === 'saigon-basics' && item.ma_san_pham === 'shoes-05')!);
  assert.equal(viet.category, 'shoes'); assert.equal(viet.sourceCategory, 'Giày dép'); assert.equal(viet.googleCategory?.id, 187);
  const official = mapItem(items.find(item => item.nguoi_ban?.ma === 'smo-official' && item.ma_san_pham === 'shoes-05')!);
  assert.equal(official.category, 'shoes'); assert.equal(official.sourceCategory, undefined);
});

test('super admin suspends shops and hides products from every discovery read, with a quality report and an audit trail', { timeout: 120000 }, async () => {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' }; const token = randomUUID();
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example' });
  try {
    await seedRetailer(retailerDb, marketplaceRetailerItems(), 3);
    const origin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    await enqueueImport(pool, scope, await approveMapping(pool, scope, defaultMapping, 'platform-test')); await runImportJob(pool, scope, origin, token, true);

    // Categories are the system's, whatever word each shop used, and the listing counts real products only.
    const categories = await catalogCategories(pool, scope);
    assert.deepEqual(categories.categories.map(entry => entry.name), ['tops', 'bottoms', 'dresses', 'socks', 'shoes', 'accessories']);
    assert.equal(categories.uncategorised, 0);
    const sandals = await searchCatalog(pool, scope, '', 50, undefined, {}, ['shoes']);
    assert(sandals.some(row => row.seller?.id === 'saigon-basics') && sandals.every(row => row.category === 'shoes'));
    assert((await searchCatalog(pool, scope, '', 50, undefined, {}, ['sandals'])).every(row => row.attributes?.type === 'sandals'), 'a type filters too');

    // Shops: every seller with its catalog size, all active at first.
    const sellers = (await platformSellers(pool, scope)).sellers;
    assert(sellers.length >= 6 && sellers.every(seller => seller.state === 'active' && seller.products > 0));
    // Suspending a shop takes its offers out of search; other shops' offers of the same product stay.
    const before = await searchCatalog(pool, scope, 'blue tee', 5);
    assert(before.some(row => row.seller?.id === 'street-style'));
    await decideSeller(pool, scope, { sellerId: 'street-style', state: 'suspended', reason: 'Overdue fees' }, 'fixture:admin');
    const after = await searchCatalog(pool, scope, 'blue tee', 5);
    assert(after.length > 0 && after.every(row => row.seller?.id !== 'street-style'));
    const hiddenOffer = before.find(row => row.seller?.id === 'street-style')!;
    await assert.rejects(getCatalogItem(pool, scope, hiddenOffer.id), /not_found/);
    assert.equal((await platformSellers(pool, scope)).sellers.find(seller => seller.id === 'street-style')?.state, 'suspended');
    await assert.rejects(decideSeller(pool, scope, { sellerId: 'street-style', state: 'locked', reason: '' }, 'fixture:admin'));
    await decideSeller(pool, scope, { sellerId: 'street-style', state: 'active', reason: 'Paid' }, 'fixture:admin');
    assert((await searchCatalog(pool, scope, 'blue tee', 5)).some(row => row.seller?.id === 'street-style'));

    // Hiding a product hides every offer of it; restoring brings it back unchanged.
    const productId = before[0]!.productId;
    const retailerProduct = (await platformProducts(pool, scope, { q: 'blue tee' })).products[0]!;
    assert.equal(retailerProduct.state, 'visible');
    await decideProduct(pool, scope, { productId: retailerProduct.productId, state: 'removed', reason: 'Counterfeit' }, 'fixture:admin');
    assert(!(await searchCatalog(pool, scope, 'blue tee', 5)).some(row => row.productId === productId));
    assert.equal((await platformProducts(pool, scope, { state: 'removed' })).products.length, 1);
    await assert.rejects(decideProduct(pool, scope, { productId: 'no-such-product', state: 'hidden', reason: 'x' }, 'fixture:admin'), /product_not_found/);
    await decideProduct(pool, scope, { productId: retailerProduct.productId, state: 'visible', reason: 'Verified' }, 'fixture:admin');
    assert((await searchCatalog(pool, scope, 'blue tee', 5)).some(row => row.productId === productId));

    // Quality report: the fixture has products without attributes; nothing is uncategorised.
    const quality = await qualityReport(pool, scope);
    assert(quality.checkedProducts > 50); assert.equal(quality.counts.unmapped_category, undefined);
    // Audit: every decision, newest first, with a hashed actor and the reason.
    const audit = (await auditLog(pool, scope)).events;
    assert.deepEqual(audit.map(event => event.state), ['visible', 'removed', 'active', 'suspended']);
    assert.equal(audit[1]!.reason, 'Counterfeit'); assert.match(audit[0]!.actor, /^[0-9a-f]{8}$/);
  } finally { await retailer.close(); await retailerDb.end(); await pool.end(); await pg.postgres.stop(); }
});

test('signed out, the portal shows no tab and no workspace, only the way to sign in', () => {
  const html = portalPage('/signed-out', undefined, {}, { state: 'unavailable', fields: [] });
  assert.match(html, /You are signed out/); assert.match(html, /<a class="button" href="\/login">Sign in<\/a>/);
  assert.doesNotMatch(html, /<nav/); assert.doesNotMatch(html, /href="\/(catalog|orders|checkout|channels|policies|access|platform)/);
});

test('retailer operators and the super admin see different tabs', () => {
  const page = (role: 'operator' | 'super_admin', route: string) => portalPage(route, undefined, {}, { state: 'connected', fields: [] }, undefined, [], undefined, undefined,
    undefined, undefined, undefined, undefined, undefined, undefined, undefined, { role });
  const retailer = page('operator', '/orders');
  for (const tab of ['/catalog', '/imports', '/checkout', '/channels', '/policies']) assert(retailer.includes(`href="${tab}"`), tab);
  for (const tab of ['/platform', '/platform/catalog', '/platform/audit']) assert(!retailer.includes(`href="${tab}"`), tab);
  const admin = page('super_admin', '/platform');
  for (const tab of ['/platform', '/platform/catalog', '/platform/orders', '/platform/health', '/platform/audit', '/access']) assert(admin.includes(`href="${tab}"`), tab);
  for (const tab of ['/catalog', '/imports', '/checkout', '/channels', '/policies']) assert(!admin.includes(`href="${tab}"`), tab);
  assert.match(admin, /SUPER ADMIN/); assert.match(admin, /Retailers could not be loaded/);
});
