import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileFixture } from './fixtures/catalog-file.ts';
import { importedOffers, searchCatalog } from '../apps/api/catalog.ts';
import { retailerOperations } from '../apps/api/retailer.ts';
import { retailerServer } from '../apps/mock-retailer/server.ts';
import { localPostgres } from '../scripts/local-postgres.ts';
import { database } from '../apps/api/db.ts';
import { RegistrationFormSchema } from '../packages/contracts/shop-profile.ts';

test('a website is asked only from a shop that sells on it', () => {
  const form = { shopName: 'Shop nhỏ', contactName: 'Lan', email: 'lan@shop.example', phone: '0901234567', industry: 'fashion', acceptTerms: 'on' };
  assert(RegistrationFormSchema.safeParse({ ...form, orderMode: 'showmeout' }).success);
  assert(RegistrationFormSchema.safeParse({ ...form, orderMode: 'website', website: 'shop.example' }).success);
  assert.deepEqual(RegistrationFormSchema.safeParse({ ...form, orderMode: 'website' }).error!.issues.map(issue => [issue.path[0], issue.message]), [['website', 'website_required']]);
  assert(!RegistrationFormSchema.safeParse(form).success, 'the shop always chooses');
});

test('a shop that only imports a file is bought at its file\'s price, for a week, without promotions it did not make', { timeout: 240000 }, async t => {
  const f = await fileFixture(t), pg = await localPostgres(), retailerDb = database(pg.retailerUrl), token = randomUUID() + randomUUID();
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example', importedShops: importedOffers(f.pool, f.scope) });
  t.after(async () => { await retailer.close(); await retailerDb.end(); await pg.postgres.stop(); });
  const commerce = retailerOperations(await retailer.listen({ host: '127.0.0.1', port: 0 }), token, true, 'https://retailer.example');
  // Two days old and without a single product link.
  await f.accept([f.row(1, { url: '', danh_muc: 'Áo thun' }), f.row(2, { url: '', danh_muc: 'Quần jeans' }), f.row(3, { url: '', ton_kho: 'tam_het' })], { at: f.ago(2 * 1440) });
  await f.worker();
  await f.sql("UPDATE product_moderation SET state='visible'"); await f.sql("UPDATE shops SET visibility='live'");
  const found = await searchCatalog(f.pool, f.scope, '', 10);
  assert.deepEqual(found.map(item => [item.priceMinor, item.snapshotFresh, item.retailerUrl, item.buyAtShop]), [[100001, true, undefined, undefined], [100002, true, undefined, undefined], [100003, true, undefined, undefined]]);

  const ownerKey = randomUUID();
  const send = async (type: string, more: object) => commerce.execute({ operationId: randomUUID(), ownerKey, type, ...more } as never) as Promise<Record<string, any>>;
  const items = found.slice(0, 2).map(item => ({ variantId: item.retailerVariantId, quantity: 1 }));
  const { cart, ...made } = await send('create_cart', { items, codes: ['SAVE10'] });
  assert.equal(made.status, 'succeeded', JSON.stringify(made));
  assert.equal(cart.total, 200003); assert.deepEqual(cart.promotions, []); assert.deepEqual(cart.vouchers, [{ code: 'SAVE10', status: 'rejected' }]);
  const bought = await send('create_checkout', { cartId: cart.id, expectedRevision: cart.revision });
  assert.equal(bought.checkout.total, 200003); assert.notEqual(bought.checkout.seller.id, 'smo-official');
  const refused = async (variantId: string) => (await send('create_cart', { ownerKey: randomUUID(), items: [{ variantId, quantity: 1 }] })).error;
  assert.equal(await refused(found[2]!.retailerVariantId), 'out_of_stock');
  assert.equal(await refused('V9@' + bought.checkout.seller.id), 'variant_not_found');
  await f.sql("UPDATE variants SET commercial_expires_at=now()-interval '1 second'");
  assert.equal(await refused(items[0]!.variantId), 'variant_unavailable', 'a price older than a week is not sold');
});
