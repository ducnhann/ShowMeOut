import { approveFixtureMapping as approveMapping } from './fixtures/channels.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {portalFixture} from './fixtures/retailer-portal.ts';
import {loadSecretsKey} from '../apps/api/source-secrets.ts';
import {scoped} from '../apps/api/db.ts';
import {retailerItems} from '../packages/contracts/retailer-fixture.ts';
import { randomBytes,randomUUID } from 'node:crypto';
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

test('only platform admins manage draft sources and verify without activation or credential disclosure',async t=>{
  const token=randomUUID(),logs:unknown[]=[],calls:string[]=[];
  const f=await portalFixture('https://operator.example',undefined,{superAdminSubjects:['boss'],
    sourceKeys:loadSecretsKey({SOURCE_SECRETS_KEY:randomBytes(32).toString('base64')}),requestLog:x=>logs.push(x),
    sourceRead:async(url,auth,local)=>{
      assert.equal(auth,token);assert.equal(local,false);
      calls.push(url.pathname+url.search);
      const last=url.searchParams.has('cursor');
      return {snapshot_id:'test',revision:100,total:22,complete:last,next_cursor:last?null:'part2',
        items:last?Array.from({length:21},(_,i)=>({ma_bien_the:'bad'+i,ten:'invalid'})):[retailerItems[0]]};
    }});
  t.after(f.close);
  const boss=await f.issueFor('boss'),owner=await f.issueFor('owner');
  const call=async(auth:string,path:string,method='GET',body?:unknown)=>{
    const res=await fetch(new URL('/admin/'+path,f.apiOrigin),{method,headers:{authorization:'Bearer '+auth,...(body?{'content-type':'application/json'}:{})},body:JSON.stringify(body)});
    const raw=await res.text();assert(!raw.includes(token));return {status:res.status,data:JSON.parse(raw)};
  };
  const route='platform/shops/store/catalog-source';
  assert.equal((await call(owner,'access/request','POST',{shopCode:'store',shopName:'My Shop',contactName:'Owner',email:'owner@example.com',phone:'0901234567',acceptTerms:true})).status,200);
  assert.equal((await call(boss,'platform/shops','PUT',{sellerId:'store',state:'active'})).status,200);
  const input={kind:'retailer_rest',config:{origin:'https://fixture.example'},secret:{token}};
  for(const auth of [owner,f.token])for(const [suffix,method] of [['','GET'],['','PUT'],['/test','POST'],['/verify','POST']] as const)
    assert.equal((await call(auth,route+suffix,method)).status,403);
  assert.equal((await call(boss,route,'PUT',{...input,authoritative:true})).status,400);
  const legacy=await scoped(f.pool,f.scope,async db=>{
    const row=await db.query("INSERT INTO catalog_sources(tenant_id,environment,seller_id,kind,created_by) SELECT *,'store','retailer_rest','migration-017' FROM tenants RETURNING id");
    await db.query("INSERT INTO mappings(tenant_id,environment,definition,approved_by,seller_id,source_id) SELECT *,$1,'owner','store',$2 FROM tenants",[defaultMapping,row.rows[0].id]);
    return row.rows[0].id;
  });
  const saved=await call(boss,route,'PUT',input);
  assert.notEqual(saved.data.id,legacy);
  assert.equal((await call(boss,route+'?sourceId='+legacy)).data.hasSecret,false);
  assert.equal(saved.data.state,'draft');assert.equal(saved.data.authoritative,false);
  assert.equal((await call(boss,route)).data.hasSecret,true);
  assert.equal((await call(boss,route+'/test','POST')).data.total,22);assert.equal(calls.length,1);
  const check=(await call(boss,route+'/verify','POST')).data;
  assert.equal(calls.length,3);assert.equal(check.valid,1);assert.equal(check.invalid,21);assert.equal(check.errors.length,20);
  assert.deepEqual([check.matched,check.only_in_current,check.only_in_new],[0,0,22]);
  const audit=(await auditLog(f.pool,f.scope)).events.filter(event=>event.kind==='source');
  assert.equal(audit.length,3);
  const catalog=await scoped(f.pool,f.scope,db=>db.query("SELECT FROM variants WHERE starts_with(source_id,'shop:store:')"));
  assert.equal(catalog.rowCount,0);assert(!JSON.stringify([audit,logs]).includes(token));
});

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
    const items=marketplaceRetailerItems();
    for(let i=0;i<201;i++){
      const id='paging-'+String(i).padStart(3,'0');
      items.push({...items[0]!,ma_san_pham:id,ma_bien_the:id,ten:id,ten_san_pham:id,url:'https://retailer.example/products/'+id});
    }
    await seedRetailer(retailerDb,items,3);
    const origin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    await enqueueImport(pool, scope, await approveMapping(pool, scope, defaultMapping, 'platform-test')); await runImportJob(pool, scope, origin, token, true);

    const filter={q:'paging-',state:'visible'};
    const first=await platformProducts(pool,scope,filter);
    assert(first.truncated);
    assert.equal(first.products.length,200);
    const next=await platformProducts(pool,scope,{...filter,after:first.products.at(-1)!.productId});
    assert.deepEqual(next.products.map(p=>p.productId),['paging-200']);
    assert(!next.truncated);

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

test('signed out, the portal shows no tab and no workspace, only the public page with the ways in', () => {
  const html = portalPage('/signed-out', undefined, {}, { state: 'unavailable', fields: [] });
  assert.match(html, /<h1>Khách hỏi AI\.<br>Sản phẩm của shop bạn xuất hiện\.<\/h1>/); assert.match(html, /href="\/login">Đăng nhập<\/a>/);
  assert.match(html, /<a class="button" href="\/login\?next=%2Faccess%23register">Đăng ký bán hàng<\/a>/); assert.doesNotMatch(html, /<script|<img src=\"(?!\/assets\/landing\/)|https?:\/\//);
  assert.doesNotMatch(html, /<nav/); assert.doesNotMatch(html, /href="\/(catalog|orders|checkout|channels|policies|access|platform)/);
});

test('retailer operators and the super admin see different tabs', () => {
  const page = (role: 'operator' | 'super_admin', route: string) => portalPage(route, undefined, {}, { state: 'connected', fields: [] }, undefined, [], undefined, undefined,
    undefined, undefined, undefined, undefined, undefined, undefined, undefined, { role });
  const retailer = page('operator', '/orders');
  for (const tab of ['/catalog', '/imports', '/checkout', '/channels', '/policies']) assert(retailer.includes(`href="${tab}"`), tab);
  for (const tab of ['/platform', '/platform/catalog', '/platform/audit']) assert(!retailer.includes(`href="${tab}"`), tab);
  const admin = page('super_admin', '/platform');
  for (const tab of ['/platform', '/platform/catalog', '/platform/health', '/platform/audit', '/access']) assert(admin.includes(`href="${tab}"`), tab);
  assert(!admin.includes('/platform/orders'), 'the super admin handles no order');
  for (const tab of ['/catalog', '/imports', '/checkout', '/channels', '/policies']) assert(!admin.includes(`href="${tab}"`), tab);
  assert.match(admin, /QUẢN TRỊ HỆ THỐNG/); assert.match(admin, /Nhà bán hàng không tải được/);
});
