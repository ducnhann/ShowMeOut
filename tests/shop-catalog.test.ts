import test from 'node:test';
import assert from 'node:assert/strict';
import { portalFixture } from './fixtures/retailer-portal.ts';
import { englishMapping } from './fixtures/retailer-adapter.ts';
import { searchCatalog } from '../apps/api/catalog.ts';
import { scoped } from '../apps/api/db.ts';

test('a shop imports its own catalog: only its offers change, they carry its name, and shoppers see them only after review', { timeout: 240000 }, async () => {
  const f = await portalFixture('https://operator.example', undefined, { operatorSubjects: ['operator'], superAdminSubjects: ['boss'],
    shopSources: { 'shop-a': { origin: 'fixture', token: 'fixture' } } });
  try {
    const tokens = { staff: f.token, boss: await f.issueFor('boss'), a: await f.issueFor('owner-a'), b: await f.issueFor('owner-b') };
    const api = async (token: string, route: string, method = 'GET', body?: unknown) => {
      const response = await fetch(new URL(route, f.apiOrigin), { method, headers: { authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: response.status, body: await response.json() as any };
    };
    for (const [token, code] of [[tokens.a, 'shop-a'], [tokens.b, 'shop-b']] as const) {
      assert.equal((await api(token, '/admin/access/request', 'POST', { shopCode: code, shopName: 'Shop ' + code.slice(-1).toUpperCase(), contactName: 'Owner',
        email: code + '@shop.example', phone: '0901 234 567', acceptTerms: true })).status, 200);
      assert.equal((await api(tokens.boss, '/admin/platform/shops', 'PUT', { sellerId: code, state: 'active' })).status, 200);
    }
    const offers = () => scoped(f.pool, f.scope, async db => (await db.query(`SELECT source_id,item->>'productId' AS product,item->'seller'->>'id' AS seller FROM variants
      WHERE tombstone_revision IS NULL ORDER BY source_id`)).rows as { source_id: string; product: string; seller: string | null }[]);
    const importAs = async (token: string) => {
      const mapping = await api(token, '/admin/mappings', 'POST', englishMapping);
      assert.equal(mapping.status, 200, JSON.stringify(mapping.body));
      assert.equal((await api(token, '/admin/imports', 'POST', { mappingId: mapping.body.id })).status, 200);
      await f.worker();
      return mapping.body.id as string;
    };

    // The retailer's own staff import the shared feed.
    await importAs(tokens.staff);
    const shared = await offers();
    assert(shared.length > 0 && shared.every(row => !row.source_id.startsWith('shop:')));

    // Shop A reads and imports its own source; shop B has none configured and cannot use A's mapping.
    assert.equal((await api(tokens.a, '/admin/source')).body.state, 'connected');
    assert.equal((await api(tokens.b, '/admin/source')).body.state, 'not_configured');
    const mappingA = await importAs(tokens.a);
    assert.equal((await api(tokens.b, '/admin/imports', 'POST', { mappingId: mappingA })).body.error, 'mapping_not_found');
    assert.deepEqual((await api(tokens.b, '/admin/mappings')).body.mappings, []);
    assert.equal((await api(tokens.b, '/admin/mappings/' + mappingA)).status, 404);
    const jobA = (await api(tokens.a, '/admin/imports')).body.jobs[0].id as string;
    assert.equal((await api(tokens.b, '/admin/imports/' + jobA)).status, 404); assert.equal((await api(tokens.a, '/admin/imports/' + jobA)).status, 200);
    const afterA = await offers();
    const ofA = afterA.filter(row => row.source_id.startsWith('shop:shop-a:'));
    assert.equal(ofA.length, shared.length, 'shop A has its own copy of every offer');
    assert(ofA.every(row => row.seller === 'shop-a' && row.product.endsWith('@shop-a')), 'every offer is named for shop A, whatever the feed says');
    assert.deepEqual(afterA.filter(row => !row.source_id.startsWith('shop:')), shared, 'shop A did not touch the shared feed');
    // Each sees its own imports only.
    assert.equal((await api(tokens.a, '/admin/imports')).body.imports.length, 1);
    assert.equal((await api(tokens.staff, '/admin/imports')).body.imports.length, 1);

    // Waiting for review: not in search until the super admin approves.
    const states = await scoped(f.pool, f.scope, async db => (await db.query("SELECT DISTINCT state FROM product_moderation WHERE product_id LIKE '%@shop-a'")).rows.map(row => row.state));
    assert.deepEqual(states, ['pending_review']);
    const sellersIn = async () => (await searchCatalog(f.pool, f.scope, 'shirt', 50)).map((item: any) => item.seller?.id ?? null);
    assert(!(await sellersIn()).includes('shop-a'));
    const productA = ofA.find(row => row.product.startsWith('p1'))!.product;
    assert.equal((await api(tokens.boss, '/admin/platform/products', 'PUT', { productId: productA, state: 'visible', reason: 'Reviewed' })).status, 200);
    assert(!(await sellersIn()).includes('shop-a'), 'reviewed, but the shop has not turned itself on');
    await scoped(f.pool, f.scope, db => db.query("UPDATE shops SET visibility='live' WHERE seller_id='shop-a'"));
    assert((await sellersIn()).includes('shop-a'));

    // Another shared import leaves shop A alone, and a second shop A import leaves the shared feed alone.
    await importAs(tokens.staff);
    assert.deepEqual((await offers()).filter(row => row.source_id.startsWith('shop:shop-a:')), ofA);
    await importAs(tokens.a);
    assert.deepEqual((await offers()).filter(row => !row.source_id.startsWith('shop:')), shared);
  } finally { await f.close(); }
});

test('Catalog moderation lists a shop product waiting for review with Approve and Reject', async () => {
  const { moderationView } = await import('../apps/retailer-portal/platform-view.ts');
  const html = moderationView({ query: { state: 'pending_review' }, products: { truncated: false, products: [{ productId: 'p1@shop-a', title: 'Cargo pants', category: 'bottoms',
    sourceCategory: null, sellers: ['Shop A'], offers: 2, state: 'pending_review', reason: 'New product from Shop A: waiting for review', changedAt: '2026-11-22T00:00:00.000Z' }] } }, '<input type="hidden" name="csrf" value="x">');
  assert.match(html, /Waiting for review/); assert.match(html, /<option value="pending_review" selected>/);
  assert.match(html, /value="visible" class="primary">Approve<\/button><button name="state" value="removed" class="danger">Reject/);
});
