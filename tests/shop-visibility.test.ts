import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import Fastify from 'fastify';
import {fileFixture} from './fixtures/catalog-file.ts';
import {AppError} from '../packages/contracts/errors.ts';
import {shopTermsVersion} from '../packages/contracts/shop-profile.ts';
import {getCatalogItem,listCatalogItems,searchCatalog} from '../apps/api/catalog.ts';
import {database} from '../apps/api/db.ts';
import {registerShopVisibility} from '../apps/api/shop-visibility.ts';
import {stepStates} from '../apps/retailer-portal/onboarding-view.ts';
import {readinessView} from '../apps/retailer-portal/readiness-view.ts';
import {assess} from '../packages/contracts/readiness.ts';

const text={shipping:'Giao 2 ngày',returns:'Đổi 7 ngày',contact:'',faq:[]};

test('shoppers find a registered shop only after it turns itself on, and other shops do not change',{timeout:240000},async t=>{
  const f=await fileFixture(t);
  const set=(state:string)=>f.sql('UPDATE shops SET visibility=$2 WHERE seller_id=$1',[f.seller,state]);
  await set('not_live');
  await f.accept([f.row(1),f.row(2),f.row(3),f.row(4)]);await f.worker();
  await f.sql("UPDATE product_moderation SET state='visible'");
  // An offer without any shop name, and one of a shop known only from the retailer's feed.
  await f.sql("UPDATE variants SET item=item-'seller' WHERE source_id=$1",['shop:'+f.seller+':V3']);
  await f.sql(`UPDATE variants SET item=jsonb_set(item,'{seller}','{"id":"street-style","name":"Street Style"}') WHERE source_id=$1`,['shop:'+f.seller+':V4']);
  const found=async()=>(await searchCatalog(f.pool,f.scope,'áo thun',50)).map(i=>i.seller?.id??'none').sort();
  const [own]=await f.sql("SELECT canonical_id AS id FROM variants WHERE source_id=$1",['shop:'+f.seller+':V1']);
  const listed=async()=>(await listCatalogItems(f.pool,f.scope)).some((i:any)=>i.seller?.id===f.seller);
  const opened=()=>getCatalogItem(f.pool,f.scope,own!.id).then(i=>!!i,()=>false);

  assert.deepEqual(await found(),['none','street-style']);
  assert.deepEqual([await listed(),await opened()],[false,false]);
  assert.equal((await f.call(f.owner,'agent-preview','POST',{query:'áo thun'})).items.length,4,'the shop still tries its own search');
  await set('live');
  assert.deepEqual(await found(),[f.seller,f.seller,'none','street-style']);
  assert.deepEqual([await listed(),await opened()],[true,true]);
  await set('paused');
  assert.deepEqual(await found(),['none','street-style']);
  // What the super admin decides still counts on its own.
  await set('live');
  await f.call(f.boss,'platform/sellers','PUT',{sellerId:f.seller,state:'suspended',reason:'check'});
  assert.deepEqual(await found(),['none','street-style']);
});

test('the API turns a shop on only when nothing is missing or unread, for the number that was confirmed',{timeout:240000},async t=>{
  const f=await fileFixture(t);
  let answer:()=>Promise<any>=async()=>({own:true,policies:text});
  const app=Fastify();
  app.setErrorHandler((error,_request,reply)=>reply.code(error instanceof AppError?error.status:400).send({error:error instanceof AppError?error.code:'invalid_input'}));
  registerShopVisibility(app,f.pool,f.scope,()=>({seller:f.seller,actor:'owner'}),{readSeller:()=>answer()} as never);
  t.after(()=>app.close());
  const change=async(payload:object)=>{const r=await app.inject({method:'POST',url:'/admin/shop-visibility',payload});return r.json().error??r.json().state};
  const on=(products:number)=>change({state:'live',products}),off=()=>change({state:'paused'});
  await f.sql("UPDATE shops SET visibility='not_live',terms_version=$2 WHERE seller_id=$1",[f.seller,shopTermsVersion]);

  assert.equal(await off(),'shop_not_live');
  assert.equal(await on(0),'shop_not_ready');
  await f.accept([f.row(1),f.row(2)]);await f.worker();
  assert.equal(await on(2),'shop_not_ready','products still wait for review');
  await f.sql("UPDATE product_moderation SET state='visible'");
  answer=async()=>{throw Error('offline')};
  assert.equal(await on(2),'shop_unchecked');
  answer=async()=>({own:false,policies:text});
  assert.equal(await on(2),'shop_not_ready','the platform text is not the shop\'s');
  answer=async()=>({own:true,policies:text});
  assert.equal(await on(1),'product_count_changed');
  assert.equal(await change({state:'live'}),'invalid_input');
  assert.equal((await searchCatalog(f.pool,f.scope,'áo thun',50)).length,0);
  assert.deepEqual([await on(2),await on(2)],['live','live']);
  assert.equal((await searchCatalog(f.pool,f.scope,'áo thun',50)).length,2);

  // A new problem does not take a running shop down, but stops the next start.
  await f.sql("UPDATE shops SET terms_version='2020-01-01' WHERE seller_id=$1",[f.seller]);
  assert.equal((await searchCatalog(f.pool,f.scope,'áo thun',50)).length,2);
  answer=async()=>{throw Error('offline')};
  assert.equal(await off(),'paused','pausing never waits for anything');
  answer=async()=>({own:true,policies:text});
  assert.equal(await on(2),'shop_not_ready');
  await f.sql('UPDATE shops SET terms_version=$2 WHERE seller_id=$1',[f.seller,shopTermsVersion]);
  assert.equal(await on(2),'live');
  assert.deepEqual((await f.sql("SELECT state FROM platform_events WHERE target=$1 AND state IN ('visible','hidden') ORDER BY changed_at",[f.seller])).map(r=>r.state),['visible','hidden','visible']);
});

test('the Portal names the number, asks first and pauses at once; only the shop itself may',{timeout:240000},async t=>{
  const f=await fileFixture(t),shop=f.portalFor(f.owner),boss=f.portalFor(f.boss);
  await f.call(f.boss,'shop-visibility','POST',{state:'paused'},403);
  await f.accept([f.row(1)]);await f.worker();
  assert((await shop.page('/readiness')).includes('chưa có sản phẩm nào được duyệt'));
  await f.sql("UPDATE product_moderation SET state='visible'");
  const page=await shop.page('/readiness');
  assert(page.includes('Đang hiển thị với AI')&&page.includes('name="state" value="paused"')&&page.includes('ShowMeOut đang tắt kênh này cho mọi shop: Claude / MCP.'));
  assert((await boss.page('/platform')).includes('<td>Đang hiển thị</td>'));
  assert.equal((await shop.send('shop-visibility',{state:'paused'},'wrong')).statusCode,403);
  assert.equal((await shop.send('shop-visibility',{state:'paused'})).headers.location,'/readiness#visibility');
  assert.equal((await searchCatalog(f.pool,f.scope,'áo thun',50)).length,0);
  assert((await boss.page('/platform')).includes('<td>Shop tạm dừng</td>'));
  assert((await boss.page('/platform/audit')).includes('Shop tự tạm dừng hiển thị với AI'));
  const refused=await shop.send('shop-visibility',{state:'live',products:'1',seen:'on'});
  assert.equal(refused.headers.location,'/readiness?visibility=shop_unchecked#visibility');
  assert((await shop.page('/readiness?visibility=shop_unchecked')).includes('Hãy thử lại sau ít phút'));
  assert((await shop.send('shop-visibility',{state:'live',products:'1'})).headers.location!=='/readiness#visibility','the confirmation is needed');

  // Where buyers finish an order: the shop says so itself, and names its website first.
  await f.sql('UPDATE shops SET website=NULL');
  assert((await shop.page('/readiness')).includes('Khách thêm sản phẩm của shop vào giỏ và đặt hàng qua ShowMeOut.'));
  assert.equal((await shop.send('shop-orders',{mode:'website',website:'http://shop.example'})).headers.location,'/readiness?orders=website_invalid#orders');
  assert((await shop.page('/readiness?orders=website_invalid')).includes('Nhập địa chỉ website công khai dùng HTTPS'));
  assert.equal((await shop.send('shop-orders',{mode:'website',website:'https://www.shop.example/ao'})).headers.location,'/readiness#orders');
  assert((await shop.page('/readiness')).includes('mở đúng trang sản phẩm trên shop.example.'));
  assert((await boss.page('/platform/audit')).includes('Shop chuyển khách sang web shop.example'));
  assert.equal((await shop.send('shop-orders',{mode:'website',website:'shop.example'},'wrong')).statusCode,403);
  assert.equal((await shop.send('shop-orders',{mode:'showmeout'})).headers.location,'/readiness#orders');
  assert.deepEqual(await f.sql('SELECT order_mode,website FROM shops'),[{order_mode:'showmeout',website:'shop.example'}]);

  const {readiness}=assess({approved:true,imported:true,policies:text,termsAccepted:true,website:'shop.example',
    offers:['P1','P2'].map(id=>({id,productId:id,title:'Áo thun '+id,imageUrl:'https://shop.example/1.jpg',url:'https://shop.example/p',priceMinor:1000,availability:'in_stock' as const,fresh:true,state:'visible' as const}))});
  const channels={claude:true,web_agent:true};
  const html=readinessView({readiness,visibility:{state:'not_live',changedAt:null,channels}},'');
  assert(html.includes('2 sản phẩm sẽ được AI tìm thấy')&&html.includes('name="products" value="2"')&&!html.includes('đang tắt kênh'));
  const closed=readinessView({readiness:{...readiness,blockers:['not_approved']},visibility:{state:'live',changedAt:null,channels}},'');
  assert(closed.includes('đang khóa shop')&&!closed.includes('Đang hiển thị với AI'));
  assert.equal(stepStates('approved',readiness,true).join(' '),'done done done done done done done');
  assert.equal(stepStates('approved',readiness,false).at(-1),'todo');
});

test('shops that were running when the switch arrived stay shown, others start hidden, and a replay changes nothing',{timeout:240000},async t=>{
  const f=await fileFixture(t),migration=await readFile(new URL('../migrations/022-shop-visibility.sql',import.meta.url),'utf8');
  const url=new URL(f.pg.adminUrl);url.pathname='/showmeout';
  const pool=database(url.href);f.closing.push(()=>pool.end());
  const admin=(sql:string)=>pool.query(sql);
  const register=async(name:string)=>f.call(await f.issueFor(name),'access/request','POST',{shopCode:name,shopName:name,contactName:'Owner',email:'o@example.com',phone:'0901234567',acceptTerms:true});
  await register('waiting-shop');
  const states=async()=>Object.fromEntries((await f.sql('SELECT seller_id,visibility FROM shops')).map(r=>[r.seller_id,r.visibility]));
  await admin('ALTER TABLE shops DROP COLUMN visibility,DROP COLUMN visibility_changed_at');
  await admin(migration);
  assert.deepEqual(await states(),{[f.seller]:'live','waiting-shop':'not_live'});
  await f.call(f.boss,'platform/shops','PUT',{sellerId:'waiting-shop',state:'active'});
  await admin(migration);
  assert.deepEqual(await states(),{[f.seller]:'live','waiting-shop':'not_live'});
  assert.equal((await admin("SELECT relforcerowsecurity AS forced FROM pg_class WHERE oid='shops'::regclass")).rows[0].forced,true);
});
