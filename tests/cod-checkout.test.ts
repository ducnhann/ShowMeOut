import test from 'node:test';
import assert from 'node:assert/strict';
import {codBuyer,codeIn,codShop} from './fixtures/cod-shop.ts';
import {demoSettings} from '../apps/mock-retailer/shop-checkout.ts';

const vnd=(html:string)=>html.replaceAll('\u00a0',' ');
// Two shops of the shared feed, one line each.
const two=async(f:Awaited<ReturnType<typeof codShop>>)=>{
  const items=(await f.pool.query('SELECT items FROM snapshots ORDER BY revision DESC LIMIT 1')).rows[0].items as {ma_bien_the:string;nguoi_ban:{ma:string};ton_kho:string}[];
  const of=(seller:string)=>items.find(item=>item.nguoi_ban.ma===seller&&item.ton_kho==='con_hang')!.ma_bien_the;
  return f.checkout([{variantId:of('smo-official'),quantity:1},{variantId:of('street-style'),quantity:1}],['smo-official','street-style']);
};

test('a buyer sees the whole amount before ordering, proves the email once and orders at two shops',{timeout:120000},async t=>{
  const f=await codShop(t),made=await two(f),[a,b]=made.checkouts;
  assert.equal(a.payOnDelivery,true);
  const d=await f.details({},made);
  assert.match(d.form,/chọn địa chỉ để xem/);assert.equal(d.sent.headers.location,d.path);
  const quote=(await f.app.inject({url:`${d.path}/quote?province=79&ward=26740`,headers:{cookie:d.cookie,'accept-language':'vi'}})).json();
  assert.equal(quote.groups.length,2);assert.match(vnd(quote.groups[0].fee),/20\.000/);assert.match(vnd(quote.groups[1].fee),/25\.000/);
  assert.equal((await f.app.inject({url:`${d.path}/quote?province=01&ward=26740`,headers:{cookie:d.cookie}})).statusCode,400);
  const review=vnd(await d.review()),whole=(a.total+b.total+45000).toLocaleString('vi-VN');
  assert.match(review,new RegExp('Đặt hàng COD · '+whole.replaceAll('.','\\.')));assert.match(review,/Chính sách của/);
  // The code is in the mail's text, never in its subject or in the database.
  const code=codeIn(f.mails[0]!);assert.ok(!f.mails[0]!.subject.includes(code));
  assert.ok(!JSON.stringify((await f.pool.query('SELECT * FROM email_codes')).rows).includes(code));
  assert.equal((await d.place(code==='000000'?'111111':'000000')).headers.location,d.path+'?code=wrong');
  assert.equal((await f.pool.query('SELECT 1 FROM orders')).rowCount,0);
  // Pressed twice at once, and once more after the answer got lost.
  const seen=d.hidden(await d.review()),presses=await Promise.all([d.place(code,seen),d.place(code,seen)]);
  assert.deepEqual(presses.map(press=>press.headers.location),[d.path,d.path]);
  assert.equal((await d.place(code,seen)).headers.location,d.path);
  const done=await d.review(),ids=f.ordersAt(done);assert.equal(ids.length,2);assert.match(done,/Đã đặt các đơn hàng/);
  assert.equal((await f.pool.query('SELECT 1 FROM cod_orders')).rowCount,2,'two shops, two orders, whatever was pressed');
  const orders=await Promise.all(ids.map(id=>f.read(id)));
  assert.deepEqual(orders.map(order=>[order.sellerId,order.stage,order.shippingFee,order.cod-order.total,order.channel]).sort(),[['smo-official','requested',20000,20000,'web_agent'],['street-style','requested',25000,25000,'web_agent']]);
  const kept=orders[0]!;
  assert.deepEqual([kept.recipient.province,kept.recipient.ward,kept.terms!.version],[{code:'79',name:'Thành phố Hồ Chí Minh'},{code:'26740',name:'Phường Sài Gòn'},1]);
  assert.ok(kept.items[0]!.variantId);assert.match(kept.terms!.policies.returns!,/7 ngày/);
  // One shop goes on while the other refuses.
  await f.shop(ids[0]!,{action:'confirm'});await f.shop(ids[1]!,{action:'reject',reason:{code:'out_of_stock'}});
  assert.deepEqual([(await f.read(ids[0]!)).stage,(await f.read(ids[1]!)).stage],['preparing','rejected']);
  await f.settled();assert.equal(f.mails.filter(mail=>/Mã xác thực/.test(mail.subject)).length,1,'one code for the whole purchase');
  // Another browser with the same link learns nothing about the buyer.
  const other=await f.get(made.start);assert.equal(other.statusCode,404);
  assert.equal((await f.get('/orders/'+ids[0])).statusCode,401);assert.equal((await f.get(d.path)).statusCode,401);
});

test('a change between looking and ordering is shown first, and one shop that fails does not stop the other',{timeout:120000},async t=>{
  const f=await codShop(t),made=await two(f),[a,b]=made.checkouts,d=await f.details({},made),code=codeIn(f.mails[0]!),seen=d.hidden(await d.review());
  // The second shop raises its fee after the page was drawn.
  const now=(await f.settings('street-style')).body,raised=await f.settings('street-style',{action:'save',revision:now.revision,draft:demoSettings(40000)});
  assert.equal(raised.status,200,JSON.stringify(raised.body));assert.equal(raised.body.changed,true);assert.equal(raised.body.version,1,'a draft changes nothing');
  assert.equal((await f.settings('street-style',{action:'activate',revision:raised.body.revision,confirm:true})).body.version,2);
  await d.place(code,seen);
  const half=vnd(await d.review());
  assert.equal(f.ordersAt(half).length,1);assert.match(half,/Giá hoặc phí giao vừa thay đổi/);assert.match(half,/40\.000/);assert.match(half,/Email của bạn đã được xác thực/);
  await d.place();
  const ids=f.ordersAt(await d.review());assert.equal(ids.length,2);
  const second=(await Promise.all(ids.map(id=>f.read(id)))).find(order=>order.sellerId==='street-style')!;assert.equal(second.shippingFee,40000);assert.equal(second.terms!.version,2);
  void a;void b;

  // Out of reach: said on the page, and the shop can be left out.
  const far=await two(f),list={...demoSettings(20000)};list.shipping={...list.shipping,coverage:{kind:'province'}};
  const mine=(await f.settings('smo-official')).body;await f.settings('smo-official',{action:'save',revision:mine.revision,draft:list});await f.settings('smo-official',{action:'activate',revision:mine.revision+1,confirm:true});
  await f.pool.query('DELETE FROM email_codes');
  const e=await f.details({province:'01',ward:'00070',email:'far@mail.example'},far),page=await e.review();
  assert.match(page,/Shop không giao đến địa chỉ này/);
  const dropped=await f.post(e.path+'/drop',{csrf:e.csrf,checkout:far.checkouts[0].id},e.cookie);assert.equal(dropped.statusCode,303,dropped.body.slice(-500));
  // The page that was opened first belongs to the dropped shop, and still shows the rest.
  const rest=await e.review();assert.doesNotMatch(rest,/role="alert">Shop không giao đến/);
  await e.place(codeIn(f.inbox('far@mail.example').at(-1)!));
  assert.equal(f.ordersAt(await e.review()).length,1);
});

test('the form explains what is wrong, works without a script and asks for a new code only for a new email',{timeout:120000},async t=>{
  const f=await codShop(t),d=await f.details();
  const {email:_email,...rest}=codBuyer,send=(more:object)=>f.post(d.path+'/details',{csrf:d.csrf,...codBuyer,...more} as Record<string,string>,d.cookie);
  const wrong=await send({ward:'00070',phone:'12',name:'<b>'});
  assert.equal(wrong.statusCode,422);assert.match(wrong.body,/Chọn tỉnh\/thành, rồi chọn phường\/xã/);assert.match(wrong.body,/shop gọi được/);assert.match(wrong.body,/value="&lt;b&gt;"/);
  const wards=await send({province:'01',ward:'',intent:'province'});assert.match(wards.body,/<option value="00070">/);
  assert.match(String(wards.headers['content-security-policy']),/script-src 'self'/);
  assert.equal((await send({street:'99 Lê Lợi'})).headers.location,d.path);assert.equal(f.mails.length,1,'the code already sent still counts');
  await f.pool.query("UPDATE email_codes SET created_at=created_at-interval '2 minutes'");
  await send({email:'other@mail.example'});assert.equal(f.mails.length,2);
  const first=codeIn(f.mails[0]!),second=codeIn(f.mails[1]!);
  if(first!==second)assert.equal((await d.place(first)).headers.location,d.path+'?code=wrong');
  await f.pool.query("UPDATE email_codes SET expires_at=now()");
  assert.equal((await d.place(second)).headers.location,d.path+'?code=expired');
  await f.pool.query("UPDATE email_codes SET created_at=created_at-interval '2 minutes'");
  f.mail.down=true;assert.equal((await f.post(d.path+'/code',{csrf:d.csrf},d.cookie)).headers.location,d.path+'?code=failed');f.mail.down=false;
  assert.equal((await f.post(d.path+'/code',{csrf:d.csrf},d.cookie)).headers.location,d.path);
  assert.equal((await f.post(d.path+'/code',{csrf:d.csrf},d.cookie)).headers.location,d.path+'?code=wait');
  for(let i=0;i<4;i++)assert.equal((await d.place('x')).headers.location,d.path+'?code=wrong');
  assert.equal((await d.place('x')).headers.location,d.path+'?code=expired');assert.equal((await d.place(codeIn(f.mails[2]!))).headers.location,d.path+'?code=expired','the right code is dead after five guesses');
  assert.equal((await f.post(d.path+'/place',{csrf:'x'.repeat(64)},d.cookie)).statusCode,403);
  assert.equal((await f.post(d.path+'/place',{csrf:d.csrf},d.cookie,'https://evil.example')).statusCode,403);
  assert.equal((await f.pool.query('SELECT 1 FROM orders')).rowCount,0);void rest;
});

test('a shop without finished settings, a suspended shop and a closed platform take no new orders, but keep the old ones',{timeout:120000},async t=>{
  const f=await codShop(t),old=await f.request(),run=f.operation('someone'),cart=()=>run('create_cart',{items:[{variantId:'shirt-01-M',quantity:1}]});
  const open=await f.details({email:'late@mail.example'});
  await f.settings('smo-official',{action:'accepting',on:false});assert.equal((await cart()).error,'shop_checkout_not_ready');
  await open.place(codeIn(f.inbox('late@mail.example').at(-1)!));assert.match(await open.review(),/Shop hiện chưa nhận đơn/);
  await f.settings('smo-official',{action:'accepting',on:true});
  f.switches.shopOpen=async()=>false;assert.equal((await cart()).error,'shop_suspended');await open.place();assert.match(await open.review(),/đang bị tạm ngưng/);f.switches.shopOpen=undefined;
  f.switches.newOrders=false;assert.equal((await cart()).error,'new_orders_closed');
  assert.equal((await f.shop(old.orderId,{action:'confirm'})).body.stage,'preparing','an order placed before goes on');
  f.switches.newOrders=true;await open.place();assert.equal(f.ordersAt(await open.review()).length,1);
});

test('a shop proves its order email, finishes a draft and only then sells',{timeout:120000},async t=>{
  const f=await codShop(t,{seed:false}),seller='smo-official';
  assert.equal((await f.operation('x')('create_cart',{items:[{variantId:'shirt-01-M',quantity:1}]})).error,'shop_checkout_not_ready');
  const {profile,shipping,policies}=demoSettings(20000);
  let view=(await f.settings(seller,{action:'save',revision:0,draft:{profile}})).body;
  assert.deepEqual(view.problems,['order_email','cod','origin','coverage','fee','policies']);
  assert.equal((await f.settings(seller,{action:'save',revision:0,draft:{}})).status,409,'two people editing do not overwrite each other');
  view=(await f.settings(seller,{action:'save',revision:1,draft:{cod:true,shipping,policies}})).body;
  assert.equal((await f.settings(seller,{action:'activate',revision:2,confirm:true})).status,409);
  await f.settings(seller,{action:'send_code',email:'orders@shop.example'});
  assert.equal((await f.settings(seller,{action:'check_code',email:'orders@shop.example',code:'000000'})).status,409);
  view=(await f.settings(seller,{action:'check_code',email:'orders@shop.example',code:codeIn(f.mails[0]!)})).body;assert.deepEqual(view.problems,[]);
  const active=(await f.settings(seller,{action:'activate',revision:2,confirm:true})).body;assert.equal(active.version,1);assert.equal(active.changed,false);
  assert.equal((await f.settings(seller,{action:'activate',revision:2,confirm:true})).body.version,1);
  await f.request();assert.match(f.inbox('orders@shop.example').at(-1)!.subject,/Đơn mới/,'new orders go to the proven address');
});
