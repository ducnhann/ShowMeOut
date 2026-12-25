import { shopData } from '../packages/contracts/shop-demo-data.ts';
import {approveFixtureMapping as approveMapping} from './fixtures/channels.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { localPostgres } from '../scripts/local-postgres.ts';
import { database, scoped } from '../apps/api/db.ts';
import { apiServer } from '../apps/api/server.ts';
import { searchCatalog } from '../apps/api/catalog.ts';
import { defaultMapping, mapItem, type Scope } from '../packages/contracts/catalog.ts';
import { marketplaceRetailerItems, photoNameOf, retailerItems } from '../packages/contracts/retailer-fixture.ts';
import { photoKeyPattern, productPhotoKeys } from '../packages/contracts/product-photos.ts';
import { readdir, readFile } from 'node:fs/promises';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { executeRetailerOperation } from '../apps/mock-retailer/commerce.ts';
import { retailerOperations } from '../apps/api/retailer.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { platformProfile } from '../apps/demo-client/ucp.ts';
import { guestToken, ucpGuestClient } from '../apps/api/guest-shopping.ts';
import { AppError } from '../packages/contracts/errors.ts';
import { demoShops } from '../packages/contracts/demo-shops.ts';
import { productArt } from '../packages/contracts/product-art.ts';
import { summarizeShop } from '../apps/demo-client/shop-overview.ts';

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
  // Every product URL is a valid URI even for "One size" items (a raw space fails UCP's uri format on every response that lists them).
  assert(items.every(item => !/\s/.test(item.url!) && new URL(item.url!).searchParams.get('size') === item.thuoc_tinh!.kich_co));
  // Earlier items without offer facts stay valid; malformed offer facts are rejected.
  assert.equal(mapItem(retailerItems[0]).seller, undefined);
  const base = items[0]!;
  for (const invalid of [{ giao_hang: { phi: '1000', ngay_toi_thieu: 5, ngay_toi_da: 2 } }, { giao_hang: { phi: '1.5', ngay_toi_thieu: 1, ngay_toi_da: 2 } },
    { nguoi_ban: { ma: 'Bad Seller', ten: 'x' } }, { danh_muc: '<b>' }, { danh_muc: '' }, { thuoc_tinh: { kich_co: '' } }, { thuoc_tinh: { mau: 'x', extra: 1 } }])
    assert.throws(() => mapItem({ ...base, ...invalid }), JSON.stringify(invalid));
  const art = productArt({ category: 'tops', color: 'red', label: '<script>"x"</script>' });
  assert(art.startsWith('<svg') && !art.includes('<script') && art.includes('#d23a3a'));
});

test('every shipped product photo has a file and a credit, and only those products name a .jpg', async () => {
  const names = (await readdir(new URL('../assets/products/', import.meta.url))).filter(name => name.endsWith('.jpg')).map(name => name.slice(0, -4)).sort();
  // The folder, the list the code reads and the credits can never drift apart.
  assert.deepEqual(names, [...productPhotoKeys].sort(), 'assets/products and productPhotoKeys must hold the same photos');
  const credits = await readFile(new URL('../assets/products/SOURCES.md', import.meta.url), 'utf8');
  for (const name of names) {
    assert.match(credits, new RegExp('`' + name + '\\.jpg`'), name + ' needs a credit in SOURCES.md');
    const bytes = await readFile(new URL(`../assets/products/${name}.jpg`, import.meta.url));
    assert(bytes[0] === 0xff && bytes[1] === 0xd8, name + ' must be a JPEG');
    assert(bytes.length < 400_000, name + ' must stay under 400 KB');
    assert.match(name, photoKeyPattern);
  }
  // The feed names a photo only where one exists, and the demo catalog has one for every product colour.
  const items = [...marketplaceRetailerItems('https://shop.example/'), ...[...demoShops, ...shopData("https://shop.example")].flatMap(shop => shop.items(1))];
  const photographed = new Set(items.filter(item => item.anh.endsWith('.jpg')).map(item => photoNameOf(item.anh)!));
  assert.deepEqual([...photographed].sort(), names);
  assert.equal(photoNameOf('https://shop.example/assets/shirt-01-blue.svg'), undefined, 'an illustration is not named as a photo');
  assert.deepEqual(items.filter(item => !item.anh.endsWith('.jpg')).map(item => item.anh), [], 'every demo product shows a photograph');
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
    const shirt = await searchCatalog(pool, scope, 'blue tee', 1);
    assert.equal(shirt.length, 6); assert(shirt.every(row => row.productId === shirt[0]!.productId && row.productTitle === 'Blue tee'));
    assert.deepEqual(new Set(shirt.map(row => row.seller?.name)), new Set(['Mây Studio', 'Street Style Shop', 'Fashion Depot 24h']));
    assert.deepEqual(new Set(shirt.map(row => row.options?.size)), new Set(['M', 'L']));
    const fast = shirt.find(row => row.seller?.id === 'depot-24h' && row.options?.size === 'M')!;
    assert.deepEqual(fast.delivery, { feeMinor: 0, minDays: 1, maxDays: 2 }); assert.equal(fast.priceMinor, 165000);
    const polo = await searchCatalog(pool, scope, 'basic polo', 5);
    assert.deepEqual(new Set(polo.map(row => row.options?.color)), new Set(['white', 'navy']));
    assert.equal((await searchCatalog(pool, scope, 'basic polo navy', 5)).every(row => row.options?.color === 'navy'), true);
    // The seller's name is not search text: "style" does not match every offer of "Street Style Shop".
    assert.equal((await searchCatalog(pool, scope, 'style', 50)).length, 0);
    // A kind of product finds that kind, never every offer of a shop whose name contains the word ("Fashion Depot 24h" does not sell "fashion").
    const tees = await searchCatalog(pool, scope, 'tee', 50);
    assert(tees.length > 0 && tees.every(row => row.category === 'tops'));
    assert((await searchCatalog(pool, scope, 'jeans', 50)).every(row => row.category === 'bottoms'));
    assert.equal((await searchCatalog(pool, scope, 'fashion depot', 50)).length, 0);
    // A colour narrows to that colour ("red" is red, not a word inside another); a price in the query is a bound, not a word to find.
    // The same shop answers in Vietnamese, with or without accents.
    const ids = (rows: { id: string }[]) => rows.map(row => row.id).sort();
    assert.deepEqual(ids(await searchCatalog(pool, scope, 'áo thun', 50)), ids(tees));
    assert.deepEqual(ids(await searchCatalog(pool, scope, 'tìm ao thun', 50)), ids(tees));
    assert.deepEqual(ids(await searchCatalog(pool, scope, 'quần jean đen', 50)), ids(await searchCatalog(pool, scope, 'black jeans', 50)));
    for (const words of ['giày', 'áo khoác', 'váy', 'túi xách']) assert.notEqual((await searchCatalog(pool, scope, words, 50)).length, 0, words);
    const black = await searchCatalog(pool, scope, 'black jeans', 50);
    assert(black.length > 0 && black.every(row => row.category === 'bottoms' && row.options?.color === 'black'));
    const dear = await searchCatalog(pool, scope, 'polo over 200k', 50);
    assert(dear.length > 0 && dear.every(row => row.category === 'tops' && row.priceMinor! >= 200000));
    const cheap = await searchCatalog(pool, scope, 'shorts under 300 thousand', 50);
    assert(cheap.length > 0 && cheap.every(row => row.category === 'bottoms' && row.priceMinor! <= 300000));
    const range = await searchCatalog(pool, scope, 'tee from 150k to 190k', 50);
    assert(range.length > 0 && range.every(row => row.category === 'tops' && row.priceMinor! >= 150000 && row.priceMinor! <= 190000));
    // Vietnamese price phrasing still works as a bound.
    assert((await searchCatalog(pool, scope, 'tee tren 150k', 50)).every(row => row.priceMinor! >= 150000));
    assert.equal((await searchCatalog(pool, scope, 'tee', 50, undefined, { min: 200000 })).every(row => row.priceMinor! >= 200000), true);
    assert.equal((await searchCatalog(pool, scope, 'tee over 5 million', 50)).length, 0);
    assert.equal((await searchCatalog(pool, scope, 'red jacket', 50)).length, 0); // No jacket comes in red.
    // A category filter keeps only those kinds; it works with words, with a price bound, and on its own with no words at all.
    const onlyShoes = await searchCatalog(pool, scope, '', 50, undefined, {}, ['Shoes']);
    assert(onlyShoes.length > 0 && onlyShoes.every(row => row.category === 'shoes'));
    assert.equal((await searchCatalog(pool, scope, 'tee', 50, undefined, {}, ['shoes'])).length, 0);
    const bothKinds = await searchCatalog(pool, scope, '', 50, undefined, {}, ['socks', 'shoes']);
    assert(bothKinds.some(row => row.category === 'socks') && bothKinds.some(row => row.category === 'shoes') && bothKinds.every(row => ['socks', 'shoes'].includes(row.category!)));
    assert((await searchCatalog(pool, scope, '', 50, undefined, { min: 500000 }, ['shoes'])).every(row => row.priceMinor! >= 500000));
    await assert.rejects(searchCatalog(pool, scope, '', 50, undefined, {}, Array(11).fill('shoes')), /invalid_search/);
    assert.equal((await searchCatalog(pool, scope, 'black hoodie', 1)).find(row => row.seller?.id === 'street-style' && row.options?.size === 'L')?.availability, 'out_of_stock');

    // The retailer prices each offer from its own snapshot and applies the bundle before SAVE10.
    const ownerKey = `owner-${randomUUID()}`;
    // Promotions are per seller, so the combo pairs a top and jeans from the same shop.
    const jeans = (await searchCatalog(pool, scope, 'blue jeans', 1)).find(row => row.seller?.id === 'depot-24h' && row.options?.size === 'M')!;
    const create = { operationId: randomUUID(), ownerKey, type: 'create_cart' as const, codes: ['SAVE10'],
      items: [{ variantId: fast.retailerVariantId, quantity: 1 }, { variantId: jeans.retailerVariantId, quantity: 2 }] };
    const created = await executeRetailerOperation(retailerDb, create) as unknown as { status: string; cart: Record<string, any> };
    const cart = created.cart;
    assert.equal(cart.items[0].unitPrice, 165000); assert.match(cart.items[0].title, /Fashion Depot 24h/);
    assert.equal(cart.subtotal, 165000 + 2 * jeans.priceMinor!);
    assert.deepEqual(cart.promotions, [{ code: 'TOP_BOTTOM_COMBO', title: 'Top + bottom combo: 50,000 VND off each set', amount: 50000 }]);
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
    const socks = (await searchCatalog(pool, scope, 'white sports socks', 1)).find(row => row.seller?.id === 'smo-official')!;
    const pair = await executeRetailerOperation(retailerDb, { operationId: randomUUID(), ownerKey, type: 'replace_cart', cartId: cart.id, expectedRevision: 4,
      items: [{ variantId: socks.retailerVariantId, quantity: 2 }] }) as unknown as { cart: Record<string, any> };
    assert.deepEqual(pair.cart.promotions, [{ code: 'SOCKS_2_PLUS', title: 'Buy 2 or more pairs of socks: 10% off socks', amount: Math.floor(2 * socks.priceMinor! / 10) }]);

    // Product photographs are public on the retailer, only those a row of the current snapshot names; unknown files are 404.
    const image = await retailer.inject({ url: new URL(shirt[0]!.imageUrl).pathname });
    assert.equal(image.statusCode, 200); assert.equal(image.headers['content-type'], 'image/jpeg');
    assert.equal((await retailer.inject({ url: '/assets/nope.svg' })).statusCode, 404);
    assert.equal((await retailer.inject({ url: '/assets/..%2Fsecret' })).statusCode, 404);

    // UCP reports the same retailer discount: the automatic bundle and the voucher's remainder, valid against the locked schema.
    const platformUrl = 'https://platform.example/.well-known/ucp';
    api = apiServer(pool, { origin: 'https://business.example', issuer: 'https://identity.example/', scope, guestShopping: true,
      authenticate: async () => { throw new AppError('unauthorized', 401); },
      ucp: { platformProfileUrl: platformUrl, platformProfile: platformProfile(true) },
      ucpCommerce: { retailer: adapter, clients: [] } });
    const catalog = await api.inject({ method: 'POST', url: '/ucp/catalog/search',
      headers: { host: 'business.example', 'ucp-agent': `profile="${platformUrl}"`, 'request-id': randomUUID() }, payload: { query: 'blue tee' } });
    assert.equal(catalog.statusCode, 200, catalog.body);
    const product = catalog.json().products.find((product: { id: string }) => product.id === fast.productId);
    assert.equal(product.title, fast.productTitle);
    const offer = product.variants.find((variant: { id: string }) => variant.id === fast.id);
    assert.deepEqual(offer.options, [{ name: 'size', label: fast.options!.size }, { name: 'color', label: fast.options!.color }]);
    assert.equal(offer.seller.name, fast.seller!.name); assert.equal(offer.price.amount, fast.priceMinor);
    assert.deepEqual(offer.metadata.showmeout.delivery, fast.delivery); assert.equal(offer.metadata.showmeout.snapshotFresh, true);
    // UCP answers the same questions: only the matching variants of a product, and a price in the query or in filters.price bounds them.
    const ucpSearch = async (payload: unknown) => {
      const response = await api!.inject({ method: 'POST', url: '/ucp/catalog/search',
        headers: { host: 'business.example', 'ucp-agent': `profile="${platformUrl}"`, 'request-id': randomUUID() }, payload: payload as object });
      assert.equal(response.statusCode, 200, response.body);
      return response.json().products as { title: string; variants: { price: { amount: number }; options: { name: string; label: string }[] }[] }[];
    };
    const ucpBlack = await ucpSearch({ query: 'black jeans' });
    assert(ucpBlack.length > 0 && ucpBlack.every(item => /jeans/.test(item.title) && item.variants.every(each => each.options.some(option => option.name === 'color' && option.label === 'black'))));
    const ucpDear = await ucpSearch({ query: 'polo over 200k' });
    assert(ucpDear.length > 0 && ucpDear.every(item => /polo/i.test(item.title) && item.variants.every(each => each.price.amount >= 200000)));
    const ucpFiltered = await ucpSearch({ query: 'tee', filters: { price: { max: 100000 } }, context: { currency: 'VND' } });
    assert(ucpFiltered.length > 0 && ucpFiltered.every(item => item.variants.every(each => each.price.amount <= 100000)));
    assert.deepEqual(await ucpSearch({ query: 'tee under 50k' }), []);
    // What a product is beyond its name reaches the shopper: a need ("beach") finds products by their occasion, the specific type
    // narrows a category, and the product carries its own description and tags rather than repeating its title.
    type Facts = { id: string; title: string; description: { plain: string }; tags: string[]; categories: { value: string; taxonomy: string }[] };
    const beach = await ucpSearch({ query: 'beach', pagination: { limit: 50 } }) as unknown as Facts[];
    assert(beach.length >= 5 && beach.every(item => item.tags.includes('beach')), 'every product found for "beach" is tagged for the beach');
    assert(beach.some(item => item.title === 'Quick-dry board shorts') && beach.some(item => item.title === 'Slide sandals'));
    const sandals = await ucpSearch({ query: '', filters: { categories: ['sandals'] } }) as unknown as Facts[];
    assert(sandals.length > 0 && sandals.every(item => item.categories.some(entry => entry.taxonomy === 'showmeout_type' && entry.value === 'sandals') && item.categories[0]!.value === 'shoes' && item.categories[0]!.taxonomy === 'showmeout'));
    assert.notEqual(sandals[0]!.description.plain, sandals[0]!.title);
    // The categories list_categories reads: the system taxonomy, with real counts and types, read back through the shop overview.
    const categoriesRead = (await api!.inject({ method: 'GET', url: '/ucp/categories',
      headers: { host: 'business.example', 'ucp-agent': `profile="${platformUrl}"`, 'request-id': randomUUID() } })).json();
    const shoes = summarizeShop(categoriesRead).categories.find(entry => entry.name === 'shoes')!;
    assert(shoes.products >= 6 && shoes.types.some(type => type.name === 'sandals') && shoes.types.some(type => type.name === 'boots'), JSON.stringify(shoes));
    assert.deepEqual(summarizeShop(categoriesRead).categories.map(entry => entry.name), ['tops', 'bottoms', 'dresses', 'socks', 'shoes', 'accessories']);
    assert((await ucpSearch({ query: 'party', pagination: { limit: 50 } }) as unknown as Facts[]).some(item => item.title === 'Sequin party dress'));
    assert((await ucpSearch({ query: 'winter', pagination: { limit: 50 } }) as unknown as Facts[]).some(item => item.title === 'Long wool-blend coat'));
    // filters.categories narrows a search to the retailer's own categories (any listed one), with or without words; each product
    // answers with its category so a client can offer the filter. A category cannot narrow a lookup (400, as before).
    const categoryOf = (item: unknown) => (item as { categories?: { value: string; taxonomy: string }[] }).categories?.[0];
    const sockItems = await ucpSearch({ query: '', filters: { categories: ['Socks'] } });
    assert(sockItems.length > 0 && sockItems.every(item => categoryOf(item)?.value === 'socks' && categoryOf(item)?.taxonomy === 'showmeout'), JSON.stringify(sockItems.map(categoryOf)));
    assert.deepEqual(await ucpSearch({ query: 'tee', filters: { categories: ['socks'] } }), []);
    const twoKinds = await ucpSearch({ query: '', filters: { categories: ['socks', 'bottoms'] }, pagination: { limit: 50 } });
    assert(twoKinds.some(item => categoryOf(item)?.value === 'socks') && twoKinds.some(item => categoryOf(item)?.value === 'bottoms') && twoKinds.every(item => ['socks', 'bottoms'].includes(categoryOf(item)!.value)));
    // A product that ships with a photograph names it, so a client can show the photo from its own files.
    const belts = await ucpSearch({ query: 'belt' }) as unknown as { variants: { metadata?: { showmeout?: { photo?: string } } }[] }[];
    assert(belts.length > 0 && belts.every(item => item.variants.every(each => each.metadata?.showmeout?.photo === 'belt-01-brown')));
    const blueTees = await ucpSearch({ query: 'blue tee' }) as unknown as { variants: { metadata?: { showmeout?: { photo?: string } } }[] }[];
    assert(blueTees.length > 0 && blueTees.every(item => item.variants.every(each => each.metadata?.showmeout?.photo === 'shirt-01-blue')));
    // An expired price snapshot is not an empty shop: the response says so, instead of looking like a shop with no stock.
    await scoped(pool, scope, db => db.query("UPDATE variants SET commercial_expires_at=now()-interval '1 minute'"));
    const staleSearch = await api.inject({ method: 'POST', url: '/ucp/catalog/search',
      headers: { host: 'business.example', 'ucp-agent': `profile="${platformUrl}"`, 'request-id': randomUUID() }, payload: { query: 'tee' } });
    assert.equal(staleSearch.statusCode, 200);
    assert.deepEqual(staleSearch.json().products, []);
    assert.match(staleSearch.json().messages?.[0]?.content ?? '', /catalog_snapshot_stale/);
    await scoped(pool, scope, db => db.query("UPDATE variants SET commercial_expires_at=now()+interval '15 minutes'"));
    assert((await ucpSearch({ query: 'tee' })).length > 0, 'a refreshed snapshot sells again');
    const badCategories = await api.inject({ method: 'POST', url: '/ucp/catalog/search', headers: { host: 'business.example', 'ucp-agent': `profile="${platformUrl}"`, 'request-id': randomUUID() },
      payload: { query: '', filters: { categories: Array(11).fill('socks') } } });
    assert.equal(badCategories.statusCode, 400); assert.match(badCategories.body, /categories must be/);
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
    assert.deepEqual(body.discounts.applied, [{ title: 'Top + bottom combo: 50,000 VND off each set', amount: 50000, automatic: true },
      { code: 'SAVE10', title: 'SAVE10', amount: discount - 50000 }]);
  } finally {
    await api?.close(); await retailer.close(); await pool.end(); await retailerDb.end();
    await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true });
  }
});
