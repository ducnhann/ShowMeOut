import test from 'node:test';
import assert from 'node:assert/strict';
import {codBuyer,codeIn,codShop,field,linkIn} from './fixtures/cod-shop.ts';

const shopInbox='smo-official@shops.example';
const hours=(count:number)=>`interval '${count} hours'`;

test('a buyer orders at a shop without a website: code, request, delivery fee, consent, delivery',{timeout:120000},async t=>{
  const f=await codShop(t),made=await f.details();
  assert.equal(made.checkout.payOnDelivery,true,'ShowMeOut can say so before the page opens');
  assert.match(made.form,/Thông tin nhận hàng/);assert.match(made.form,/id="recipient_email"[^>]* required/);assert.doesNotMatch(made.form,/Mật khẩu/);
  assert.equal(made.sent.headers.location,made.path);
  const review=(await f.get(made.path,made.cookie)).body;
  assert.match(review,/Gửi yêu cầu/);assert.match(review,/shop báo qua email/);assert.doesNotMatch(review,/buyer@mail\.example<\/strong>\. It|mô phỏng/);

  // A wrong code changes nothing, and is counted.
  const code=codeIn(f.mails[0]!),wrong=await made.confirm(code==='000000'?'000001':'000000');
  assert.equal(wrong.headers.location,made.path+'?code=wrong');assert.match((await f.get(made.path+'?code=wrong',made.cookie)).body,/Mã chưa đúng/);
  assert.equal((await f.pool.query('SELECT attempts FROM checkout_email_codes')).rows[0].attempts,1);
  assert.equal((await f.pool.query('SELECT 1 FROM orders')).rowCount,0);
  const placed=await made.confirm(code.slice(0,3)+' '+code.slice(3)),orderId=String(placed.headers.location).split('/').at(-1)!;
  assert.equal(placed.headers.location,'/orders/'+orderId);
  assert.match((await f.get('/orders/'+orderId,made.cookie)).body,/Chờ shop xác nhận/);
  assert.equal((await f.get(made.path,made.cookie)).headers.location,'/orders/'+orderId,'the checkout leads to its order');

  await f.settled();
  assert.match(f.inbox(shopInbox)[0]!.subject,/Đơn mới SM[A-Z2-9]{6}/);assert.match(f.inbox(shopInbox)[0]!.text,/https:\/\/portal\.example\/orders#cod-orders/);
  assert.doesNotMatch(f.inbox(shopInbox)[0]!.text,/orders\/link/,'the shop never gets the buyer’s link');
  const first=linkIn(f.inbox(codBuyer.email).at(-1)!),order=await f.read(orderId);
  assert.equal(order.stage,'requested');assert.equal(order.total,made.checkout.total);assert.equal(order.shippingFee,null);assert.deepEqual(order.recipient,codBuyer);
  assert.equal((await f.pool.query('SELECT 1 FROM cod_order_links WHERE token_hash LIKE $1',['%'+first.split('/').at(-1)+'%'])).rowCount,0,'only the hash is stored');
  assert.match((await f.get(first)).body,/Hủy đơn/);

  assert.equal((await f.shop(orderId,{action:'ship'})).status,409,'nothing is sent before the buyer agrees');
  const accepted=await f.shop(orderId,{action:'accept',shippingFee:25000,message:'Giao trong 2 ngày'});
  assert.equal(accepted.status,200,JSON.stringify(accepted.body));assert.equal(accepted.body.stage,'awaiting_buyer');
  const offer=await f.newest(codBuyer.email),second=linkIn(offer);
  assert.match(offer.subject,/đã xác nhận/);assert.match(offer.text,/Phí giao: 25\.000/);assert.match(offer.text,/Giao trong 2 ngày/);assert.notEqual(second,first);
  const price=(await f.get(first)).body;
  assert.match(price,/Bạn đồng ý với giá cuối chứ/,'a link from an earlier email shows the order as it is now');assert.match(price,/Đồng ý đặt hàng/);
  // The page of the request is out of date once the shop has answered.
  assert.equal((await f.post(second+'/agree',{revision:'1'})).headers.location,second+'?changed=1');
  assert.equal((await f.press(second,'agree')).headers.location,second);
  assert.equal((await f.press(second,'cancel').catch(()=>undefined))?.headers.location,second,'an agreed order can still be canceled before it is sent, so this one is');
  assert.equal((await f.read(orderId)).stage,'canceled');
  await f.settled();assert.match(f.inbox(shopInbox).at(-1)!.subject,/đã hủy/);
  assert.equal((await f.pool.query('SELECT status FROM orders WHERE id=$1',[orderId])).rows[0].status,'canceled');

  const again=await f.request();
  await f.shop(again.orderId,{action:'accept',shippingFee:0});
  await f.press(again.link,'agree');await f.settled();
  assert.match(f.inbox(shopInbox).at(-1)!.text,/12 Lê Lợi[^]*gọi trước khi giao/);
  assert.equal((await f.shop(again.orderId,{action:'ship',message:'Mã vận đơn GH123'})).body.stage,'shipped');
  assert.match((await f.newest(codBuyer.email)).text,/Mã vận đơn GH123/);
  assert.doesNotMatch((await f.get(again.link)).body,/Hủy đơn/,'a sent parcel cannot be canceled');
  assert.equal((await f.press(again.link,'received')).headers.location,again.link);
  const done=await f.read(again.orderId);assert.equal(done.stage,'received');assert.equal(done.endedBy,'buyer');
  const {changes}=(await f.app.inject({url:'/commerce/cod-orders/changes?after=0',headers:{authorization:'Bearer '+f.token}})).json();
  assert.deepEqual(changes.map((entry:any)=>[entry.order.id,entry.order.stage,entry.order.total]),[[orderId,'canceled',made.checkout.total],[again.orderId,'received',made.checkout.total]]);
  assert.doesNotMatch(JSON.stringify(changes),/Nguyễn|0901234567|Lê Lợi|buyer@/,'reports get no personal data');
});

test('the code proves the email: newest one, five guesses, ten minutes, a new one for a new address',{timeout:120000},async t=>{
  const f=await codShop(t),made=await f.details(),code=codeIn(f.mails[0]!),wrong=code==='111111'?'222222':'111111';
  const page=async()=>field((await f.get(made.path,made.cookie)).body,'csrf');
  assert.equal((await f.post(made.path+'/code',{csrf:await page()},made.cookie)).headers.location,made.path+'?code=wait');
  for(let i=0;i<4;i++)assert.equal((await made.confirm(wrong)).headers.location,made.path+'?code=wrong');
  assert.equal((await made.confirm(wrong)).headers.location,made.path+'?code=expired');
  assert.equal((await made.confirm(code)).headers.location,made.path+'?code=expired','the right code is dead after five guesses');
  await f.pool.query("UPDATE checkout_email_codes SET created_at=created_at-interval '2 minutes'");
  assert.equal((await f.post(made.path+'/code',{csrf:await page()},made.cookie)).headers.location,made.path);
  const second=codeIn(f.mails[1]!);
  // Another address needs a code of its own, and the code sent to the first one is worth nothing for it.
  await f.pool.query("UPDATE checkout_email_codes SET created_at=created_at-interval '2 minutes'");
  const {email:_email,...rest}=codBuyer;
  const edited=await f.post(made.path+'/requirements',{csrf:field((await f.get(made.path+'/requirements',made.cookie)).body,'csrf'),...rest,email:'other@mail.example'},made.cookie);
  assert.equal(edited.headers.location,made.path);assert.equal(f.mails[2]!.to,'other@mail.example');
  if(second!==codeIn(f.mails[2]!))assert.equal((await made.confirm(second)).headers.location,made.path+'?code=wrong');
  await f.pool.query("UPDATE checkout_email_codes SET expires_at=now()-interval '1 second'");
  assert.equal((await made.confirm(codeIn(f.mails[2]!))).headers.location,made.path+'?code=expired');
  f.mail.down=true;await f.pool.query("UPDATE checkout_email_codes SET created_at=created_at-interval '2 minutes'");
  assert.equal((await f.post(made.path+'/code',{csrf:await page()},made.cookie)).headers.location,made.path+'?code=failed');
  f.mail.down=false;
  assert.equal((await f.post(made.path+'/code',{csrf:await page()},made.cookie)).headers.location,made.path,'an email that never left does not use up the wait');
  assert.match(String((await made.confirm(codeIn(f.mails[3]!))).headers.location),/^\/orders\//);
  assert.doesNotMatch(JSON.stringify((await f.pool.query('SELECT * FROM checkout_email_codes')).rows),new RegExp(codeIn(f.mails[3]!)+'"|other@'),'neither code nor address is stored in the clear');
});

test('steps nobody takes in time, refusals, complaints and lost links',{timeout:120000},async t=>{
  const f=await codShop(t),sweep=()=>f.app.inject({method:'POST',url:'/orders/new-link',headers:{accept:'text/html',origin:'https://retailer.example','content-type':'application/x-www-form-urlencoded'},payload:'code=SMNOTHING&email=a@b.example'}).then(()=>f.settled()).then(()=>new Promise(done=>setTimeout(done,150)));
  // The shop never answers.
  const silent=await f.request();await f.pool.query('UPDATE cod_orders SET due_at=now()-interval \'1 second\' WHERE order_id=$1',[silent.orderId]);await sweep();
  assert.equal((await f.read(silent.orderId)).stage,'expired');assert.match((await f.newest(codBuyer.email)).text,/chưa trả lời trong thời hạn/);
  // The buyer never agrees.
  const unsure=await f.request();await f.shop(unsure.orderId,{action:'accept',shippingFee:30000});
  await f.pool.query('UPDATE cod_orders SET due_at=now()-interval \'1 second\' WHERE order_id=$1',[unsure.orderId]);await sweep();
  assert.equal((await f.read(unsure.orderId)).stage,'expired');assert.match(f.inbox(shopInbox).at(-1)!.text,/khách không trả lời/);
  assert.match((await f.get(unsure.link)).body,/Đơn đã tự hủy/);
  // The shop refuses, with a reason.
  const refused=await f.request();
  assert.equal((await f.shop(refused.orderId,{action:'reject'})).status,400,'a reason is needed');
  assert.equal((await f.shop(refused.orderId,{action:'reject',reason:'Hết size'})).body.stage,'rejected');
  assert.match((await f.newest(codBuyer.email)).text,/Hết size/);assert.match((await f.get(refused.link)).body,/Hết size/);
  assert.equal((await f.shop(refused.orderId,{action:'accept',shippingFee:1000})).status,409);

  // Sent: a reminder after 3 days, completed by itself after 7, unless a complaint waits for an answer.
  const sent=await f.request();await f.shop(sent.orderId,{action:'accept',shippingFee:1000});await f.press(sent.link,'agree');await f.shop(sent.orderId,{action:'ship'});
  await f.pool.query(`UPDATE cod_orders SET shipped_at=shipped_at-${hours(73)} WHERE order_id=$1`,[sent.orderId]);await sweep();
  assert.match((await f.newest(codBuyer.email)).subject,/đã nhận đơn SM\w+ chưa/);
  assert.equal((await f.post(sent.link+'/complain',{message:'Thiếu một <b>áo</b>'})).headers.location,sent.link);
  await f.pool.query("UPDATE cod_orders SET due_at=now()-interval '1 second' WHERE order_id=$1",[sent.orderId]);await sweep();
  const open=await f.read(sent.orderId);assert.equal(open.stage,'shipped','a complaint stops the clock');
  assert.match((await f.get(sent.link)).body,/Thiếu một &lt;b&gt;áo/);
  assert.equal((await f.shop(sent.orderId,{action:'reply',complaintId:open.complaints[0]!.id,reply:'Shop gửi bù ngay',revision:undefined})).status,200);
  assert.match((await f.newest(codBuyer.email)).text,/Shop gửi bù ngay/);await sweep();
  assert.equal((await f.read(sent.orderId)).stage,'shipped','the buyer gets time after the answer');
  await f.pool.query("UPDATE cod_orders SET due_at=now()-interval '1 second' WHERE order_id=$1",[sent.orderId]);await sweep();
  const closed=await f.read(sent.orderId);assert.equal(closed.stage,'received');assert.equal(closed.endedBy,'system');

  // A lost link comes back to the email of the order only. The earlier links then stop working.
  const before=f.mails.length;
  assert.match((await f.post('/orders/new-link',{code:closed.code,email:'thief@mail.example'})).body,/Nếu mã đơn và email khớp nhau/);
  await f.settled();assert.equal(f.mails.length,before);
  await f.post('/orders/new-link',{code:closed.code.toLowerCase(),email:codBuyer.email.toUpperCase()});
  const fresh=linkIn(await f.newest(codBuyer.email));
  await new Promise(done=>setTimeout(done,100));
  assert.equal((await f.get(sent.link)).statusCode,404);assert.match((await f.get(sent.link)).body,/Nhận lại link qua email/);assert.equal((await f.get(fresh)).statusCode,200);
  await f.pool.query(`UPDATE cod_orders SET ended_at=ended_at-${hours(24*31)} WHERE order_id=$1`,[sent.orderId]);
  assert.equal((await f.get(fresh)).statusCode,200,'a link asked for again lives for 30 days of its own');
  await f.pool.query(`UPDATE cod_order_links SET created_at=created_at-${hours(24*31)} WHERE order_id=$1`,[sent.orderId]);
  assert.equal((await f.get(fresh)).statusCode,404);
  assert.equal((await f.get('/orders/link/'+'x'.repeat(43))).statusCode,404);
});

test('who may do what: shops see their own orders, other sites cannot press a button, a full queue waits',{timeout:120000},async t=>{
  const f=await codShop(t),made=await f.request();
  const other={seller:'sneaker-hub'},list=async(scope:object)=>(await f.api('/commerce/cod-orders/list',{which:'open',scope})).body.orders.length;
  assert.deepEqual([await list({}),await list({seller:'smo-official'}),await list(other),await list({except:['smo-official']})],[1,1,0,0]);
  assert.equal((await f.shop(made.orderId,{action:'accept',shippingFee:1000},other)).status,404);
  assert.equal((await f.shop(made.orderId,{action:'accept',shippingFee:1000},{except:['smo-official']})).status,404);
  assert.equal((await f.shop(made.orderId,{action:'accept',shippingFee:-1})).status,400);assert.equal((await f.shop(made.orderId,{action:'accept',shippingFee:1.5})).status,400);
  assert.equal((await f.app.inject({method:'POST',url:'/commerce/cod-orders/list',payload:{which:'open',scope:{}}})).statusCode,401);
  assert.equal((await f.post(made.link+'/cancel',{revision:'1'},'','https://evil.example')).statusCode,403);
  assert.equal((await f.get('/orders/'+made.orderId)).statusCode,401,'the order page needs the browser that ordered');
  // Email that does not leave is tried again, and the shop is told after the second try.
  f.mail.down=true;await f.shop(made.orderId,{action:'accept',shippingFee:1000});await f.settled();
  assert.equal((await f.read(made.orderId)).mailFailed,false);
  await f.pool.query('UPDATE cod_mail SET next_at=now() WHERE sent_at IS NULL');await f.post('/orders/new-link',{code:'x',email:'a@b.example'});await f.settled();
  assert.equal((await f.read(made.orderId)).mailFailed,true);
  f.mail.down=false;await f.pool.query('UPDATE cod_mail SET next_at=now() WHERE sent_at IS NULL');await f.post('/orders/new-link',{code:'x',email:'a@b.example'});
  assert.match((await f.newest(codBuyer.email)).subject,/đã xác nhận/);await f.settled();
  assert.equal((await f.read(made.orderId)).mailFailed,false);
  // Five requests that no shop has answered are enough for one address.
  await f.pool.query("DELETE FROM checkout_email_codes");
  for(let i=0;i<5;i++){await f.request({email:'busy@mail.example'});await f.pool.query('DELETE FROM checkout_email_codes')}
  await assert.rejects(f.request({email:'busy@mail.example'}),/5 yêu cầu chờ/);
});
