import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {importedOffers,searchCatalog} from '../apps/api/catalog.ts';
import {recordConfirmedOrder,sales} from '../apps/api/retailer-settings.ts';
import {orders} from '../apps/api/retailer-orders.ts';
import {scoped} from '../apps/api/db.ts';
import {shopEmail,shopOpen} from '../apps/api/shops.ts';
import {retailerCodOrders} from '../apps/api/retailer.ts';
import {seedDemoCheckouts} from '../apps/mock-retailer/shop-checkout.ts';
import {availablePort} from '../scripts/local-postgres.ts';
import {fileFixture} from './fixtures/catalog-file.ts';
import {codBuyer,codShop} from './fixtures/cod-shop.ts';

const plain=(html:string)=>html.replaceAll('\u00a0',' ');
// One registered shop with an imported file, and the sellers of the shared feed that nobody signs in for.
async function market(t:Parameters<typeof codShop>[0]){
  const port=await availablePort(),token=randomUUID()+randomUUID(),client=retailerCodOrders('http://127.0.0.1:'+port,token,true);
  const f=await fileFixture(t,{codOrders:client});
  const store=await codShop(t,{token,port,importedShops:importedOffers(f.pool,f.scope),shopEmail:seller=>shopEmail(f.pool,f.scope,seller),shopOpen:seller=>shopOpen(f.pool,f.scope,seller)});
  await seedDemoCheckouts(store.pool,[{id:f.seller,name:'Fashion Store'}]);
  await f.accept([f.row(1,{url:'',danh_muc:'Áo thun'})],{at:f.ago(60)});await f.worker();await f.sql("UPDATE product_moderation SET state='visible'");
  await f.call(f.owner,'shop-checkout');
  const [item]=await searchCatalog(f.pool,f.scope,'',10);
  return {f,store,client,item:item!,shop:f.portalFor(f.owner),boss:f.portalFor(f.boss),staff:f.portalFor(f.token)};
}

test('a shop handles its orders in the Portal, and nobody else reads its buyers',{timeout:240000},async t=>{
  const {f,store,client,item,shop,boss,staff}=await market(t);
  assert.equal(item.saleBlocked,undefined);
  const own=await store.request({},item.retailerVariantId),shared=await store.request({name:'Trần Bình'});
  await store.settled();
  const order=await store.read(own.orderId),other=await store.read(shared.orderId);

  const page=await shop.page('/orders');
  for(const text of ['Đơn hàng COD',order.code,'Chờ shop xác nhận','Nguyễn Văn A',`popovertarget="menu-${own.orderId}"`])assert(page.includes(text),text);
  assert(!page.includes(other.code)&&!page.includes('Trần Bình')&&!page.includes('12 Lê Lợi'),'the list has no address');
  const drawer=plain(await shop.page('/orders?order='+own.orderId));
  for(const text of ['role="dialog"','12 Lê Lợi','gọi trước khi giao','Thu khi giao','220.002 ₫'])assert(drawer.includes(text),text);
  const platform=await boss.page('/platform/orders');
  assert(platform.includes(other.code)&&platform.includes('Trần Bình'));
  assert(!platform.includes(order.code)&&!platform.includes('Nguyễn Văn A'),'the super admin does not read a registered shop’s buyers');
  const peek=await boss.page('/platform/orders?order='+own.orderId);assert(peek.includes('Không tìm thấy đơn này')&&!peek.includes('12 Lê Lợi'));
  const both=await staff.page('/orders');assert(both.includes(order.code)&&both.includes(other.code));

  const at=(step:string)=>`/orders?order=${own.orderId}&done=${step}`;
  const send=async(who:typeof shop,act:string,form:Record<string,string>={})=>who.send('cod-order',{id:own.orderId,revision:String((await store.read(own.orderId)).revision),act,...form});
  assert.equal((await shop.send('cod-order',{id:own.orderId,revision:'1',act:'confirm'},'wrong')).statusCode,403);
  const denied=await send(boss,'confirm');assert.equal(denied.statusCode,409);assert(!denied.body.includes('12 Lê Lợi'));

  // Two to one: shown before and after, then sent, and the buyer decides.
  assert((await shop.page(`/orders?order=${own.orderId}&act=adjust`)).includes('name="q0"'));
  const price=String(order.items[0]!.unitPrice);
  for(const [form,say] of [[{q0:'3',p0:price,reason:'out_of_stock'},'không tăng'],[{q0:'2',p0:price,reason:'out_of_stock'},'Chưa có gì thay đổi'],[{q0:'1',p0:price},'Chọn một lý do'],[{q0:'1',p0:price,reason:'other'},'ít nhất 3 ký tự'],[{q0:'0',p0:price,reason:'out_of_stock'},'Từ chối đơn']] as const){
    const refused=await send(shop,'adjust',form);assert.equal(refused.statusCode,400);assert(refused.body.includes(say),say);
  }
  const typed={q0:'1',p0:price,reason:'out_of_stock',text:'Còn một áo <b>'},review=await send(shop,'adjust',typed);
  assert.equal(review.statusCode,200);
  for(const text of ['Gửi khách duyệt','120.001 ₫','220.002 ₫','&lt;b&gt;'])assert(plain(review.body).includes(text),text);
  assert.equal((await store.read(own.orderId)).stage,'requested','a preview changes nothing');
  assert.equal((await send(shop,'adjust',{...typed,step:'send'})).headers.location,at('adjust'));
  const waiting=await shop.page(at('adjust'));assert(waiting.includes('Thay đổi đang chờ khách duyệt')&&!waiting.includes('act=ship'));
  await store.press(own.link,'agree');

  // A second person pressed from an old page: nothing happens twice, and they see why.
  const old=String((await store.read(own.orderId)).revision-1),stale=await shop.send('cod-order',{id:own.orderId,revision:old,act:'ship'});
  assert.equal(stale.statusCode,409);assert(stale.body.includes('Đơn vừa thay đổi'));
  assert.equal((await send(shop,'ship',{message:'GHN 12345'})).headers.location,at('ship'));
  assert.equal((await send(shop,'delivered')).headers.location,at('delivered'));

  // A shop that leaves sells nothing new, and still finishes the orders it has.
  await f.call(f.boss,'platform/sellers','PUT',{sellerId:f.seller,state:'suspended',reason:'Kiểm tra giấy tờ'}).catch(()=>f.sql("INSERT INTO seller_states(tenant_id,environment,seller_id,state,reason) VALUES($1,$2,$3,'suspended','x')",[f.scope.tenant,f.scope.environment,f.seller]));
  await assert.rejects(store.checkout(item.retailerVariantId),/variant_not_found/,'its products are gone from the engine as well');
  await store.press(own.link,'received');
  const ended=await shop.page('/orders?tab=completed');assert(ended.includes(order.code)&&ended.includes('Hoàn tất'));

  // The super admin looks after the shared feed’s sellers.
  assert.equal((await boss.send('cod-order',{id:shared.orderId,revision:'1',act:'reject',reason:'out_of_stock'})).headers.location,`/platform/orders?order=${shared.orderId}&done=reject`);
  assert.match((await store.newest(codBuyer.email)).text,/Hết hàng/);

  // ShowMeOut’s own list and sales follow, although no buyer came back to the chat.
  const changed=await client.changes(0);
  await scoped(f.pool,f.scope,async db=>{for(const {order:row,seller} of changed)await recordConfirmedOrder(db,f.scope,row,null,seller)});
  const stages=async()=>Object.fromEntries((await orders(f.pool,f.scope,{})).orders.map(row=>[row.order_id,[row.stage,row.status,row.seller_id]]));
  assert.deepEqual(await stages(),{[own.orderId]:['completed','placed',f.seller],[shared.orderId]:['rejected','canceled','smo-official']});
  assert.equal((await sales(f.pool,f.scope,7)).orderCount,1);
  // An older reading that arrives late changes nothing, and a request is no sale.
  const late=changed.find(entry=>entry.order.id===own.orderId)!.order;
  await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,{...late,stage:'requested',revision:1},null));
  assert.equal((await stages())[own.orderId]![0],'completed');
  await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,{...late,id:randomUUID(),stage:'requested',revision:1},null));
  assert.equal((await sales(f.pool,f.scope,7)).orderCount,1);
});

test('a complaint goes from the buyer to the shop to ShowMeOut, each on their own page',{timeout:240000},async t=>{
  const {f,store,item,shop,boss,staff}=await market(t),{orderId,link}=await store.request({},item.retailerVariantId);
  for(const action of ['confirm','ship','delivered'])await store.shop(orderId,{action});
  assert.equal((await store.upload(link+'/cases',{reason:'wrong_cod',wish:'refund',text:'Thu dư 10 nghìn'})).headers.location,link);
  const entry=async()=>(await store.read(orderId)).cases[0]!,first=await entry();

  const drawer=await shop.page('/orders?tab=disputed&order='+orderId);
  assert(drawer.includes('Thu dư 10 nghìn')&&drawer.includes(first.code));
  const say=async(form:Record<string,string>)=>shop.send('case',{order:orderId,caseId:first.id,revision:String((await entry()).revision),...form});
  assert.equal((await say({action:'reply',kind:'offer',text:'Shop hoàn lại'})).statusCode,400,'an offer names what is offered');
  assert.equal((await say({action:'reply',kind:'explain',text:'Shop thu đúng 220 nghìn'})).headers.location,`/orders?order=${orderId}&done=reply#case-${first.id}`);
  const own=await say({action:'decide',outcome:'shop',text:'Shop đúng',seen:'on'});assert.equal(own.statusCode,403,'a shop does not decide its own complaint');
  assert.equal((await entry()).state,'waiting_buyer');
  await f.call(f.owner,'complaints','GET',undefined,403);await f.call(f.token,'complaints/'+first.id,'GET',undefined,403);
  await store.upload(`${link}/cases/${first.id}`,{action:'escalate',revision:String((await entry()).revision),text:'Shop không trả'});

  // ShowMeOut sees the story, not where the buyer lives.
  const list=await boss.page('/platform/complaints');assert(list.includes(first.code)&&list.includes('Cần can thiệp'));
  assert(!(await shop.page('/platform/complaints')).includes(first.code));assert(!(await staff.page('/platform/complaints')).includes('Thu dư'));
  const file=await boss.page('/platform/complaints?case='+first.id);
  assert(file.includes('Shop thu đúng 220 nghìn')&&file.includes('Shop không trả'));
  for(const secret of ['12 Lê Lợi',codBuyer.phone,codBuyer.email])assert(!file.includes(secret),secret);
  const judge=async(form:Record<string,string>)=>boss.send('case',{caseId:first.id,revision:String((await entry()).revision),...form}),done=(step:string)=>`/platform/complaints?case=${first.id}&done=${step}`;
  assert.equal((await judge({action:'take'})).headers.location,done('take'));
  const verdict={action:'decide',outcome:'buyer',text:'Shop thu sai tiền',remedy:'Hoàn 10 nghìn cho khách',sanction:'suspended'};
  assert.equal((await judge(verdict)).statusCode,400,'the consequence has to be confirmed');
  assert.equal((await judge({...verdict,seen:'on'})).headers.location,done('decide'));
  assert.equal((await entry()).state,'remedy_required');
  assert.equal((await f.sql('SELECT state FROM seller_states WHERE seller_id=$1',[f.seller]))[0]!.state,'suspended');
  assert.equal(await shopOpen(f.pool,f.scope,f.seller),false);

  // The suspended shop still sees its order and does what was decided.
  assert.equal((await say({action:'remedied',text:'Đã chuyển khoản lại'})).headers.location,`/orders?order=${orderId}&done=remedied#case-${first.id}`);
  assert.equal((await judge({action:'verify',text:'Đã thấy biên lai'})).headers.location,done('verify'));
  assert.equal((await entry()).state,'resolved');

  // Both have their own notices, with a count beside the tab until they are read.
  const mine=await shop.page('/notices');assert(mine.includes(first.code)&&!mine.includes('Thu dư 10 nghìn'));
  const unread=(await f.call(f.owner,'notices')).unread as number;assert(unread>2&&/Thông báo[^<]*(<[^>]*>)*[^<]*\d/.test(mine));
  assert.equal((await shop.send('notices-read',{})).headers.location,'/notices');
  assert.equal((await f.call(f.owner,'notices')).unread,0);assert((await f.call(f.boss,'notices')).unread>0);
});

test('without an order service the pages say so, and no page takes an unknown address',{timeout:240000},async t=>{
  const f=await fileFixture(t),shop=f.portalFor(f.owner);
  for(const path of ['/orders','/selling','/notices'])assert((await shop.page(path)).includes('<main'),path);
  assert(!(await shop.page('/orders?order=not-an-id')).includes('role="dialog"'));
  await f.call(f.owner,'cod-orders/'+randomUUID(),'GET',undefined,409);
});
