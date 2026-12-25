import {randomBytes} from 'node:crypto';
import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {buyerLanguage,buyerLocale,formatMoney,tr} from '../../packages/contracts/buyer-locale.ts';
import {provinceSelect,wardSelect,wardsOf,placePickerScript,placePickerStyle} from '../../packages/contracts/place-picker.ts';
import {quote,type Quote} from '../../packages/contracts/shop-checkout.ts';
import {placeOf,placeText,type Place} from '../../packages/contracts/vn-places.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {repriceCheckout,type SaleGate} from './commerce.ts';
import type {CodOrders,Row} from './cod-orders.ts';
import {hash,same,transaction,type EmailCodeResult} from './email-codes.ts';
import {codeMail} from './order-mail.ts';
import {lostOrderPage,maskedEmail,orderPage,policyList,viaShowMeOut} from './order-pages.ts';
import {csrfInput,escape,page,plainTitle,secure} from './page.ts';
import {activeSettings,type ActiveSettings} from './shop-checkout.ts';

// The buyer's page for shops that are paid on delivery (ADR 0016). One browser is one purchase: everything the same shopper is checking
// out right now is on this one page, with one address and one proven email. Each shop still gets an order of its own.
const token=()=>randomBytes(32).toString('base64url');
const money=(amount:number)=>formatMoney(amount,'VND',buyerLanguage());
const cookieName=(owner:string)=>'__Host-smo_buy_'+hash('purchase:'+owner).slice(0,24);
const cookieOf=(request:FastifyRequest,name:string)=>request.headers.cookie?.split(';').map(value=>value.trim().split('=')).find(([key])=>key===name)?.[1];
const uuid=(request:FastifyRequest)=>{const parsed=z.object({id:z.uuid()}).safeParse(request.params);if(!parsed.success)throw new AppError('checkout_not_found',404);return parsed.data.id};
const csrfOf=(raw:string)=>hash('csrf:'+raw);

const problemText=():Record<string,string>=>({
  total_changed:tr('The price or the delivery fee just changed. Check the new total, then order again.','Giá hoặc phí giao vừa thay đổi. Xem lại tổng tiền mới rồi đặt lại.'),
  variant_unavailable:tr('An item is not sold here right now, or the shop has not refreshed its price. Remove it, or ask the shop to update its products.','Có món hiện không bán, hoặc giá đã quá hạn. Bỏ món đó, hoặc nhắn shop cập nhật lại sản phẩm.'),
  variant_not_found:tr('An item is no longer sold. Remove it to go on.','Có món shop không còn bán. Bỏ món đó để tiếp tục.'),
  out_of_stock:tr('An item just sold out. Remove it to go on.','Có món vừa hết hàng. Bỏ món đó để tiếp tục.'),
  shop_checkout_not_ready:tr('This shop takes no orders at the moment.','Shop hiện chưa nhận đơn.'),shop_suspended:tr('This shop is suspended and takes no new orders.','Shop đang bị tạm ngưng, không nhận đơn mới.'),
  new_orders_closed:tr('ShowMeOut takes no new orders at the moment.','ShowMeOut đang tạm dừng nhận đơn mới.'),
  not_covered:tr('This shop does not deliver to this address. Change the address or leave this shop out.','Shop không giao đến địa chỉ này. Đổi địa chỉ hoặc bỏ shop này.'),
  too_many_waiting_orders:tr('You already have 10 orders waiting for shops. Wait for an answer, or cancel one from its email.','Bạn đang có 10 đơn chờ shop trả lời. Hãy đợi, hoặc hủy bớt qua link trong email.'),
  checkout_expired:tr('This part of the checkout expired. Check out again from the chat.','Phần này đã hết hạn. Quay lại ShowMeOut để đặt lại.'),
  empty_checkout:tr('Nothing is left here. Leave this shop out instead.','Không còn món nào. Bạn bấm “Bỏ shop này” nhé.'),
});
const failureText=():Record<string,string>=>({
  continuation_invalid:tr('This checkout link is no longer valid. If you already ordered, the order is in your email. Otherwise check out again from the chat.','Link đặt hàng không còn hiệu lực. Nếu bạn đã đặt, đơn nằm trong email. Nếu chưa, quay lại ShowMeOut để đặt lại.'),
  buyer_session_required:tr('This browser has not opened this checkout. Use the checkout link from the chat again.','Trình duyệt này chưa mở phiên đặt hàng. Mở lại link đặt hàng từ ShowMeOut.'),
  csrf_denied:tr('This page was open too long. Open the checkout link again from the chat.','Trang đã mở quá lâu. Mở lại link đặt hàng từ ShowMeOut.'),
  checkout_expired:tr('This checkout has expired. Check out again from the chat.','Phiên đặt hàng đã hết hạn. Quay lại ShowMeOut để đặt lại.'),
  checkout_not_active:tr('This checkout is no longer open.','Phiên đặt hàng này không còn mở.'),
  shopping_rate_limited:tr('Too many requests. Try again in a minute.','Bạn thao tác quá nhanh. Thử lại sau một phút.'),
});
export const codFailure=(code:string,order:boolean)=>order?lostOrderPage(code):page(tr('Checkout needs attention','Chưa đặt được hàng'),`<p role="alert">${escape(failureText()[code]??tr('This step could not be completed. Go back and try again.','Chưa làm được bước này. Quay lại và thử lần nữa.'))}</p><p class="muted">${tr('No order was placed by this step.','Bước này chưa tạo đơn nào.')} (${escape(code)})</p>`,'ShowMeOut',viaShowMeOut());
const codeNotice=(state:string|undefined)=>({
  wrong:tr('That code is not right. Check the newest email and try again.','Mã chưa đúng. Bạn xem lại email mới nhất rồi nhập lại.'),
  expired:tr('This code no longer works. Ask for a new one.','Mã này không còn dùng được. Bấm “Gửi lại mã” để nhận mã mới.'),
  wait:tr('A code was sent less than a minute ago. Wait a moment before asking for another.','Mã vừa được gửi. Đợi chưa đến một phút rồi hãy gửi lại.'),
  limit:tr('Too many codes were sent. Try again in an hour, or use another email.','Đã gửi quá nhiều mã. Thử lại sau một giờ hoặc dùng email khác.'),
  failed:tr('The email could not be sent. Check the address, then ask for the code again.','Chưa gửi được email. Kiểm tra lại địa chỉ rồi bấm “Gửi lại mã”.'),
} as Record<string,string>)[state??''];

const text=(max:number)=>z.string().max(max*2).transform(value=>value.replace(/\r\n?/g,'\n').trim());
const FormSchema=z.strictObject({csrf:z.string().max(200),name:text(100),phone:text(20),email:text(254),province:z.string().max(5),ward:z.string().max(5),street:text(200),deliveryNote:text(500).default(''),intent:z.enum(['save','province']).default('save')});
type Values=Partial<Record<'name'|'phone'|'email'|'province'|'ward'|'street'|'deliveryNote',string>>;
function errorsOf(values:Values){
  const wrong:Partial<Record<keyof Values,string>>={};
  if((values.name?.length??0)<2||values.name!.length>100)wrong.name=tr('Write the name of the person who receives it.','Nhập tên người nhận.');
  if(!/^\+?[0-9 .()-]{7,20}$/.test(values.phone??'')||values.phone!.replace(/\D/g,'').length<9)wrong.phone=tr('Write a phone number the shop can call.','Nhập số điện thoại shop gọi được.');
  if(!z.email().max(254).safeParse(values.email).success)wrong.email=tr('Write a valid email address.','Nhập email đúng định dạng.');
  if(!placeOf(values.province??'',values.ward??''))wrong.ward=tr('Choose a province, then a ward or commune in it.','Chọn tỉnh/thành, rồi chọn phường/xã thuộc tỉnh đó.');
  if((values.street?.length??0)<3||values.street!.length>200)wrong.street=tr('Write the house number and street.','Nhập số nhà và tên đường.');
  if((values.deliveryNote?.length??0)>500)wrong.deliveryNote=tr('Keep the note under 500 characters.','Ghi chú tối đa 500 ký tự.');
  return wrong;
}
type Recipient={name:string;phone:string;email:string;street:string;address:string;province:Place['province'];ward:Place['ward'];deliveryNote?:string};
type Group={checkout:Row;cart:Row;settings?:ActiveSettings;quote?:Quote;order?:Row;problem?:string};

const style=`<style>${placePickerStyle}main{max-width:44rem}select{display:block;width:100%;min-height:48px;padding:12px 14px;font:inherit;border:1.5px solid var(--line);border-radius:8px;background:#fff;color:var(--ink)}input:disabled{background:#eef0f4}.group{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px 18px;margin:0 0 16px}.group h2{border:0;padding:0;margin:0;font-size:20px;overflow-wrap:anywhere}.group-head{display:flex;gap:12px;align-items:center}.group-head img{width:44px;height:44px;object-fit:contain;border-radius:8px}.group .total{margin:10px 0 0;padding:10px 0 0;border-top:1px solid var(--line)}.group .total strong{font-size:26px}.group .shop-policies{margin:12px 0 0}.group.placed{border-color:var(--ok);background:var(--ok-bg)}.lines{list-style:none;margin:10px 0;padding:0}.lines li{display:grid;grid-template-columns:1fr auto;gap:4px 12px;padding:8px 0;border-bottom:1px dashed var(--line);overflow-wrap:anywhere}.lines small{color:var(--muted)}.links{display:flex;flex-wrap:wrap;gap:8px 18px;margin-top:12px}.links button,.plain{width:auto;min-width:0;min-height:44px;margin:0;padding:8px 0;background:none;color:var(--blue);text-decoration:underline;text-underline-offset:4px;font-weight:500}.links button:hover,.plain:hover{background:none}.links details{flex-basis:100%}.links summary{cursor:pointer;color:var(--blue);padding:10px 0}.edit{display:grid;grid-template-columns:1fr 5rem;gap:8px 12px;align-items:center}.edit label{margin:0;font-weight:400}.edit button{grid-column:1/-1;text-decoration:none;border:1.5px solid var(--blue);border-radius:8px;padding:8px 14px;justify-self:start}.wrong{color:var(--tag);font-size:14px;margin:6px 0 0;font-weight:600}[aria-invalid=true]{border-color:var(--tag)}.grand{margin:6px 0 0}.steps{display:flex;gap:8px;list-style:none;padding:0;margin:0 0 18px;font-size:14px;color:var(--muted)}.steps li{flex:1;border-top:4px solid var(--line);padding-top:6px}.steps li[aria-current]{border-color:var(--blue);color:var(--ink);font-weight:600}@media(min-width:700px){.group{padding:20px 24px}}</style>`;
const row=(label:string,value:string,attr='')=>`<div><dt>${label}</dt><dd${attr}>${value}</dd></div>`;

export function registerCodCheckout(app:FastifyInstance,pool:Pool,orders:CodOrders,gate:SaleGate){
  buyerLocale(app);
  app.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string'},(_request,body,done)=>{
    const params=new URLSearchParams(String(body));if(new Set(params.keys()).size!==[...params.keys()].length)return done(new Error('invalid_input'));done(null,Object.fromEntries(params));
  });
  app.get('/assets/checkout.js',async(_request,reply)=>reply.type('text/javascript').header('cache-control','public, max-age=300').header('x-content-type-options','nosniff').send(placePickerScript));
  app.get('/assets/places/:province',async(request,reply)=>{
    const wards=wardsOf(z.object({province:z.string().max(5)}).parse(request.params).province);
    if(!wards.length)return reply.code(404).send({error:'not_found'});
    return reply.header('cache-control','public, max-age=86400').send({wards});
  });

  // The purchase of this browser for whoever owns this checkout.
  async function opened(db:Pool|PoolClient,request:FastifyRequest,id:string,lock=false):Promise<{purchase:Row;raw:string}>{
    const owner=(await db.query('SELECT owner_key FROM checkouts WHERE id=$1',[id])).rows[0]?.owner_key as string|undefined,raw=owner&&cookieOf(request,cookieName(owner));
    const purchase=raw&&/^[-\w]{43}$/.test(raw)?(await db.query(`SELECT * FROM purchases WHERE token_hash=$1 AND owner_key=$2 AND expires_at>now()${lock?' FOR UPDATE':''}`,[hash(raw),owner])).rows[0]:undefined;
    if(!purchase)throw new AppError('buyer_session_required',401);
    return {purchase,raw:raw!};
  }
  const writing=<T>(request:FastifyRequest,id:string,csrf:string,work:(db:PoolClient,purchase:Row)=>Promise<T>)=>transaction(pool,async db=>{
    // Changes made from the chat take the same lock, so the two never write one cart at the same time.
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('retailer:capacity',0))");
    const {purchase,raw}=await opened(db,request,id,true);
    if(!same(csrf,csrfOf(raw)))throw new AppError('csrf_denied',403);
    return work(db,purchase);
  });
  const recipientOf=(purchase:Row)=>purchase.recipient as Recipient|null;
  const verified=(purchase:Row)=>!!purchase.verified_email&&purchase.verified_email===recipientOf(purchase)?.email.toLowerCase();
  // Everything this shopper is checking out, and what this browser already ordered from it.
  async function groupsOf(db:Pool|PoolClient,purchase:Row,place?:Place):Promise<Group[]>{
    const rows=(await db.query(`SELECT c.*,o.id AS order_id FROM checkouts c LEFT JOIN orders o ON o.checkout_id=c.id LEFT JOIN cod_orders d ON d.order_id=o.id
      WHERE c.owner_key=$1 AND (c.status='requires_buyer' AND c.continuation_expires_at>now() OR d.purchase_id=$2) ORDER BY c.created_at,c.id LIMIT 30`,[purchase.owner_key,purchase.id])).rows as Row[];
    return Promise.all(rows.map(async checkout=>{
      const cart=(await db.query('SELECT * FROM carts WHERE id=$1',[checkout.cart_id])).rows[0] as Row;
      if(checkout.order_id)return {checkout,cart,order:(await orders.read(checkout.order_id))!};
      const settings=await activeSettings(db,checkout.seller_id),quoted=settings&&place?quote(settings.settings.shipping,place,Number(cart.total)):undefined;
      return {checkout,cart,settings,quote:quoted,problem:purchase.results[checkout.id]??(!settings?'shop_checkout_not_ready':quoted&&!quoted.covered?'not_covered':undefined)};
    }));
  }
  const placeOfRecipient=(recipient:Recipient|null)=>recipient?placeOf(recipient.province.code,recipient.ward.code):undefined;
  // What the buyer had in front of them. Any difference means that they look again before anything is ordered.
  const seen=(group:Group,recipient:Recipient)=>hash(JSON.stringify([group.cart.items.map((line:Row)=>[line.variantId,line.quantity,Number(line.unitPrice)]),Number(group.cart.total),group.quote?.covered?group.quote.fee:null,group.settings?.version,recipient]));

  const groupCard=(group:Group,id:string,csrf:string)=>{
    const {checkout,cart,settings,order}=group,name=escape(checkout.seller_name),fee=group.quote?.covered?group.quote:undefined,unknown=tr('choose an address','chọn địa chỉ để xem');
    const logo=settings?.hasLogo?`<img src="/assets/shop-logo/${escape(checkout.seller_id)}" alt="">`:'';
    if(order)return `<section class="group placed" aria-label="${name}"><div class="group-head">${logo}<h2>${name}</h2></div><p><span class="stamp">${tr('Ordered','Đã đặt')}</span> ${tr('Order','Mã đơn')} <strong>${escape(order.code)}</strong> · ${tr('pay on delivery','trả khi nhận hàng')} <strong>${money(order.cod)}</strong></p><a href="/orders/${escape(order.id)}">${tr('View this order','Xem đơn này')}</a></section>`;
    const form=(action:string,body:string)=>`<form method="post" action="/checkout/${id}/${action}">${csrfInput(csrf)}<input type="hidden" name="checkout" value="${checkout.id}">${body}</form>`;
    return `<section class="group" id="group-${checkout.id}" aria-label="${name}"><div class="group-head">${logo}<h2>${name}</h2></div>${group.problem?`<p role="alert">${problemText()[group.problem]??escape(group.problem)}</p>`:''}`+
      `<ul class="lines">${cart.items.map((line:Row)=>`<li><span>${escape(plainTitle(line.title,checkout.seller_name))}<br><small>${line.quantity} × ${money(Number(line.unitPrice))}</small></span><span>${money(line.quantity*Number(line.unitPrice))}</span></li>`).join('')}</ul>`+
      `<dl class="ledger">${row(tr('Goods','Tiền hàng'),money(Number(cart.subtotal)))}${Number(cart.discount)?row(tr('Discount','Giảm giá'),'−'+money(Number(cart.discount))):''}${row(tr('Delivery','Phí giao'),fee?feeText(fee):unknown,` data-fee data-empty="${unknown}"`)}</dl>`+
      `<p class="wrong" data-reach ${group.quote&&!group.quote.covered&&!group.problem?'':'hidden'}>${problemText().not_covered}</p>`+
      `<p class="total"><span>${tr('Pay this shop on delivery','Trả shop này khi nhận hàng')}</span><strong data-total data-empty="–">${fee?money(Number(cart.total)+fee.fee):'–'}</strong></p>`+
      (settings?policyList(settings.settings.policies,{name:checkout.seller_name,...settings.settings.profile}):'')+
      `<div class="links"><details><summary>${tr('Change quantities','Sửa số lượng')}</summary>${form('items',`<div class="edit">${cart.items.map((line:Row,index:number)=>`<label for="q-${checkout.id}-${index}">${escape(plainTitle(line.title,checkout.seller_name))}</label><input id="q-${checkout.id}-${index}" name="q_${index}" type="number" min="0" max="20" required value="${line.quantity}">`).join('')}<button>${tr('Update','Cập nhật')}</button></div><p class="muted">${tr('0 removes an item.','Nhập 0 để bỏ món.')}</p>`)}</details>${form('drop',`<button>${tr('Leave this shop out','Bỏ shop này')}</button>`)}</div></section>`;
  };
  const feeText=(fee:Extract<Quote,{covered:true}>)=>fee.free&&fee.before?tr(`Free (instead of ${money(fee.before)})`,`Miễn phí (thay vì ${money(fee.before)})`):fee.fee?money(fee.fee):tr('Free','Miễn phí');
  const sumOf=(groups:Group[])=>groups.filter(group=>!group.order).reduce((sum,group)=>sum+(group.quote?.covered?Number(group.cart.total)+group.quote.fee:0),0);
  const steps=(now:number)=>`<ol class="steps">${[tr('Delivery','Nhận hàng'),tr('Check and order','Kiểm tra và đặt'),tr('Done','Xong')].map((name,index)=>`<li${index===now?' aria-current="step"':''}>${name}</li>`).join('')}</ol>`;
  const grand=(groups:Group[])=>{const open=groups.filter(group=>!group.order);return open.length>1?`<p class="total grand"><span>${tr(`${open.length} shops, each delivers and collects its own part`,`${open.length} shop, mỗi shop tự giao và thu tiền riêng`)}</span><strong data-grand>${sumOf(groups)?money(sumOf(groups)):'–'}</strong></p>`:''};
  function detailsPage(id:string,csrf:string,groups:Group[],values:Values,errors:Partial<Record<keyof Values,string>>={}){
    const field=(name:keyof Values,label:string,control:string,wide=false)=>`<div class="field${wide?' wide':''}"><label for="${name}">${label}</label>${control}${errors[name]?`<p class="wrong" id="${name}-wrong">${errors[name]}</p>`:''}</div>`;
    const bad=(name:keyof Values)=>errors[name]?` aria-invalid="true" aria-describedby="${name}-wrong"`:'';
    const input=(name:keyof Values,more:string)=>`<input id="${name}" name="${name}" value="${escape(values[name])}" ${more}${bad(name)}>`;
    return page(tr('Where should it go?','Thông tin nhận hàng'),style+steps(0)+(Object.keys(errors).length?`<p role="alert">${tr('Some details are missing or wrong. Check the marked fields.','Có thông tin còn thiếu hoặc chưa đúng. Xem các ô được đánh dấu.')}</p>`:`<p>${tr('No account needed. You pay when the goods arrive.','Không cần tài khoản. Bạn trả tiền khi nhận hàng.')}</p>`)+
      groups.map(group=>groupCard(group,id,csrf)).join('')+grand(groups)+
      `<form class="card" method="post" action="/checkout/${id}/details" data-quote="/checkout/${id}/quote" novalidate>${csrfInput(csrf)}<div class="form-grid">`+
      field('name',tr('Recipient name','Tên người nhận'),input('name','required maxlength="100" autocomplete="name"'))+field('phone',tr('Phone','Điện thoại'),input('phone','required type="tel" inputmode="tel" maxlength="20" autocomplete="tel" placeholder="0901 234 567"'))+
      field('email','Email',input('email','required type="email" maxlength="254" autocomplete="email" placeholder="ban@example.com"'),true)+
      field('province',tr('Province or city','Tỉnh/thành'),provinceSelect('province',values.province,tr('Choose a province','Chọn tỉnh/thành'),'required'))+
      field('ward',tr('Ward or commune','Phường/xã'),wardSelect('ward',values.province,values.ward,tr('Choose a ward','Chọn phường/xã'),'required'+bad('ward')))+
      `<div class="field wide" data-no-script><button class="secondary" name="intent" value="province">${tr('Show the wards of this province','Hiện phường/xã của tỉnh này')}</button></div>`+
      field('street',tr('House number and street','Số nhà, tên đường'),input('street','required maxlength="200" autocomplete="address-line1"'),true)+
      field('deliveryNote',tr('Note for the shop (optional)','Ghi chú cho shop (không bắt buộc)'),`<textarea id="deliveryNote" name="deliveryNote" rows="2" maxlength="500"${bad('deliveryNote')}>${escape(values.deliveryNote)}</textarea>`,true)+
      `</div><p class="muted">${tr('This email gets a code, then every update on your orders. Shops only see what they need to deliver.','Email này nhận mã xác thực và mọi cập nhật về đơn. Shop chỉ thấy thông tin cần để giao hàng.')}</p><button>${tr('Continue','Tiếp tục')}</button></form><script src="/assets/checkout.js" defer></script>`,'ShowMeOut',viaShowMeOut());
  }
  const valuesOf=(recipient:Recipient|null):Values=>recipient?{name:recipient.name,phone:recipient.phone,email:recipient.email,province:recipient.province.code,ward:recipient.ward.code,street:recipient.street,deliveryNote:recipient.deliveryNote}:{};
  async function reviewPage(id:string,csrf:string,purchase:Row,groups:Group[],code?:string){
    const recipient=recipientOf(purchase)!,open=groups.filter(group=>!group.order),ready=open.filter(group=>group.quote?.covered&&group.settings),done=groups.length>0&&!open.length;
    const waiting=!verified(purchase)&&await orders.codes.waiting(pool,'purchase:'+purchase.id,recipient.email),notice=codeNotice(code);
    if(done)return page(groups.length>1?tr('Your orders are placed','Đã đặt các đơn hàng'):tr('Your order is placed','Đã đặt hàng'),style+steps(2)+`<p role="status">${tr('Each shop checks its stock and answers by email to ','Mỗi shop sẽ kiểm tra hàng và trả lời qua email ')}<strong>${escape(maskedEmail(recipient.email))}</strong>. ${tr('You can close this page.','Bạn có thể đóng trang này.')}</p>${groups.map(group=>groupCard(group,id,csrf)).join('')}`,'ShowMeOut',viaShowMeOut());
    const failed=open.some(group=>purchase.results[group.checkout.id]),some=groups.some(group=>group.order);
    return page(tr('Check and order','Kiểm tra và đặt hàng'),style+steps(1)+(notice?`<p role="alert">${notice}</p>`:'')+(failed?`<p role="alert">${some?tr('Some orders are placed. The rest need another look.','Một số đơn đã đặt xong. Phần còn lại cần bạn xem lại.'):tr('Nothing is ordered yet. Look at the marked shops.','Chưa đặt đơn nào. Xem lại các shop được đánh dấu.')}</p>`:'')+
      groups.map(group=>groupCard(group,id,csrf)).join('')+grand(groups)+
      `<h2>${tr('Deliver to','Giao đến')}</h2><dl class="ledger recipient-facts">${row(tr('Recipient','Người nhận'),escape(recipient.name))}${row(tr('Phone','Điện thoại'),escape(recipient.phone))}${row('Email',escape(recipient.email))}${row(tr('Address','Địa chỉ'),escape(recipient.address))}${recipient.deliveryNote?row(tr('Note','Ghi chú'),escape(recipient.deliveryNote)):''}</dl><a href="/checkout/${id}?edit=1">${tr('Change these details','Sửa thông tin')}</a>`+
      (ready.length?`<form class="card" method="post" action="/checkout/${id}/place">${csrfInput(csrf)}${open.map(group=>`<input type="hidden" name="seen_${group.checkout.id}" value="${seen(group,recipient)}">`).join('')}`+
        (verified(purchase)?`<p>${tr('Your email is confirmed.','Email của bạn đã được xác thực.')}</p>`:`<p>${waiting?tr(`A 6-digit code was sent to <strong>${escape(maskedEmail(recipient.email))}</strong>. It works for 5 minutes.`,`Mã 6 số đã gửi tới <strong>${escape(maskedEmail(recipient.email))}</strong>, dùng được trong 5 phút.`):tr('Ask for a code to confirm your email.','Bấm “Gửi lại mã” để nhận mã xác thực email.')}</p><div class="field"><label for="code">${tr('Code from the email','Mã trong email')}</label><input id="code" name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,9}" maxlength="9" placeholder="000000"></div>`)+
        `<button>${tr('Order, pay on delivery','Đặt hàng COD')} · ${money(sumOf(groups))}</button><p class="muted">${tr('You pay each shop when its parcel arrives. Nothing is charged now.','Bạn trả tiền cho từng shop khi nhận hàng. Bây giờ chưa thu tiền.')}</p></form>`+
        (verified(purchase)?'':`<form method="post" action="/checkout/${id}/code">${csrfInput(csrf)}<button class="plain">${tr('Send the code again','Gửi lại mã')}</button></form>`):
        `<p role="alert">${tr('No shop here can take this order as it is. Change the address or leave the marked shops out.','Chưa shop nào nhận được đơn này. Đổi địa chỉ hoặc bỏ các shop được đánh dấu.')}</p>`)+`<script src="/assets/checkout.js" defer></script>`,'ShowMeOut',viaShowMeOut());
  }
  const html=(reply:FastifyReply,body:string,status=200)=>{secure(reply,true);return reply.code(status).type('text/html').send(body)};
  const go=(reply:FastifyReply,location:string)=>{secure(reply);return reply.code(303).header('location',location).send()};
  const sendCode=async(id:string,purchase:string,email:string)=>{const sent:EmailCodeResult=await orders.codes.send('purchase:'+purchase,email,code=>codeMail(email,code));return '/checkout/'+id+(sent==='sent'?'':'?code='+sent)};

  // The link from the chat. It can be opened more than once and in more than one browser: each browser fills in its own details, and an
  // order can only be placed once.
  app.get('/checkout/continue',async(request,reply)=>{
    const reference=z.strictObject({token:z.string().min(20).max(200)}).parse(request.query).token;
    const checkout=(await pool.query('SELECT id,owner_key,status,continuation_expires_at>now() AS live FROM checkouts WHERE continuation_hash=$1',[hash(reference)])).rows[0];
    if(!checkout)throw new AppError('continuation_invalid',404);
    if(await opened(pool,request,checkout.id).then(()=>true,()=>false))return go(reply,'/checkout/'+checkout.id);
    if(checkout.status!=='requires_buyer')throw new AppError('continuation_invalid',404);
    if(!checkout.live)throw new AppError('checkout_expired',409);
    const raw=token();
    await pool.query("INSERT INTO purchases(owner_key,token_hash,expires_at) VALUES($1,$2,now()+interval '2 hours')",[checkout.owner_key,hash(raw)]);
    reply.header('set-cookie',`${cookieName(checkout.owner_key)}=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=7200`);
    return go(reply,'/checkout/'+checkout.id);
  });
  app.get('/checkout/:id',async(request,reply)=>{
    const id=uuid(request),{purchase,raw}=await opened(pool,request,id),{edit,code}=request.query as {edit?:string;code?:string};
    const recipient=recipientOf(purchase),groups=await groupsOf(pool,purchase,placeOfRecipient(recipient)),open=groups.some(group=>!group.order);
    if(!groups.length)throw new AppError('checkout_expired',409);
    return html(reply,recipient&&!(edit==='1'&&open)?await reviewPage(id,csrfOf(raw),purchase,groups,code):open?detailsPage(id,csrfOf(raw),groups,valuesOf(recipient)):await reviewPage(id,csrfOf(raw),purchase,groups));
  });
  app.get('/checkout/:id/quote',async(request,reply)=>{
    const id=uuid(request),{purchase}=await opened(pool,request,id),query=z.strictObject({province:z.string().max(5),ward:z.string().max(5)}).parse(request.query),place=placeOf(query.province,query.ward);
    if(!place)throw new AppError('place_unknown',400);
    const groups=(await groupsOf(pool,purchase,place)).filter(group=>!group.order);
    secure(reply);
    return {groups:groups.map(group=>({id:group.checkout.id,covered:!!group.quote?.covered,fee:group.quote?.covered?feeText(group.quote):tr('not delivered here','không giao đến đây'),total:group.quote?.covered?money(Number(group.cart.total)+group.quote.fee):'–'})),total:money(sumOf(groups))};
  });
  app.post('/checkout/:id/details',{bodyLimit:16384},async(request,reply)=>{
    const id=uuid(request),{csrf,intent,...values}=FormSchema.parse(request.body),errors=intent==='province'?{}:errorsOf(values);
    if(intent==='province'||Object.keys(errors).length){
      const {purchase,raw}=await opened(pool,request,id);
      return html(reply,detailsPage(id,csrfOf(raw),await groupsOf(pool,purchase,placeOf(values.province,values.ward)),values,errors),intent==='province'?200:422);
    }
    const place=placeOf(values.province,values.ward)!,{province:_province,ward:_ward,deliveryNote,...rest}=values;
    const recipient:Recipient={...rest,...place,address:placeText(place,values.street),...(deliveryNote?{deliveryNote}:{})};
    const next=await writing(request,id,csrf,async(db,purchase)=>{
      const results:Record<string,string>={};
      for(const {checkout,order} of await groupsOf(db,purchase))if(!order){const priced=await repriceCheckout(db,checkout as never,gate);if('error' in priced)results[checkout.id]=priced.error;else if(priced.changed)results[checkout.id]='total_changed'}
      const saved=(await db.query("UPDATE purchases SET recipient=$2,results=$3 WHERE id=$1 RETURNING *",[purchase.id,recipient,results])).rows[0];
      return {id:purchase.id as string,known:verified(saved)||await orders.codes.waiting(db,'purchase:'+purchase.id,recipient.email)};
    });
    return go(reply,next.known?'/checkout/'+id:await sendCode(id,next.id,recipient.email));
  });
  const Csrf=z.strictObject({csrf:z.string().max(200)});
  app.post('/checkout/:id/code',{bodyLimit:2048},async(request,reply)=>{
    const id=uuid(request),{csrf}=Csrf.parse(request.body),purchase=await writing(request,id,csrf,async(_db,found)=>found),recipient=recipientOf(purchase);
    return go(reply,!recipient||verified(purchase)?'/checkout/'+id:await sendCode(id,purchase.id,recipient.email));
  });
  // One shop of this purchase, still open.
  const openGroup=async(db:PoolClient,purchase:Row,checkout:string)=>{
    const found=(await db.query("SELECT * FROM checkouts WHERE id=$1 AND owner_key=$2 AND status='requires_buyer' AND continuation_expires_at>now() FOR UPDATE",[checkout,purchase.owner_key])).rows[0] as Row|undefined;
    if(!found)throw new AppError('checkout_not_active',409);
    return found;
  };
  app.post('/checkout/:id/items',{bodyLimit:8192},async(request,reply)=>{
    const id=uuid(request),{csrf,checkout,...rest}=z.object({csrf:z.string().max(200),checkout:z.uuid()}).catchall(z.coerce.number().int().min(0).max(20)).parse(request.body);
    await writing(request,id,csrf,async(db,purchase)=>{
      const found=await openGroup(db,purchase,checkout),items=(await db.query('SELECT items FROM carts WHERE id=$1',[found.cart_id])).rows[0].items as Row[];
      const wanted=Object.fromEntries(items.map((line,index)=>[line.variantId,(rest as Record<string,number>)['q_'+index]??line.quantity])),priced=await repriceCheckout(db,found as never,gate,wanted);
      await db.query('UPDATE purchases SET results=CASE WHEN $3::text IS NULL THEN results-$2::text ELSE results||jsonb_build_object($2::text,$3::text) END WHERE id=$1',[purchase.id,checkout,'error' in priced?priced.error:null]);
    });
    return go(reply,'/checkout/'+id);
  });
  app.post('/checkout/:id/drop',{bodyLimit:2048},async(request,reply)=>{
    const id=uuid(request),{csrf,checkout}=z.strictObject({csrf:z.string().max(200),checkout:z.uuid()}).parse(request.body);
    const left=await writing(request,id,csrf,async(db,purchase)=>{
      const found=await openGroup(db,purchase,checkout);
      await db.query("UPDATE checkouts SET status='canceled',revision=revision+1,updated_at=now() WHERE id=$1",[found.id]);
      await db.query('UPDATE purchases SET results=results-$2 WHERE id=$1',[purchase.id,checkout]);
      return (await groupsOf(db,purchase)).length;
    });
    if(!left)return html(reply,page(tr('Nothing left to order','Không còn gì để đặt'),`<p>${tr('You left out every shop. You can close this page and go on in the chat.','Bạn đã bỏ hết các shop. Đóng trang này và quay lại ShowMeOut để chọn tiếp.')}</p>`,'ShowMeOut',viaShowMeOut()));
    return go(reply,'/checkout/'+id);
  });
  app.post('/checkout/:id/place',{bodyLimit:16384},async(request,reply)=>{
    const id=uuid(request),body=z.object({csrf:z.string().max(200),code:z.string().max(9).transform(value=>value.replaceAll(' ','')).optional()}).catchall(z.string().max(100)).parse(request.body) as Record<string,string>&{csrf:string;code?:string};
    const answer=await writing(request,id,body.csrf,async(db,purchase)=>{
      const recipient=recipientOf(purchase),place=placeOfRecipient(recipient);
      const groups=(await groupsOf(db,purchase,place)).filter(group=>!group.order);
      // The answer to an earlier press got lost: everything is ordered, and the page says so.
      if(!groups.length||!recipient||!place)return undefined;
      if(!verified(purchase)){
        const state=await orders.codes.check(db,'purchase:'+purchase.id,recipient.email,body.code??'');
        if(state!=='right')return state;
        await db.query('UPDATE purchases SET verified_email=$2 WHERE id=$1',[purchase.id,recipient.email.toLowerCase()]);
      }
      const results:Record<string,string>={};
      // Each shop's order stands or fails alone. All answers are stored together, so sending the form again repeats nothing.
      for(const {checkout} of groups){
        await db.query('SAVEPOINT one_shop');
        try{
          await openGroup(db,purchase,checkout.id);
          const priced=await repriceCheckout(db,checkout as never,gate);
          if('error' in priced)throw new AppError(priced.error,409);
          const cart=(await db.query('SELECT * FROM carts WHERE id=$1',[checkout.cart_id])).rows[0] as Row,settings=(await activeSettings(db,checkout.seller_id))!,fee=quote(settings.settings.shipping,place,Number(cart.total));
          if(!fee.covered)throw new AppError('not_covered',409);
          // Keep the new price, but do not order at it before the buyer has seen it.
          if(priced.changed||body['seen_'+checkout.id]!==seen({checkout,cart,settings,quote:fee},recipient)){results[checkout.id]='total_changed';await db.query('RELEASE SAVEPOINT one_shop');continue}
          const order=(await db.query("INSERT INTO orders(checkout_id,owner_key,status,currency,total) VALUES($1,$2,'placed',$3,$4) RETURNING id",[checkout.id,checkout.owner_key,checkout.currency,cart.total])).rows[0].id as string;
          await orders.place(db,{orderId:order,purchaseId:purchase.id,channel:checkout.channel,seller:{id:checkout.seller_id,name:checkout.seller_name},cart:{items:cart.items.map((line:Row)=>({...line,title:plainTitle(line.title,checkout.seller_name)})),subtotal:Number(cart.subtotal),discount:Number(cart.discount)},recipient,fee,settings:settings.settings,version:settings.version});
          await db.query("UPDATE checkouts SET status='completed',revision=revision+1,updated_at=now() WHERE id=$1",[checkout.id]);
          await db.query('RELEASE SAVEPOINT one_shop');
        }catch(error){
          if(!(error instanceof AppError))throw error;
          await db.query('ROLLBACK TO SAVEPOINT one_shop');results[checkout.id]=error.code;
        }
      }
      await db.query('UPDATE purchases SET results=$2 WHERE id=$1',[purchase.id,results]);
      return undefined;
    });
    void orders.run();
    return go(reply,'/checkout/'+id+(answer?'?code='+answer:''));
  });
  app.get('/orders/:id',async(request,reply)=>{
    const id=uuid(request),checkout=(await pool.query('SELECT checkout_id FROM orders WHERE id=$1',[id])).rows[0]?.checkout_id;
    if(!checkout)throw new AppError('order_not_found',404);
    const {purchase}=await opened(pool,request,checkout),mine=(await pool.query('SELECT 1 FROM cod_orders WHERE order_id=$1 AND purchase_id=$2',[id,purchase.id])).rowCount;
    if(!mine)throw new AppError('order_not_found',404);
    secure(reply);return reply.type('text/html').send(orderPage((await orders.read(id))!));
  });
  const policies={
    privacy:()=>page(tr('Your data on this page','Dữ liệu của bạn trên trang này'),`<p>${tr('Your name, phone number, email, address and note are kept with the order and shown to the shop you order from, so that it can deliver.','Tên, số điện thoại, email, địa chỉ và ghi chú được lưu cùng đơn và cho shop bạn đặt xem để giao hàng.')}</p><p>${tr('If you send a complaint, ShowMeOut reads the order and the messages, without your street and with your phone number partly hidden.','Nếu bạn gửi khiếu nại, ShowMeOut xem đơn và tin nhắn, không thấy số nhà và chỉ thấy một phần số điện thoại.')}</p><p>${tr('Anyone who has your order link can open the order. It stops working 30 days after the order ends.','Ai có link đơn hàng đều mở được đơn. Link hết hạn 30 ngày sau khi đơn kết thúc.')}</p>`,'ShowMeOut',viaShowMeOut()),
    terms:()=>page(tr('Ordering and paying','Đặt hàng và thanh toán'),`<p>${tr('You see the full amount with delivery before you order. A shop can only lower it, and asks you first when it cannot send everything.','Bạn thấy tổng tiền gồm phí giao trước khi đặt. Shop chỉ được giảm tổng tiền, và phải hỏi bạn khi không gửi đủ hàng.')}</p><p>${tr('You can cancel until the shop sends the parcel. You pay the shop on delivery; nothing is paid online.','Bạn hủy được đến khi shop gửi hàng. Bạn trả tiền cho shop khi nhận hàng, không thanh toán online.')}</p>`,'ShowMeOut',viaShowMeOut()),
  };
  for(const name of ['privacy','terms'] as const)app.get('/policies/'+name,async(_request,reply)=>{secure(reply);return reply.type('text/html').send(policies[name]())});
}
