import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {codBuyer,codShop,linkIn} from './fixtures/cod-shop.ts';
import {demoSettings} from '../apps/mock-retailer/shop-checkout.ts';

type Shop=Awaited<ReturnType<typeof codShop>>;
const plain=(html:string)=>html.replaceAll('\u00a0',' '),vnd=(amount:number)=>amount.toLocaleString('vi-VN')+' ₫';
const back=(f:Shop,id:string,columns:string[],span:string)=>f.pool.query(`UPDATE cod_orders SET ${columns.map(column=>`${column}=${column}-interval '${span}'`).join()} WHERE order_id=$1`,[id]);
const shopInbox='smo-official@shops.example';

test('an order from the shop’s answer to the buyer’s receipt, with its history and its report',{timeout:120000},async t=>{
  const f=await codShop(t),{orderId,link,checkout}=await f.request();
  const first=await f.read(orderId);assert.equal(first.stage,'requested');
  assert.match(f.inbox(shopInbox)[0]!.subject,/Đơn mới SM[A-Z2-9]{6}/);assert.match(f.inbox(shopInbox)[0]!.text,new RegExp('https://portal\\.example/orders\\?order='+orderId));
  assert.doesNotMatch(f.inbox(shopInbox)[0]!.text,/orders\/link/,'the shop never gets the buyer’s link');
  assert.equal((await f.pool.query('SELECT 1 FROM cod_order_links WHERE token_hash LIKE $1',['%'+link.split('/').at(-1)+'%'])).rowCount,0,'only the hash is stored');
  assert.match((await f.get(link)).body,/Hủy đơn/);
  assert.equal((await f.shop(orderId,{action:'ship'})).status,409,'nothing is sent before it is confirmed');
  assert.equal((await f.shop(orderId,{action:'confirm',message:'Giao trong 2 ngày'})).body.stage,'preparing');
  assert.match((await f.newest(codBuyer.email)).text,/Giao trong 2 ngày/);
  assert.equal((await f.shop(orderId,{action:'ship',message:'Mã vận đơn GH123'})).body.stage,'shipped');
  assert.match((await f.newest(codBuyer.email)).text,/GH123/);assert.doesNotMatch((await f.get(link)).body,/\/cancel"/,'a sent parcel cannot be canceled');
  assert.equal((await f.shop(orderId,{action:'cancel',reason:{code:'out_of_stock'}})).status,409);
  assert.equal((await f.shop(orderId,{action:'fail',reason:{code:'buyer_absent'}})).body.stage,'delivery_failed');
  assert.match((await f.get(link)).body,/Không có người nhận/);
  await f.shop(orderId,{action:'ship'});assert.equal((await f.shop(orderId,{action:'delivered'})).body.stage,'delivered');
  const page=(await f.get(link)).body;assert.match(page,/Đã nhận hàng/);
  assert.equal((await f.press(link,'received')).headers.location,link);
  const done=await f.read(orderId);assert.equal(done.stage,'completed');assert.equal(done.endedBy,'buyer');
  assert.deepEqual(done.events.map(entry=>entry.kind),['placed','confirmed','shipped','failed','shipped','delivered','completed']);
  assert.equal((await f.pool.query("SELECT count(*)::int AS n FROM cod_events WHERE actor='shop' AND actor_hash IS NULL")).rows[0].n,0,'each step names who took it');
  const {changes}=(await f.api('/commerce/cod-orders/changes?after=0')).body;
  assert.deepEqual(changes.map((entry:any)=>[entry.order.id,entry.order.stage,entry.order.total]),[[orderId,'completed',checkout.total]]);
  assert.doesNotMatch(JSON.stringify(changes),/Nguyễn|0901234567|Lê Lợi|buyer@/,'reports get no personal data');

  // Canceling keeps its reason, and "other" has to say something.
  const again=await f.request();
  assert.equal((await f.press(again.link,'cancel',{reason:'other'})).headers.location,again.link+'?notice=reason');
  assert.equal((await f.press(again.link,'cancel',{reason:'found_cheaper'})).headers.location,again.link);
  const lost=await f.read(again.orderId);assert.deepEqual([lost.stage,lost.reason?.code,lost.endedBy],['canceled','found_cheaper','buyer']);
  await f.settled();assert.match(f.inbox(shopInbox).at(-1)!.text,/giá tốt hơn/);
  assert.equal((await f.pool.query('SELECT status FROM orders WHERE id=$1',[again.orderId])).rows[0].status,'canceled');
});

test('a shop may only lower an order; fewer goods need the buyer, a lower price does not',{timeout:120000},async t=>{
  const f=await codShop(t),made=await f.checkout([{variantId:'shirt-01-M',quantity:3}]),goods=made.checkout.total;
  // Free delivery from exactly what this buyer orders.
  const now=(await f.settings('smo-official')).body,rules={...demoSettings(20000)};rules.shipping={...rules.shipping,freeFrom:goods};
  await f.settings('smo-official',{action:'save',revision:now.revision,draft:rules});await f.settings('smo-official',{action:'activate',revision:now.revision+1,confirm:true});
  const {orderId,link}=await f.request({},made),order=await f.read(orderId),price=order.items[0]!.unitPrice;
  assert.deepEqual([order.shippingFee,order.freeShipping,order.cod],[0,true,goods]);
  const adjust=(quantity:number,unitPrice:number,more:object={})=>f.shop(orderId,{action:'adjust',lines:[{quantity,unitPrice}],reason:{code:'out_of_stock'},...more});
  assert.equal((await adjust(4,price)).body.error,'adjust_only_lower');assert.equal((await adjust(3,price+1)).body.error,'adjust_only_lower');
  assert.equal((await adjust(3,price)).body.error,'adjust_nothing_changed');assert.equal((await adjust(0,price)).body.error,'adjust_nothing_left');
  const asked=(await adjust(2,price)).body;
  assert.deepEqual([asked.stage,asked.proposal.items[0].quantity,asked.items[0].quantity],['awaiting_buyer',2,3]);
  assert.equal(asked.proposal.cod,asked.proposal.subtotal-asked.proposal.discount,'delivery stays free below the limit');assert(asked.proposal.cod<goods);
  const offer=await f.newest(codBuyer.email);assert.match(offer.subject,/xin điều chỉnh/);assert.match(offer.text,/Hết hàng/);
  const page=plain((await f.get(link)).body);
  for(const part of [vnd(goods),vnd(asked.proposal.cod),'Hết hàng'])assert(page.includes(part),part);
  // The page from before the change is out of date.
  assert.equal((await f.post(link+'/agree',{revision:'1'})).headers.location,link+'?notice=changed');
  assert.equal((await f.shop(orderId,{action:'withdraw'})).body.stage,'requested');
  assert.equal((await f.post(link+'/agree',{revision:String(asked.revision)})).headers.location,link+'?notice=changed','a change that was taken back cannot be agreed to');
  const back=await f.read(orderId);assert.equal(back.cod,goods);assert(Date.parse(back.dueAt!)-Date.now()<24*3600_000);
  await adjust(2,price);await f.press(link,'agree');
  const agreed=await f.read(orderId);assert.deepEqual([agreed.stage,agreed.items[0]!.quantity,agreed.cod,agreed.original!.cod,agreed.shippingFee],['preparing',2,asked.proposal.cod,goods,0]);
  assert.match(plain((await f.get(link)).body),new RegExp(vnd(goods).replaceAll('.','\\.')),'the first order stays readable');
  assert.equal(Number((await f.pool.query('SELECT total FROM orders WHERE id=$1',[orderId])).rows[0].total),asked.proposal.cod);

  const cheaper=await f.request(),lines=(await f.read(cheaper.orderId)).items;
  const lowered=(await f.shop(cheaper.orderId,{action:'adjust',lines:[{quantity:lines[0]!.quantity,unitPrice:lines[0]!.unitPrice-10000}],reason:{code:'wrong_price'}})).body;
  assert.deepEqual([lowered.stage,lowered.original.items[0].unitPrice-lowered.items[0].unitPrice],['preparing',10000]);assert.match((await f.newest(codBuyer.email)).subject,/được giảm giá/);

  const unwanted=await f.request();await f.shop(unwanted.orderId,{action:'adjust',lines:[{quantity:1,unitPrice:price}],reason:{code:'out_of_stock'}});
  assert.equal((await f.shop(unwanted.orderId,{action:'nudge'})).status,200);assert.equal((await f.shop(unwanted.orderId,{action:'nudge'})).body.error,'nudge_too_soon');
  await f.press(unwanted.link,'decline');assert.deepEqual([(await f.read(unwanted.orderId)).stage,(await f.read(unwanted.orderId)).reason?.code],['canceled','change_declined']);
});

test('two people at once: only one step counts',{timeout:120000},async t=>{
  const f=await codShop(t),{orderId,link}=await f.request(),act=(action:object)=>f.api('/commerce/cod-orders/'+orderId,{scope:{},actor:'x',action});
  const both=await Promise.all([act({action:'confirm',revision:1}),act({action:'reject',revision:1,reason:{code:'out_of_stock'}})]);
  assert.deepEqual(both.map(answer=>answer.status).sort(),[200,409]);
  const next=await f.request(),confirmed=(await f.shop(next.orderId,{action:'confirm'})).body;
  await Promise.all([f.api('/commerce/cod-orders/'+next.orderId,{scope:{},actor:'x',action:{action:'ship',revision:confirmed.revision}}),f.post(next.link+'/cancel',{revision:String(confirmed.revision),reason:'buyer_changed_mind'})]);
  const end=await f.read(next.orderId);assert(['shipped','canceled'].includes(end.stage));assert.equal(end.revision,confirmed.revision+1);assert.equal(end.events.length,3);void link;
});

test('deadlines: just before, at the time, and run again',{timeout:120000},async t=>{
  const f=await codShop(t),silent=await f.request();
  await back(f,silent.orderId,['due_at'],'17 hours');await f.sweep();assert(!f.inbox(shopInbox).some(mail=>/sắp quá hạn/.test(mail.subject)));
  await back(f,silent.orderId,['due_at'],'1 hour 1 second');await f.sweep();await f.sweep();
  assert.equal(f.inbox(shopInbox).filter(mail=>/sắp quá hạn/.test(mail.subject)).length,1,'told once');
  await back(f,silent.orderId,['due_at'],'5 hours 50 minutes');await f.sweep();assert.equal((await f.read(silent.orderId)).stage,'requested');
  await back(f,silent.orderId,['due_at'],'10 minutes');await f.sweep();await f.sweep();
  const gone=await f.read(silent.orderId);assert.deepEqual([gone.stage,gone.reason?.code,gone.events.filter(entry=>entry.kind==='canceled').length],['canceled','shop_timeout',1]);
  assert.match((await f.newest(codBuyer.email)).text,/không trả lời trong thời hạn/);

  const unsure=await f.request(),line=(await f.read(unsure.orderId)).items[0]!;
  await back(f,unsure.orderId,['due_at'],'20 hours');
  await f.shop(unsure.orderId,{action:'adjust',lines:[{quantity:1,unitPrice:line.unitPrice}],reason:{code:'out_of_stock'}});
  const left=async()=>(Date.parse((await f.read(unsure.orderId)).dueAt!)-Date.now())/3600_000;
  assert(await left()>23.9);await f.shop(unsure.orderId,{action:'withdraw'});assert(Math.abs(await left()-4)<.1,'the shop gets back what was left of its own time');
  await f.shop(unsure.orderId,{action:'adjust',lines:[{quantity:1,unitPrice:line.unitPrice}],reason:{code:'out_of_stock'}});
  await back(f,unsure.orderId,['due_at'],'24 hours');await f.sweep();assert.equal((await f.read(unsure.orderId)).reason?.code,'buyer_timeout');
  assert.equal((await f.press(unsure.link,'agree').catch(()=>undefined)),undefined,'nothing left to agree to');

  const sent=await f.request();await f.shop(sent.orderId,{action:'confirm'});await f.shop(sent.orderId,{action:'ship'});
  await back(f,sent.orderId,['shipped_at'],'40 days');await f.sweep();assert.equal((await f.read(sent.orderId)).stage,'shipped','on its way never completes by itself');
  await f.shop(sent.orderId,{action:'delivered'});
  await back(f,sent.orderId,['delivered_at','due_at'],'71 hours');await f.sweep();assert.doesNotMatch((await f.newest(codBuyer.email)).subject,/Nhắc/);
  await back(f,sent.orderId,['delivered_at','due_at'],'1 hour 1 second');await f.sweep();assert.match((await f.newest(codBuyer.email)).subject,/Nhắc/);
  await back(f,sent.orderId,['delivered_at','due_at'],'4 days');await f.sweep();assert.equal((await f.read(sent.orderId)).stage,'delivered','a day after the reminder at the least');
  await back(f,sent.orderId,['reminded_at'],'1 day');await f.sweep();await f.sweep();
  const closed=await f.read(sent.orderId);assert.deepEqual([closed.stage,closed.endedBy,closed.events.filter(entry=>entry.kind==='completed').length],['completed','system',1]);

  // A lost link comes back to the email of the order only. The earlier links then stop working.
  const before=f.mails.length;
  assert.match((await f.post('/orders/new-link',{code:closed.code,email:'thief@mail.example'})).body,/khớp/);await f.settled();assert.equal(f.mails.length,before);
  await f.post('/orders/new-link',{code:closed.code.toLowerCase(),email:codBuyer.email.toUpperCase()});
  const fresh=linkIn(await f.newest(codBuyer.email));await new Promise(done=>setTimeout(done,100));
  assert.equal((await f.get(sent.link)).statusCode,404);assert.match((await f.get(sent.link)).body,/Nhận lại link/);assert.equal((await f.get(fresh)).statusCode,200);
  await back(f,sent.orderId,['ended_at'],'31 days');assert.equal((await f.get(fresh)).statusCode,200,'a link asked for again lives for 30 days of its own');
  await f.pool.query("UPDATE cod_order_links SET created_at=created_at-interval '31 days' WHERE order_id=$1",[sent.orderId]);assert.equal((await f.get(fresh)).statusCode,404);
});

test('a complaint between buyer, shop and ShowMeOut',{timeout:120000},async t=>{
  const f=await codShop(t),{orderId,link}=await f.request(),boss='boss@showmeout.example';
  await f.shop(orderId,{action:'confirm'});await f.shop(orderId,{action:'ship'});await f.shop(orderId,{action:'delivered'});
  const photo=await sharp({create:{width:40,height:30,channels:3,background:'#c00'}}).withExif({IFD0:{Copyright:'secret place'}}).png().toBuffer();
  const form={reason:'wrong_or_missing',wish:'redeliver',text:'Thiếu một <b>áo</b>'};
  assert.equal((await f.upload(link+'/cases',form,[Buffer.from('not a picture')])).headers.location,link+'?notice=photo_unreadable');
  assert.equal((await f.upload(link+'/cases',form,[photo])).headers.location,link);
  assert.equal((await f.upload(link+'/cases',form,[photo])).headers.location,link,'sent twice, one complaint');
  const read=async()=>(await f.read(orderId)).cases,[entry]=await read();
  assert.equal((await read()).length,1);assert.match(entry!.code,/^KN/);assert.equal(entry!.state,'waiting_shop');
  await f.settled();assert.match(f.inbox(shopInbox).at(-1)!.subject,/Khiếu nại mới/);assert.match(f.inbox(boss).at(-1)!.text,new RegExp('platform/complaints\\?case='+entry!.id));
  assert.match((await f.get(link)).body,/Thiếu một &lt;b&gt;áo/);
  const shown=entry!.messages[0]!.photos[0]!.id,image=await f.get(`${link}/photos/${shown}`);
  assert.equal(image.headers['content-type'],'image/webp');assert(!image.rawPayload.includes('secret place'),'what a phone writes into a photo is gone');
  assert.equal((await f.get(`/orders/link/${'x'.repeat(43)}/photos/${shown}`)).statusCode,404);
  assert.equal((await f.api('/commerce/cod-photos/'+shown,{scope:{seller:'street-style'}})).status,404);assert.equal((await f.api('/commerce/cod-photos/'+shown,{scope:{seller:'smo-official'}})).status,200);

  // The order does not complete while the complaint is open.
  await back(f,orderId,['delivered_at','due_at'],'9 days');await f.pool.query("UPDATE cod_orders SET reminded_at=now()-interval '2 days' WHERE order_id=$1",[orderId]);await f.sweep();assert.equal((await f.read(orderId)).stage,'delivered');
  const act=async(action:object,scope?:object)=>f.api('/commerce/cod-cases/'+entry!.id,{actor:'an@showmeout.example',action:{revision:(await read())[0]!.revision,...action},...(scope?{scope}:{})}),shop={seller:'smo-official'};
  assert.equal((await act({action:'decide',outcome:'shop',text:'Shop đúng'},shop)).body.error,'case_not_allowed','a shop does not decide its own complaint');
  assert.equal((await act({action:'reply',kind:'message',text:'x y'},{seller:'street-style'})).status,404);
  assert.equal((await act({action:'reply',kind:'offer',text:'Gửi bù'},shop)).status,400);
  assert.equal((await act({action:'reply',kind:'offer',offer:'redeliver',text:'Gửi bù ngay'},shop)).body.state,'waiting_buyer');
  assert.match((await f.newest(codBuyer.email)).text,/Gửi bù ngay/);
  const say=async(action:string,text='')=>f.upload(`${link}/cases/${entry!.id}`,{action,revision:String((await read())[0]!.revision),text});
  await say('reply','Shop chưa gửi gì');assert.equal((await read())[0]!.state,'waiting_shop');
  await f.pool.query("UPDATE cod_cases SET due_at=now()");await f.sweep();await f.sweep();
  const late=(await read())[0]!;assert.deepEqual([late.state,late.overdue,late.messages.filter(message=>message.kind==='overdue').length],['needs_admin',true,1]);
  assert.equal((await act({action:'take'})).body.state,'reviewing');
  const file=(await f.api('/commerce/cod-cases/'+entry!.id)).body;
  assert.doesNotMatch(JSON.stringify(file),/12 Lê Lợi|0901234567|buyer@mail/,'ShowMeOut decides without the full address, phone or email');assert.match(file.order.recipient.address,/Sài Gòn/);
  assert.equal((await act({action:'ask',to:'shop',text:'Có ảnh gói hàng không?'})).body.state,'waiting_shop');
  assert.equal((await act({action:'reply',kind:'evidence',text:'Có đây'},shop)).body.state,'reviewing');
  assert.equal((await act({action:'decide',outcome:'buyer',text:'Shop thiếu hàng',remedy:'Giao bù 1 áo',sanction:'warn'})).body.state,'remedy_required');
  await act({action:'remedied',text:'Đã gửi'},shop);assert.equal((await act({action:'verify',text:'Đã thấy vận đơn'})).body.state,'resolved');
  assert.match((await f.newest(codBuyer.email)).text,/Giao bù 1 áo/);
  assert(Date.parse((await f.read(orderId)).dueAt!)-Date.now()>23*3600_000,'the buyer gets a day before the order completes');
  const page=(await f.api('/commerce/cod-cases/list',{seller:'smo-official'})).body;assert.deepEqual([page.total,page.shops[0].orders,page.shops[0].disputedOrders],[1,1,1]);
  assert.equal((await f.api('/commerce/cod-cases/list',{state:'open'})).body.total,0);
  await f.press(link,'received');assert.equal((await f.read(orderId)).stage,'completed');

  // An ended order: a new one within 7 days, agreed by the two sides, or handed to ShowMeOut by the buyer.
  const second=await f.upload(link+'/cases',{reason:'wrong_cod',wish:'refund',text:'Thu dư 10 nghìn'});assert.equal(second.headers.location,link);
  const [money]=await read();assert.equal(money!.serious,true);
  await f.upload(`${link}/cases/${money!.id}`,{action:'escalate',revision:'1',text:''});assert.equal((await read())[0]!.state,'needs_admin');
  await f.pool.query("UPDATE cod_cases SET state='closed'");await back(f,orderId,['ended_at'],'8 days');
  assert.equal((await f.upload(link+'/cases',{...form,text:'Muộn rồi nhé'})).headers.location,link+'?notice=changed');
  const told=(await f.api('/commerce/cod-notices',{audience:'shop',scope:shop})).body;assert(told.unread>4);
  assert.equal((await f.api('/commerce/cod-notices',{audience:'shop',scope:{seller:'street-style'}})).body.notices.length,0);
  assert.equal((await f.api('/commerce/cod-notices',{audience:'shop',scope:shop,read:true})).body.unread,0);assert((await f.api('/commerce/cod-notices',{audience:'admin',scope:{}})).body.unread>0,'ShowMeOut’s own list is another one');
});

test('who may do what, the order table, and mail that does not leave',{timeout:120000},async t=>{
  const f=await codShop(t),made=await f.request({name:'Trần Thị Bưởi'}),other={seller:'sneaker-hub'};
  const list=async(query:object,scope:object={})=>(await f.api('/commerce/cod-orders/list',{query,scope})).body;
  assert.deepEqual([(await list({})).total,(await list({},{seller:'smo-official'})).total,(await list({},other)).total,(await list({},{except:['smo-official']})).total],[1,1,0,0]);
  for(const q of ['buoi','0901 234 567',(await f.read(made.orderId)).code.toLowerCase()])assert.equal((await list({q})).total,1,q);
  assert.equal((await list({q:'%'})).total,0);assert.equal((await list({tab:'preparing'})).total,0);assert.equal((await list({tab:'requested',channel:'web_agent',sort:'due'})).total,1);assert.equal((await list({to:'2020-01-01'})).total,0);
  assert.deepEqual((await list({})).counts.requested,1);assert.equal((await list({page:9})).page,1);
  assert.equal((await f.shop(made.orderId,{action:'confirm'},other)).status,404);
  assert.equal((await f.shop(made.orderId,{action:'reject',reason:{code:'other'}})).status,400,'"other" needs words');
  assert.equal((await f.app.inject({method:'POST',url:'/commerce/cod-orders/list',payload:{query:{},scope:{}}})).statusCode,401);
  assert.equal((await f.post(made.link+'/cancel',{revision:'1',reason:'other'},'','https://evil.example')).statusCode,403);
  // Email that does not leave is tried again, and the shop is told after the second try.
  f.mail.down=true;await f.shop(made.orderId,{action:'confirm'});await f.settled();assert.equal((await f.read(made.orderId)).mailFailed,false);
  await f.pool.query('UPDATE cod_mail SET next_at=now() WHERE sent_at IS NULL');await f.sweep();
  assert.equal((await f.read(made.orderId)).mailFailed,true);assert.equal((await list({})).orders[0].mailFailed,true);
  f.mail.down=false;await f.pool.query('UPDATE cod_mail SET next_at=now() WHERE sent_at IS NULL');await f.sweep();
  assert.match((await f.newest(codBuyer.email)).subject,/đã xác nhận/);assert.equal((await f.read(made.orderId)).mailFailed,false);
  // Ten orders that no shop has answered are enough for one address.
  for(let i=0;i<10;i++){await f.request({email:'busy@mail.example'});await f.pool.query('DELETE FROM email_codes')}
  await assert.rejects(f.request({email:'busy@mail.example'}),/10 đơn chờ/);
});
