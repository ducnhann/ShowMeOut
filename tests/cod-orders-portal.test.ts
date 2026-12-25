import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {importedOffers,searchCatalog} from '../apps/api/catalog.ts';
import {recordConfirmedOrder,sales} from '../apps/api/retailer-settings.ts';
import {orders} from '../apps/api/retailer-orders.ts';
import {scoped} from '../apps/api/db.ts';
import {shopEmail} from '../apps/api/shops.ts';
import {retailerCodOrders} from '../apps/api/retailer.ts';
import {availablePort} from '../scripts/local-postgres.ts';
import {fileFixture} from './fixtures/catalog-file.ts';
import {codBuyer,codShop} from './fixtures/cod-shop.ts';

test('a shop handles its orders in the Portal, and nobody else reads its buyers',{timeout:240000},async t=>{
  const port=await availablePort(),token=randomUUID()+randomUUID();
  const f=await fileFixture(t,{codOrders:retailerCodOrders('http://127.0.0.1:'+port,token,true)});
  const store=await codShop(t,{token,port,importedShops:importedOffers(f.pool,f.scope),shopEmail:seller=>shopEmail(f.pool,f.scope,seller)});
  await f.accept([f.row(1,{url:'',danh_muc:'Áo thun'})],{at:f.ago(60)});await f.worker();await f.sql("UPDATE product_moderation SET state='visible'");
  const [item]=await searchCatalog(f.pool,f.scope,'',10);
  // One order at the registered shop, one at a seller of the shared feed that nobody signs in for.
  const own=await store.request({},item!.retailerVariantId),shared=await store.request({name:'Trần Bình'});
  await store.settled();
  assert.equal(store.inbox('owner@example.com').length,1,'the shop hears about it at the address it registered');

  const shop=f.portalFor(f.owner),boss=f.portalFor(f.boss),staff=f.portalFor(f.token);
  const order=await store.read(own.orderId),other=await store.read(shared.orderId);
  const page=await shop.page('/orders');
  for(const text of ['Đơn cần xử lý',order.code,'Chờ shop xác nhận','Nguyễn Văn A','12 Lê Lợi','gọi trước khi giao','Nhận đơn và gửi giá cuối'])assert(page.includes(text),text);
  assert(!page.includes(other.code)&&!page.includes('Trần Bình'));
  const platform=await boss.page('/platform/orders');
  assert(platform.includes(other.code)&&platform.includes('Trần Bình'));
  assert(!platform.includes(order.code)&&!platform.includes('Nguyễn Văn A'),'the super admin does not read a registered shop’s buyers');
  const both=await staff.page('/orders');assert(both.includes(order.code)&&both.includes(other.code));

  const send=(who:typeof shop,step:string,form:Record<string,string>)=>who.send('cod-'+step,{id:own.orderId,revision:'1',...form});
  assert.equal((await send(boss,'accept',{shippingFee:'25000',message:''})).headers.location,'/platform/orders?cod_error=order_not_found#cod-orders');
  for(const shippingFee of ['','-1','1.5','abc','99999999'])assert.equal((await send(shop,'accept',{shippingFee,message:''})).headers.location,'/orders?cod_error=invalid_input#cod-orders',shippingFee);
  assert.equal((await send(shop,'accept',{shippingFee:'25000',message:'Giao trong 2 ngày'})).headers.location,'/orders?cod_done=accept#cod-orders');
  assert.equal((await send(shop,'accept',{shippingFee:'99000',message:''})).headers.location,'/orders?cod_error=order_changed#cod-orders','a second press does not change the price');
  const waiting=await shop.page('/orders?cod_done=accept');
  assert(waiting.includes('Đã gửi giá cuối cho khách')&&waiting.includes('Chờ khách đồng ý')&&/Thu khi giao: 225\.002/.test(waiting));
  assert(!waiting.includes('action="/actions/cod-ship"'),'nothing can be marked as sent before the buyer agrees');
  await store.press(own.link,'agree');
  assert((await shop.page('/orders')).includes('action="/actions/cod-ship"'));
  assert.equal((await send(shop,'ship',{revision:'3',message:'GHN 12345'})).headers.location,'/orders?cod_done=ship#cod-orders');
  await store.post(own.link+'/complain',{message:'Chưa thấy hàng tới'});
  const [complaint]=(await store.read(own.orderId)).complaints;
  assert((await shop.page('/orders')).includes('Chưa thấy hàng tới'));
  assert.equal((await shop.send('cod-reply',{id:own.orderId,complaintId:complaint!.id,reply:'Shop đang kiểm tra'})).headers.location,'/orders?cod_done=reply#cod-orders');
  assert((await shop.page('/orders')).includes('Shop đã trả lời'));
  await store.press(own.link,'received');
  assert(!(await shop.page('/orders')).includes(`id="order-${own.orderId}"`));
  const ended=await shop.page('/orders?cod=ended');assert(ended.includes(`id="order-${own.orderId}"`)&&ended.includes('Hoàn tất'));

  // The super admin looks after the shared feed’s sellers.
  assert.equal((await boss.send('cod-reject',{id:shared.orderId,revision:'1',reason:'Hết hàng'})).headers.location,'/platform/orders?cod_done=reject#cod-orders');
  assert.match((await store.newest(codBuyer.email)).text,/Hết hàng/);

  // ShowMeOut’s own list and sales follow, although no buyer came back to the chat.
  let list=(await orders(f.pool,f.scope,{})).orders;
  for(let i=0;i<50&&list.length<2;i++){await new Promise(done=>setTimeout(done,50));list=(await orders(f.pool,f.scope,{})).orders}
  await boss.send('cod-reject',{id:shared.orderId,revision:'2',reason:'Hết hàng'});
  const stages=async()=>Object.fromEntries((await orders(f.pool,f.scope,{})).orders.map(row=>[row.order_id,[row.stage,row.status,row.seller_id]]));
  assert.deepEqual((await stages())[shared.orderId]?.slice(1),['canceled','smo-official']);
  const sync=retailerCodOrders('http://127.0.0.1:'+port,token,true),changed=await sync.changes(0);
  await scoped(f.pool,f.scope,async db=>{for(const {order:row,seller} of changed)await recordConfirmedOrder(db,f.scope,row,null,seller)});
  assert.deepEqual(await stages(),{[own.orderId]:['received','placed',f.seller],[shared.orderId]:['rejected','canceled','smo-official']});
  assert.equal((await sales(f.pool,f.scope,7)).orderCount,1);
  // An older reading that arrives late changes nothing, and a request is no sale.
  const late=changed.find(entry=>entry.order.id===own.orderId)!.order;
  await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,{...late,stage:'requested',revision:1},null));
  assert.equal((await stages())[own.orderId]![0],'received');
  await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,{...late,id:randomUUID(),stage:'requested',revision:1},null));
  assert.equal((await sales(f.pool,f.scope,7)).orderCount,1);
});
