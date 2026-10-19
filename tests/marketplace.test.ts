import {approveFixtureMapping as approveMapping} from './fixtures/channels.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { localPostgres } from '../scripts/local-postgres.ts';
import { database } from '../apps/api/db.ts';
import { apiServer } from '../apps/api/server.ts';
import { searchCatalog } from '../apps/api/catalog.ts';
import { defaultMapping, mapItem, type Scope } from '../packages/contracts/catalog.ts';
import { marketplaceRetailerItems, retailerItems } from '../packages/contracts/retailer-fixture.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { executeRetailerOperation } from '../apps/mock-retailer/commerce.ts';
import { retailerOperations } from '../apps/api/retailer.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { platformProfile } from '../apps/demo-client/ucp.ts';
import { guestToken, ucpGuestClient } from '../apps/api/guest-shopping.ts';
import { AppError } from '../packages/contracts/errors.ts';
import { productArt } from '../packages/contracts/product-art.ts';

test('marketplace fixture: explicit options, 2-3 synthetic sellers per product and strict offer facts', () => {
  const items = marketplaceRetailerItems('https://shop.example/');
  assert.equal(new Set(items.map(item => item.ma_bien_the)).size, items.length);
  const sellers = new Map<string, Set<string>>();
  for (const item of items) {
    const mapped = mapItem(item);
    assert(mapped.options?.size && mapped.options.color && mapped.seller && mapped.delivery && mapped.category && mapped.productTitle);
    assert(item.anh.startsWith('https://shop.example/assets/'));
    sellers.set(item.ma_san_pham, (sellers.get(item.ma_san_pham) ?? new Set()).add(item.nguoi_ban!.ma));
  }
  assert([...sellers.values()].every(set => set.size >= 2 && set.size <= 3));
  // Earlier items without offer facts stay valid; malformed offer facts are rejected.
  assert.equal(mapItem(retailerItems[0]).seller, undefined);
  const base = items[0]!;
  for (const invalid of [{ giao_hang: { phi: '1000', ngay_toi_thieu: 5, ngay_toi_da: 2 } }, { giao_hang: { phi: '1.5', ngay_toi_thieu: 1, ngay_toi_da: 2 } },
    { nguoi_ban: { ma: 'Bad Seller', ten: 'x' } }, { danh_muc: 'Áo' }, { thuoc_tinh: { kich_co: '' } }, { thuoc_tinh: { mau: 'x', extra: 1 } }])
    assert.throws(() => mapItem({ ...base, ...invalid }), JSON.stringify(invalid));
  const art = productArt({ category: 'ao', color: 'đỏ', label: '<script>"x"</script>' });
  assert(art.startsWith('<svg') && !art.includes('<script') && art.includes('#d23a3a'));
});

test('marketplace retailer: offers priced per seller, bundle promotions, vouchers and grouped search', { timeout: 120000 }, async () => {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' }; const token = randomUUID();
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example' });
  let api: ReturnType<typeof apiServer> | undefined;
  try {
    await seedRetailer(retailerDb, marketplaceRetailerItems(), 3);
    const origin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const mapping = await approveMapping(pool, scope, defaultMapping, 'marketplace-test');
    await enqueueImport(pool, scope, mapping); await runImportJob(pool, scope, origin, token, true);

    // One product, all of its offers: 2 sizes x 3 sellers, with seller, delivery and options on every row.
    const shirt = await searchCatalog(pool, scope, 'ao thun xanh', 1);
    assert.equal(shirt.length, 6); assert(shirt.every(row => row.productId === shirt[0]!.productId && row.productTitle === 'Áo thun xanh'));
    assert.deepEqual(new Set(shirt.map(row => row.seller?.name)), new Set(['ShowMeOut Official', 'Tiệm Áo Phố', 'Kho Thời Trang 24h']));
    assert.deepEqual(new Set(shirt.map(row => row.options?.size)), new Set(['M', 'L']));
    const fast = shirt.find(row => row.seller?.id === 'kho-24h' && row.options?.size === 'M')!;
    assert.deepEqual(fast.delivery, { feeMinor: 0, minDays: 1, maxDays: 2 }); assert.equal(fast.priceMinor, 165000);
    const polo = await searchCatalog(pool, scope, 'polo basic', 5);
    assert.deepEqual(new Set(polo.map(row => row.options?.color)), new Set(['trắng', 'xanh navy']));
    assert.equal((await searchCatalog(pool, scope, 'polo basic navy', 5)).every(row => row.options?.color === 'xanh navy'), true);
    // The seller's name is not search text: "trắng" does not match every offer of "Kho Thời Trang 24h".
    assert((await searchCatalog(pool, scope, 'thun trang', 10)).every(row => row.options?.color === 'trắng'));
    // A kind of product finds that kind, never every offer of a shop whose name contains the word ("Tiệm Áo Phố" does not sell "áo").
    const tops = await searchCatalog(pool, scope, 'ao', 50);
    assert(tops.length > 0 && tops.every(row => row.category === 'ao'));
    assert((await searchCatalog(pool, scope, 'quan', 50)).every(row => row.category === 'quan'));
    assert.equal((await searchCatalog(pool, scope, 'tiem pho', 50)).length, 0);
    // A colour narrows to that colour ("den" is black, not denim); a price in the query is a bound, not a word to find.
    const black = await searchCatalog(pool, scope, 'quần đen', 50);
    assert(black.length > 0 && black.every(row => row.category === 'quan' && row.options?.color === 'đen'));
    const dear = await searchCatalog(pool, scope, 'áo trên 200k', 50);
    assert(dear.length > 0 && dear.every(row => row.category === 'ao' && row.priceMinor! >= 200000));
    const cheap = await searchCatalog(pool, scope, 'quần dưới 200 nghìn', 50);
    assert(cheap.length > 0 && cheap.every(row => row.category === 'quan' && row.priceMinor! <= 200000));
    const range = await searchCatalog(pool, scope, 'áo từ 150k đến 190k', 50);
    assert(range.length > 0 && range.every(row => row.category === 'ao' && row.priceMinor! >= 150000 && row.priceMinor! <= 190000));
    assert.equal((await searchCatalog(pool, scope, 'áo', 50, undefined, { min: 200000 })).every(row => row.priceMinor! >= 200000), true);
    assert.equal((await searchCatalog(pool, scope, 'áo trên 5 triệu', 50)).length, 0);
    assert.equal((await searchCatalog(pool, scope, 'áo khoác den', 50)).length, 0); // The "denim" jacket is not black.
    assert.equal((await searchCatalog(pool, scope, 'hoodie den', 1)).find(row => row.seller?.id === 'tiem-ao-pho' && row.options?.size === 'L')?.availability, 'out_of_stock');

    // The retailer prices each offer from its own snapshot and applies the bundle before SAVE10.
    const ownerKey = `owner-${randomUUID()}`;
    const jeans = (await searchCatalog(pool, scope, 'quan jean xanh', 1)).find(row => row.seller?.id === 'smo-official' && row.options?.size === 'M')!;
    const create = { operationId: randomUUID(), ownerKey, type: 'create_cart' as const, codes: ['SAVE10'],
      items: [{ variantId: fast.retailerVariantId, quantity: 1 }, { variantId: jeans.retailerVariantId, quantity: 2 }] };
    const created = await executeRetailerOperation(retailerDb, create) as unknown as { status: string; cart: Record<string, any> };
    const cart = created.cart;
    assert.equal(cart.items[0].unitPrice, 165000); assert.match(cart.items[0].title, /Kho Thời Trang 24h/);
    assert.equal(cart.subtotal, 165000 + 2 * jeans.priceMinor!);
    assert.deepEqual(cart.promotions, [{ code: 'COMBO_AO_QUAN', title: 'Combo áo + quần: giảm 50.000 ₫ mỗi bộ', amount: 50000 }]);
    assert.equal(cart.discount, 50000 + Math.floor((cart.subtotal - 50000) / 10)); assert.equal(cart.total, cart.subtotal - cart.discount);
    assert.deepEqual(await executeRetailerOperation(retailerDb, create), created); // Idempotent replay.
    // The middleware adapter validates the promotions it reads back.
    const adapter = retailerOperations(origin, token, true);
    assert.deepEqual((await adapter.getCart(cart.id, ownerKey)).promotions, cart.promotions);
    // Two tops and two trousers make two sets; without trousers there is no bundle.
    const two = await executeRetailerOperation(retailerDb, { operationId: randomUUID(), ownerKey, type: 'replace_cart', cartId: cart.id, expectedRevision: 1,
      items: [{ variantId: fast.retailerVariantId, quantity: 2 }, { variantId: jeans.retailerVariantId, quantity: 2 }] }) as unknown as { cart: Record<string, any> };
    assert.equal(two.cart.promotions[0].amount, 100000); assert.deepEqual(two.cart.vouchers, []);
    const voucher = await executeRetailerOperation(retailerDb, { operationId: randomUUID(), ownerKey, type: 'set_vouchers', cartId: cart.id, expectedRevision: 2, codes: ['SAVE10'] }) as unknown as { cart: Record<string, any> };
    assert.equal(voucher.cart.discount, 100000 + Math.floor((voucher.cart.subtotal - 100000) / 10));
    const alone = await executeRetailerOperation(retailerDb, { operationId: randomUUID(), ownerKey, type: 'replace_cart', cartId: cart.id, expectedRevision: 3,
      items: [{ variantId: fast.retailerVariantId, quantity: 1 }] }) as unknown as { cart: Record<string, any> };
    assert.deepEqual(alone.cart.promotions, []); assert.equal(alone.cart.discount, 0);
    const socks = (await searchCatalog(pool, scope, 'vo the thao trang', 1)).find(row => row.seller?.id === 'smo-official')!;
    const pair = await executeRetailerOperation(retailerDb, { operationId: randomUUID(), ownerKey, type: 'replace_cart', cartId: cart.id, expectedRevision: 4,
      items: [{ variantId: socks.retailerVariantId, quantity: 2 }] }) as unknown as { cart: Record<string, any> };
    assert.deepEqual(pair.cart.promotions, [{ code: 'VO_TU_2_DOI', title: 'Mua từ 2 đôi vớ: giảm 10% tiền vớ', amount: Math.floor(2 * socks.priceMinor! / 10) }]);

    // Product illustrations are public on the retailer, drawn from the row's own facts; unknown files are 404.
    const image = await retailer.inject({ url: new URL(shirt[0]!.imageUrl).pathname });
    assert.equal(image.statusCode, 200); assert.equal(image.headers['content-type'], 'image/svg+xml'); assert(image.body.includes('#2f6fd6'));
    assert.equal((await retailer.inject({ url: '/assets/nope.svg' })).statusCode, 404);
    assert.equal((await retailer.inject({ url: '/assets/..%2Fsecret' })).statusCode, 404);

    // UCP reports the same retailer discount: the automatic bundle and the voucher's remainder, valid against the locked schema.
    const platformUrl = 'https://platform.example/.well-known/ucp';
    api = apiServer(pool, { origin: 'https://business.example', issuer: 'https://identity.example/', scope, guestShopping: true,
      authenticate: async () => { throw new AppError('unauthorized', 401); },
      ucp: { platformProfileUrl: platformUrl, platformProfile: platformProfile(true) },
      ucpCommerce: { retailer: adapter, clients: [] } });
    const catalog = await api.inject({ method: 'POST', url: '/ucp/catalog/search',
      headers: { host: 'business.example', 'ucp-agent': `profile="${platformUrl}"`, 'request-id': randomUUID() }, payload: { query: 'ao thun xanh' } });
    assert.equal(catalog.statusCode, 200, catalog.body);
    const product = catalog.json().products.find((product: { id: string }) => product.id === fast.productId);
    assert.equal(product.title, fast.productTitle);
    const offer = product.variants.find((variant: { id: string }) => variant.id === fast.id);
    assert.deepEqual(offer.options, [{ name: 'size', label: fast.options!.size }, { name: 'color', label: fast.options!.color }]);
    assert.equal(offer.seller.name, fast.seller!.name); assert.equal(offer.price.amount, fast.priceMinor);
    assert.deepEqual(offer.metadata.showmeout.delivery, fast.delivery); assert.equal(offer.metadata.showmeout.snapshotFresh, true);
    // UCP answers the same questions: only the matching variants of a product, and a price in the query or in filters.price bounds them.
    const ucpSearch = async (payload: unknown) => (await api!.inject({ method: 'POST', url: '/ucp/catalog/search',
      headers: { host: 'business.example', 'ucp-agent': `profile="${platformUrl}"`, 'request-id': randomUUID() }, payload: payload as object })).json().products as
      { title: string; variants: { price: { amount: number }; options: { name: string; label: string }[] }[] }[];
    const ucpBlack = await ucpSearch({ query: 'quần đen' });
    assert(ucpBlack.length > 0 && ucpBlack.every(item => /^Quần/.test(item.title) && item.variants.every(each => each.options.some(option => option.name === 'color' && option.label === 'đen'))));
    const ucpDear = await ucpSearch({ query: 'áo trên 200k' });
    assert(ucpDear.length > 0 && ucpDear.every(item => /^Áo/.test(item.title) && item.variants.every(each => each.price.amount >= 200000)));
    const ucpFiltered = await ucpSearch({ query: 'áo', filters: { price: { max: 100000 } }, context: { currency: 'VND' } });
    assert(ucpFiltered.length > 0 && ucpFiltered.every(item => item.variants.every(each => each.price.amount <= 100000)));
    assert.deepEqual(await ucpSearch({ query: 'áo dưới 50k' }), []);
    const proof = guestToken();
    const headers = () => ({ host: 'business.example', 'content-type': 'application/json', 'ucp-agent': `profile="${platformUrl}"`,
      'x-shopping-session': proof, 'request-id': randomUUID(), 'idempotency-key': randomUUID() });
    assert.equal((await api.inject({ method: 'POST', url: '/ucp/shopping-sessions', headers: headers(), payload: {} })).statusCode, 200);
    assert(ucpGuestClient(platformUrl));
    const ucpCart = await api.inject({ method: 'POST', url: '/ucp/carts', headers: headers(), payload: JSON.stringify({
      line_items: [{ item: { id: fast.id }, quantity: 1 }, { item: { id: jeans.id }, quantity: 1 }], discounts: { codes: ['SAVE10'] } }) });
    assert.equal(ucpCart.statusCode, 201, ucpCart.body);
    const body = ucpCart.json();
    const discount = -body.totals.find((total: { type: string }) => total.type === 'discount').amount;
    assert.deepEqual(body.discounts.applied, [{ title: 'Combo áo + quần: giảm 50.000 ₫ mỗi bộ', amount: 50000, automatic: true },
      { code: 'SAVE10', title: 'SAVE10', amount: discount - 50000 }]);
  } finally {
    await api?.close(); await retailer.close(); await pool.end(); await retailerDb.end();
    await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true });
  }
});
