import {buyerLanguage,buyerLocale,tr,formatMoney} from '../../packages/contracts/buyer-locale.ts';
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {AppError} from '../../packages/contracts/errors.ts';
import {RecipientInputSchema,recipientFields,type CheckoutPolicy} from '../../packages/contracts/retailer-policy.ts';
import {checkoutPolicy,storedRecipient,validateRecipient} from './checkout-policy.ts';
import {sellerStorePolicies} from './store-policies.ts';
import {priceLines} from './commerce.ts';
import type {CodOrders,EmailCodeResult} from './cod-orders.ts';
import {amounts,lostOrderPage,maskedEmail,orderPage,viaShowMeOut} from './order-pages.ts';
import {csrfInput,escape,itemsSummary,page,policySummary,secure,shopName} from './page.ts';

const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const token=()=>randomBytes(32).toString('base64url');
const equal=(left:string,right:string)=>{const a=Buffer.from(left),b=Buffer.from(right);return a.length===b.length&&timingSafeEqual(a,b);};
const cookie=(request:FastifyRequest,name:string)=>request.headers.cookie?.split(';').map(value=>value.trim().split('=')).find(([key])=>key===name)?.slice(1).join('=');
// Cookies are named per checkout (session) and per continuation (pre-sign-in), so hosted pages of several shops open in one
// browser keep independent state. The __Host- prefix forces Path=/, so scoping is by name, not by path.
const sessionName=(checkoutId:string)=>'__Host-smo_session_'+checkoutId;
const preName=(reference:string)=>'__Host-smo_pre_'+hash(reference).slice(0,32);
// What a shopper reads when a hosted step fails; the code stays visible (small) for support.
const failureText=():Record<string,string>=>({
  continuation_invalid:tr('This checkout link has already been used or is no longer valid. If you already placed this order, it is done: go back to the chat and check the order status. Otherwise ask for a new checkout.','Liên kết đã dùng hoặc hết hạn. Quay lại ShowMeOut kiểm tra trạng thái trước khi đặt lại.'),
  buyer_session_required:tr('This browser is not signed in to this checkout any more. Open the checkout link again from the chat.','Phiên đặt hàng đã kết thúc. Mở lại liên kết từ ShowMeOut.'),
  csrf_denied:tr('This page was open too long or in another tab. Open the checkout link again from the chat.','Trang đã hết hạn. Mở lại liên kết từ ShowMeOut.'),
  checkout_not_active:tr('This checkout is no longer open (it was completed, canceled or expired).','Đơn đã hoàn tất, bị hủy hoặc hết hạn.'),
  checkout_expired:tr('This checkout has expired. Ask in the chat for a new checkout.','Phiên đặt hàng đã hết hạn. Tạo phiên mới tại ShowMeOut.'),
  buyer_review_required:tr('The order changed since you reviewed it. Review it again before confirming.','Đơn đã thay đổi. Xem lại trước khi xác nhận.'),
  checkout_policy_changed:tr('The shop changed its checkout requirements. Review them again before confirming.','Shop đã thay đổi yêu cầu. Xem lại trước khi xác nhận.'),
  price_changed:tr('A price changed since this checkout was created. Go back to the chat to review the cart.','Giá đã thay đổi. Quay lại kiểm tra giỏ.'),
  too_many_waiting_orders:tr('You already have 5 requests waiting for shops. Wait for an answer or cancel one from its email link.','Bạn đang có 5 yêu cầu chờ shop trả lời. Hãy đợi, hoặc hủy bớt qua link trong email.'),
  variant_unavailable:tr('An item is out of stock or its price is not up to date. Go back to the chat to review the cart.','Hàng đã hết hoặc giá đã cũ. Quay lại kiểm tra giỏ.'),
  storefront_login_required:tr('This shop requires signing in with an existing shop account.','Cần đăng nhập bằng tài khoản tại shop.'),
  buyer_authorization_denied:tr('The account name or password is not right for this checkout.','Kiểm tra lại tài khoản và mật khẩu.'),
});
export const hostedFailure=(code:string,id?:string,order=false)=>order?lostOrderPage(code):page(tr('Checkout needs attention','Kiểm tra lại đơn hàng'),`<p role="alert">${escape(failureText()[code]??tr('This step could not be completed.','Không thể hoàn thành bước này.'))}</p><p class="muted">${tr('No new order is confirmed by this response. (Code: ','Phản hồi này chưa xác nhận đơn mới. (Mã ')}${escape(code)})</p>${id?`<a href="/checkout/${escape(id)}/requirements">${tr('Review requirements or sign in on this checkout','Xem lại yêu cầu hoặc đăng nhập tại shop')}</a>`:''}`);
export async function seedBuyer(pool:Pool,subject:string,secret:string){
  if(!subject||subject.length>200||secret.length<32)throw new AppError('invalid_buyer');
  await pool.query('INSERT INTO buyers(subject,secret_hash) VALUES($1,$2) ON CONFLICT(subject) DO UPDATE SET secret_hash=excluded.secret_hash',[subject,hash(secret)]);
}
async function session(db:Pool|PoolClient,request:FastifyRequest,checkoutId:string){
  const raw=cookie(request,sessionName(checkoutId));if(!raw||!/^[-\w]{43}$/.test(raw))throw new AppError('buyer_session_required',401);
  const row=(await db.query(`SELECT s.id AS session_id,s.subject,s.csrf_hash,s.reviewed_revision,s.reviewed_policy_revision,b.is_guest,c.* FROM checkout_sessions s
    JOIN checkouts c ON c.id=s.checkout_id JOIN buyers b ON b.subject=s.subject
    WHERE s.token_hash=$1 AND s.expires_at>now() AND c.buyer_subject=s.subject AND c.id=$2`,[hash(raw),checkoutId])).rows[0];
  if(!row)throw new AppError('buyer_session_required',401);return row;
}
// Orders paid on delivery always need the same facts, whatever the marketplace asks at its own simulated checkout.
const codFields={name:'required',phone:'required',address:'required',email:'required',deliveryNote:'optional'} as const;
type ReadPolicy=(db:PoolClient)=>Promise<CheckoutPolicy>;
async function ownedCheckout<T>(pool:Pool,readPolicy:ReadPolicy,request:FastifyRequest,id:string,csrf:string|undefined,work:(db:PoolClient,active:any,policy:CheckoutPolicy)=>Promise<T>){
  await session(pool,request,id);
  const db=await pool.connect();
  try{
    await db.query('BEGIN');const policy=await readPolicy(db);
    await db.query('SELECT id FROM checkouts WHERE id=$1 FOR UPDATE',[id]);
    const active=await session(db,request,id);
    if(csrf!==undefined&&(!active.csrf_hash||!equal(active.csrf_hash,hash(csrf))))throw new AppError('csrf_denied',403);
    const result=await work(db,active,policy);await db.query('COMMIT');return result;
  }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}
const pending=(checkout:any)=>{if(checkout.status!=='requires_buyer')throw new AppError('checkout_not_active',409);if(new Date(checkout.continuation_expires_at)<=new Date())throw new AppError('checkout_expired',409);};
const identity=(policy:CheckoutPolicy,checkout:any)=>{if(policy.mode==='storefront_login_required'&&checkout.is_guest)throw new AppError('storefront_login_required',403);};
async function newSession(db:PoolClient,id:string,subject:string){
  const raw=token();await db.query('DELETE FROM checkout_sessions WHERE checkout_id=$1',[id]);
  await db.query("INSERT INTO checkout_sessions(checkout_id,subject,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '30 minutes')",[id,subject,hash(raw)]);return raw;
}
const sessionCookie=(checkoutId:string,raw:string)=>`${sessionName(checkoutId)}=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax`;
const sums=(cart:{subtotal:unknown;discount:unknown;total:unknown})=>({subtotal:Number(cart.subtotal),discount:Number(cart.discount),total:Number(cart.total)});
const labels=()=>({name:tr('Recipient name','Tên người nhận'),phone:tr('Phone','Điện thoại'),address:tr('Shipping address','Địa chỉ giao hàng'),email:'Email',deliveryNote:tr('Delivery note','Ghi chú giao hàng')});
const bounds={name:[2,100],phone:[7,20],address:[5,300],email:[0,254],deliveryNote:[0,500]} as const;
const fieldMeta=()=>({name:{autocomplete:'name',placeholder:tr('Jane Doe','Nguyễn Văn A')},phone:{autocomplete:'tel',placeholder:'0901 234 567',type:'tel',inputmode:'tel'},address:{autocomplete:'street-address',placeholder:tr('Street, ward, district, city','Số nhà, đường, phường, quận, tỉnh thành'),wide:true},email:{autocomplete:'email',placeholder:'you@example.com',type:'email'},deliveryNote:{placeholder:tr('e.g. call before delivery','VD: gọi trước khi giao'),wide:true}}) as Record<string,{autocomplete?:string;placeholder:string;type?:string;inputmode?:string;wide?:boolean}>;
const tag=(mode:string)=>mode==='required'?`<span class="tag req">${tr('Required','Bắt buộc')}</span>`:`<span class="tag">${tr('Optional','Không bắt buộc')}</span>`;
export const recipientInputs=(policy:CheckoutPolicy,values:Record<string,string>={})=>`<div class="form-grid">`+recipientFields.filter(field=>policy.fields[field]!=='off').map(field=>{
  const meta=fieldMeta()[field]!,attrs=`id="recipient_${field}" name="${field}" ${policy.fields[field]==='required'?'required':''} minlength="${bounds[field][0]}" maxlength="${bounds[field][1]}" placeholder="${escape(meta.placeholder)}"${meta.autocomplete?` autocomplete="${meta.autocomplete}"`:''}`;
  return `<div class="field${meta.wide?' wide':''}"><label for="recipient_${field}">${labels()[field]}${tag(policy.fields[field])}</label>`+(field==='deliveryNote'?`<textarea ${attrs} rows="3">${escape(values[field])}</textarea>`:`<input ${attrs} type="${meta.type??'text'}"${meta.inputmode?` inputmode="${meta.inputmode}"`:''} value="${escape(values[field])}">`)+'</div>';
}).join('')+'</div>';
const loginForm=()=>`<div class="form-grid"><div class="field"><label for="buyer">${tr('Existing retailer account','Tài khoản có sẵn tại shop')}</label><input id="buyer" name="buyer" required maxlength="200" autocomplete="username" placeholder="${tr('Account name','Tên tài khoản')}"></div><div class="field"><label for="secret">${tr('Synthetic retailer password','Mật khẩu mô phỏng')}</label><input id="secret" name="secret" type="password" required minlength="32" maxlength="500" autocomplete="current-password" placeholder="${tr('Password','Mật khẩu')}"></div></div>`;
export const loginInputs=loginForm();
const recovery=(id:string,active:any,policy:CheckoutPolicy,csrf:string)=>`<p role="status">${tr('Review current checkout requirements (policy ','Kiểm tra yêu cầu hiện tại của shop (bản ')}${policy.revision}${tr('). No payment is collected.','). Không thu tiền.')}</p>`+
  (policy.mode==='storefront_login_required'&&active.is_guest?`<h2>${tr('Storefront login required','Cần đăng nhập tại shop')}</h2><p>${tr('Use your existing retailer account. AI-platform identity does not authorize this checkout.','Dùng tài khoản hiện có tại shop. Tài khoản AI không có quyền xác nhận đơn.')}</p><form class="card" method="post" action="/checkout/${id}/login">${csrfInput(csrf)}${loginForm()}<button>${tr('Sign in on this checkout','Đăng nhập để đặt hàng')}</button></form>`:
    `<form class="card" method="post" action="/checkout/${id}/requirements">${csrfInput(csrf)}${recipientInputs(policy,active.recipient_information)}<button>${tr('Save information and review','Lưu thông tin và xem lại')}</button></form>`);

// What the buyer reads about their code after each step of the form.
const codeNotice=(state:string|undefined)=>({
  wrong:tr('That code is not right. Check the newest email and try again.','Mã chưa đúng. Bạn xem lại email mới nhất rồi nhập lại.'),
  expired:tr('This code no longer works. Ask for a new one below.','Mã này không còn dùng được. Bấm “Gửi lại mã” để nhận mã mới.'),
  wait:tr('A code was sent less than a minute ago. Wait a moment before asking for another.','Mã vừa được gửi. Đợi chưa đến một phút rồi hãy gửi lại.'),
  limit:tr('Too many codes were sent. Try again in an hour, or use another email.','Đã gửi quá nhiều mã. Thử lại sau một giờ hoặc dùng email khác.'),
  failed:tr('The email could not be sent. Check the address, then ask for the code again.','Chưa gửi được email. Kiểm tra lại địa chỉ rồi bấm “Gửi lại mã”.'),
} as Record<string,string>)[state??''];

// orders: shops without a website sell through ShowMeOut and are paid on delivery (ADR 0014). Without it this is the simulated checkout
// page of a retailer that confirms its orders itself.
export function registerHostedCheckout(app:FastifyInstance,pool:Pool,orders?:CodOrders){
  const readPolicy:ReadPolicy=async db=>{const policy=await checkoutPolicy(db,true);return orders?{...policy,mode:'guest_allowed',fields:codFields}:policy};
  // Leaves out the outcome the page shows anyway: that a code was sent.
  const sendCode=async(id:string,email:string,shop:string)=>{const result:EmailCodeResult=await orders!.sendCode(id,email,shop);return '/checkout/'+id+(result==='sent'?'':'?code='+result)};
  buyerLocale(app);
  app.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string'},(_request,body,done)=>{
    const params=new URLSearchParams(String(body));if(new Set(params.keys()).size!==[...params.keys()].length)return done(new Error('invalid_input'));done(null,Object.fromEntries(params));
  });
  app.get('/checkout/continue',async(request,reply)=>{
    const reference=z.object({token:z.string().min(20).max(200)}).strict().parse(request.query).token,csrf=token(),db=await pool.connect();
    let checkout:any,policy:CheckoutPolicy;
    try{
      await db.query('BEGIN');policy=await readPolicy(db);
      checkout=(await db.query(`UPDATE checkouts SET preauth_hash=$1 WHERE continuation_hash=$2 AND continuation_redeemed_at IS NULL AND continuation_expires_at>now() AND status='requires_buyer' RETURNING id,buyer_subject,seller_name,cart_id`,[hash(csrf),hash(reference)])).rows[0];
      if(!checkout){
        // A link opened again after it was used: this browser's own session goes on to the checkout (or its placed order).
        const used=(await db.query('SELECT id FROM checkouts WHERE continuation_hash=$1 AND continuation_redeemed_at IS NOT NULL',[hash(reference)])).rows[0];
        await db.query('ROLLBACK');
        if(used&&await session(pool,request,used.id).then(()=>true,()=>false)){secure(reply);return reply.code(303).header('location','/checkout/'+used.id).send();}
        throw new AppError('continuation_invalid',404);
      }
      Object.assign(checkout,(await db.query('SELECT items,subtotal,discount,total FROM carts WHERE id=$1',[checkout.cart_id])).rows[0]);await db.query('COMMIT');
    }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
    secure(reply);reply.header('set-cookie',`${preName(reference)}=${csrf}; Path=/; Secure; HttpOnly; SameSite=Lax`);
    const hidden=`<input type="hidden" name="token" value="${escape(reference)}">${csrfInput(csrf)}`;
    if(orders)return reply.type('text/html').send(page(tr('Where should it go?','Thông tin nhận hàng'),`<p>${tr('No account needed. You pay when the goods arrive.','Không cần tài khoản. Bạn trả tiền khi nhận hàng.')}</p><form class="card" method="post" action="/checkout/guest">${hidden}${recipientInputs(policy)}<p class="muted">${tr('The email gets a code now, then every update on this order.','Email này sẽ nhận mã xác thực và mọi cập nhật về đơn.')}</p><button>${tr('Send me the code','Gửi mã xác thực')}</button></form>${itemsSummary(checkout.items)}${amounts(sums(checkout),null)}`,shopName(checkout),viaShowMeOut()));
    const guestForm=!checkout.buyer_subject&&policy.mode==='guest_allowed'?`<h2>${tr('Checkout without an account','Đặt hàng không cần tài khoản')}</h2><form class="card" method="post" action="/checkout/guest">${hidden}${recipientInputs(policy)}<button>${tr('Continue to review','Xem lại đơn')}</button></form><div class="divider">${tr('or','hoặc')}</div><h2>${tr('Sign in to the retailer','Đăng nhập tại shop')}</h2>`:`<h2>${tr('Existing retailer login required','Cần đăng nhập bằng tài khoản của shop')}</h2>`;
    return reply.type('text/html').send(page(tr('Continue checkout','Tiếp tục đặt đơn mô phỏng'),`<p>${tr('Use synthetic information only. No payment is collected.','Chỉ dùng thông tin giả lập. Đơn mô phỏng, không thu tiền.')}</p>${itemsSummary(checkout.items)}${guestForm}<form class="card" method="post" action="/checkout/continue">${hidden}${loginForm()}<button class="secondary">${tr('Sign in and continue','Đăng nhập và tiếp tục')}</button></form>`,shopName(checkout)));
  });
  const redeem=async(request:FastifyRequest,reply:any,guest:boolean)=>{
    const base=z.object({token:z.string().min(20).max(200),csrf:z.string().min(20).max(200)});
    const body=(guest?base.extend(RecipientInputSchema.shape):base.extend({buyer:z.string().min(1).max(200),secret:z.string().min(32).max(500)})).strict().parse(request.body) as any;
    const pre=cookie(request,preName(body.token));if(!pre||!equal(pre,body.csrf))throw new AppError('csrf_denied',403);
    const db=await pool.connect();let id:string,raw:string,next:{email:string;shop:string}|undefined;
    try{
      await db.query('BEGIN');const policy=await readPolicy(db);
      const checkout=(await db.query(`SELECT * FROM checkouts WHERE continuation_hash=$1 AND continuation_redeemed_at IS NULL AND continuation_expires_at>now() AND status='requires_buyer' FOR UPDATE`,[hash(body.token)])).rows[0];
      if(!checkout||!equal(checkout.preauth_hash??'',hash(body.csrf)))throw new AppError('continuation_invalid',403);
      let subject:string,information=checkout.recipient_information;
      if(guest){
        if(policy.mode!=='guest_allowed')throw new AppError('storefront_login_required',403);
        if(checkout.buyer_subject&&!orders)throw new AppError('buyer_authorization_denied',403);
        const {token:_reference,csrf:_csrf,...recipient}=body;information=validateRecipient(policy,recipient);subject='retailer-guest:'+randomUUID();
        await db.query('INSERT INTO buyers(subject,secret_hash,is_guest) VALUES($1,$2,true)',[subject,hash(token())]);
      }else{
        const buyer=(await db.query('SELECT secret_hash FROM buyers WHERE subject=$1 AND NOT is_guest',[body.buyer])).rows[0];
        if(!buyer||(checkout.buyer_subject&&checkout.buyer_subject!==body.buyer)||!equal(buyer.secret_hash,hash(body.secret)))throw new AppError('buyer_authorization_denied',403);subject=body.buyer;
      }
      id=checkout.id;raw=await newSession(db,id,subject);
      if(orders)next={email:information.email,shop:shopName(checkout)};
      await db.query('UPDATE checkouts SET buyer_subject=$2,recipient_information=$3,continuation_redeemed_at=now(),preauth_hash=NULL WHERE id=$1',[id,subject,information]);
      await db.query('COMMIT');
    }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
    const location=next?await sendCode(id,next.email,next.shop):'/checkout/'+id;
    secure(reply);return reply.header('set-cookie',sessionCookie(id,raw)).code(303).header('location',location).send();
  };
  if(!orders)app.post('/checkout/continue',{bodyLimit:16384},(request,reply)=>redeem(request,reply,false));
  app.post('/checkout/guest',{bodyLimit:16384},(request,reply)=>redeem(request,reply,true));
  for(const route of ['/checkout/:id','/checkout/:id/requirements'])app.get(route,async(request,reply)=>{
    const id=z.string().uuid().parse((request.params as {id:string}).id);
    const notice=codeNotice((request.query as {code?:string}).code);
    const html=await ownedCheckout(pool,readPolicy,request,id,undefined,async(db,active,policy)=>{
      const csrf=token();let review=route==='/checkout/:id'&&active.status==='requires_buyer';
      if(active.status==='completed'){
        const order=(await db.query('SELECT id FROM orders WHERE checkout_id=$1',[id])).rows[0];if(orders)return {moved:'/orders/'+order.id};return page(tr('Order already placed','Đã đặt đơn mô phỏng'),`<p>${tr('No payment collected.','Chưa thu tiền. Bạn có thể đóng tab này và quay lại ShowMeOut.')}</p><a href="/orders/${order.id}">${tr('Read this order','Xem đơn')}</a>`,shopName(active));
      }
      pending(active);try{identity(policy,active);storedRecipient(policy,active.recipient_information);}catch{review=false;}
      await db.query('UPDATE checkout_sessions SET csrf_hash=$1,reviewed_revision=$2,reviewed_policy_revision=$3 WHERE id=$4',[hash(csrf),review?active.revision:null,review?policy.revision:null,active.session_id]);
      if(!review)return orders?page(tr('Change your details','Sửa thông tin nhận hàng'),`<form class="card" method="post" action="/checkout/${id}/requirements">${csrfInput(csrf)}${recipientInputs(policy,active.recipient_information)}<button>${tr('Save','Lưu thông tin')}</button></form>`,shopName(active),viaShowMeOut()):
        page(tr('Checkout requirements','Yêu cầu đặt hàng'),recovery(id,active,policy,csrf),shopName(active));
      const recipient=storedRecipient(policy,active.recipient_information);
      const cart=(await db.query('SELECT items,subtotal,discount,total FROM carts WHERE id=$1',[active.cart_id])).rows[0],items=cart?.items;
      if(orders){
        const email=recipient.email!,waiting=await orders.codeWaiting(db,id,email);
        return page(tr('Check and send your request','Kiểm tra và gửi yêu cầu'),`${notice?`<p role="alert">${notice}</p>`:''}<section class="card"><p>${waiting?tr(`A 6-digit code was sent to <strong>${escape(maskedEmail(email))}</strong>. It works for 10 minutes.`,`Mã 6 số đã được gửi tới <strong>${escape(maskedEmail(email))}</strong>, có hiệu lực trong 10 phút.`):tr(`Ask for a code to prove that <strong>${escape(email)}</strong> is yours.`,`Bấm “Gửi lại mã” để xác thực <strong>${escape(email)}</strong>.`)}</p>`+
          `<form method="post" action="/checkout/${id}/confirm">${csrfInput(csrf)}<div class="field"><label for="code">${tr('Code from the email','Mã trong email')}</label><input id="code" name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,9}" maxlength="9" placeholder="000000"></div><button>${tr('Send the request','Gửi yêu cầu')}</button></form>`+
          `<p class="muted">${tr('The shop answers with the delivery fee. You decide after you see the final price.','Shop sẽ báo phí giao. Bạn xem giá cuối rồi mới quyết định.')}</p></section><form method="post" action="/checkout/${id}/code">${csrfInput(csrf)}<button class="secondary">${tr('Send the code again','Gửi lại mã')}</button></form>`+
          `${itemsSummary(items)}${amounts(sums(cart),null)}<h2>${tr('Delivery','Giao đến')}</h2><dl class="ledger recipient-facts">${Object.entries(recipient).map(([name,value])=>`<div><dt>${escape(labels()[name as keyof ReturnType<typeof labels>])}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl><a class="back" href="/checkout/${id}/requirements">${tr('Change these details','Sửa thông tin')}</a>${policySummary((await sellerStorePolicies(db,active.seller_id)).policies,shopName(active))}`,shopName(active),viaShowMeOut());
      }
      return page(tr('Review and confirm order','Xem lại và xác nhận đơn'),`<p>${tr('Synthetic order placement only. No payment is collected or processed.','Đơn mô phỏng, không thu tiền.')}</p>${itemsSummary(items)}<p class="total"><span>${tr('Total','Tổng cộng')}</span><strong>${escape(formatMoney(Number(active.total),active.currency,buyerLanguage()))}</strong></p><dl class="ledger recipient-facts">${Object.entries(recipient).map(([name,value])=>`<div><dt>${escape(labels()[name as keyof ReturnType<typeof labels>])}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl><p class="muted">${tr('Policy revision ','Phiên bản chính sách ')}${policy.revision}</p>${policySummary((await sellerStorePolicies(db,active.seller_id)).policies,shopName(active))}<form method="post" action="/checkout/${id}/confirm">${csrfInput(csrf)}<button>${tr('Confirm order','Xác nhận đơn mô phỏng')}</button></form><a class="back" href="/checkout/${id}/requirements">${tr('Change recipient information','Đổi thông tin người nhận')}</a>`,shopName(active));
    });secure(reply);
    if(typeof html!=='string')return reply.code(303).header('location',html.moved).send();
    return reply.type('text/html').send(html);
  });
  app.post('/checkout/:id/requirements',{bodyLimit:16384},async(request,reply)=>{
    const id=z.string().uuid().parse((request.params as {id:string}).id),body=RecipientInputSchema.extend({csrf:z.string().min(20).max(200)}).strict().parse(request.body);
    const changed=await ownedCheckout(pool,readPolicy,request,id,body.csrf,async(db,active,policy)=>{
      pending(active);identity(policy,active);const {csrf:_csrf,...values}=body,information=validateRecipient(policy,values);
      await db.query('UPDATE checkouts SET recipient_information=$2,revision=revision+1,updated_at=now() WHERE id=$1',[id,information]);
      await db.query('UPDATE checkout_sessions SET reviewed_revision=NULL,reviewed_policy_revision=NULL WHERE checkout_id=$1',[id]);
      return orders&&information.email!==active.recipient_information.email?{email:information.email!,shop:shopName(active)}:undefined;
    });
    const location=changed?await sendCode(id,changed.email,changed.shop):'/checkout/'+id;
    secure(reply);return reply.code(303).header('location',location).send();
  });
  if(orders)app.post('/checkout/:id/code',{bodyLimit:2048},async(request,reply)=>{
    const id=z.string().uuid().parse((request.params as {id:string}).id),body=z.object({csrf:z.string().min(20).max(200)}).strict().parse(request.body);
    const to=await ownedCheckout(pool,readPolicy,request,id,body.csrf,async(_db,active,policy)=>{pending(active);return {email:storedRecipient(policy,active.recipient_information).email!,shop:shopName(active)}});
    const location=await sendCode(id,to.email,to.shop);
    secure(reply);return reply.code(303).header('location',location).send();
  });
  if(!orders)app.post('/checkout/:id/login',{bodyLimit:16384},async(request,reply)=>{
    const id=z.string().uuid().parse((request.params as {id:string}).id),body=z.object({csrf:z.string().min(20).max(200),buyer:z.string().min(1).max(200),secret:z.string().min(32).max(500)}).strict().parse(request.body);
    const raw=await ownedCheckout(pool,readPolicy,request,id,body.csrf,async(db,active)=>{
      pending(active);if(!active.is_guest)throw new AppError('buyer_already_bound',409);
      const buyer=(await db.query('SELECT secret_hash FROM buyers WHERE subject=$1 AND NOT is_guest',[body.buyer])).rows[0];
      if(!buyer||!equal(buyer.secret_hash,hash(body.secret)))throw new AppError('buyer_authorization_denied',403);
      await db.query('UPDATE checkouts SET buyer_subject=$2,revision=revision+1,updated_at=now() WHERE id=$1',[id,body.buyer]);
      return newSession(db,id,body.buyer);
    });secure(reply);return reply.header('set-cookie',sessionCookie(id,raw)).code(303).header('location','/checkout/'+id).send();
  });
  app.post('/checkout/:id/confirm',{bodyLimit:16384},async(request,reply)=>{
    const id=z.string().uuid().parse((request.params as {id:string}).id),body=z.object({csrf:z.string().min(20).max(200),...(orders?{code:z.string().max(9).transform(value=>value.replaceAll(' ',''))}:{})}).strict().parse(request.body) as {csrf:string;code?:string};
    const placed=await ownedCheckout(pool,readPolicy,request,id,body.csrf,async(db,active,policy)=>{
      if(!['requires_buyer','completed'].includes(active.status))throw new AppError('checkout_not_active',409);
      let order=(await db.query('SELECT * FROM orders WHERE checkout_id=$1',[id])).rows[0];
      if(!order){
        pending(active);identity(policy,active);
        if(Number(active.reviewed_policy_revision)!==policy.revision)throw new AppError('checkout_policy_changed',409);
        if(active.reviewed_revision!==active.revision)throw new AppError('buyer_review_required',409);
        const recipient=storedRecipient(policy,active.recipient_information);
        const answer=orders?await orders.checkCode(db,id,recipient.email!,body.code!):'right';
        if(answer!=='right')return {code:answer};
        const cart=(await db.query('SELECT items,subtotal,discount FROM carts WHERE id=$1',[active.cart_id])).rows[0],priced=await priceLines(db,cart.items);
        if('error' in priced)throw new AppError(priced.error,409);if(priced.subtotal!==Number(cart.subtotal))throw new AppError('price_changed',409);
        order=(await db.query("INSERT INTO orders(checkout_id,owner_key,status,currency,total) VALUES($1,$2,'placed',$3,$4) RETURNING *",[id,active.owner_key,active.currency,active.total])).rows[0];
        await orders?.place(db,order.id,active,cart);
        await db.query("UPDATE checkouts SET status='completed',revision=revision+1,updated_at=now() WHERE id=$1",[id]);
      }return {order:order.id as string};
    });
    void orders?.run();
    secure(reply);return reply.code(303).header('location','order' in placed?'/orders/'+placed.order:`/checkout/${id}?code=${placed.code}`).send();
  });
  app.get('/orders/:id',async(request,reply)=>{
    const id=z.string().uuid().parse((request.params as {id:string}).id),orderCheckout=(await pool.query('SELECT checkout_id FROM orders WHERE id=$1',[id])).rows[0]?.checkout_id;
    if(!orderCheckout)throw new AppError('order_not_found',404);const active=await session(pool,request,orderCheckout);
    const order=(await pool.query('SELECT o.*,c.seller_name FROM orders o JOIN checkouts c ON c.id=o.checkout_id WHERE o.id=$1 AND c.buyer_subject=$2',[id,active.subject])).rows[0];
    if(!order)throw new AppError('order_not_found',404);secure(reply);
    const paidOnDelivery=await orders?.read(id);
    if(paidOnDelivery)return reply.type('text/html').send(orderPage(paidOnDelivery,(await sellerStorePolicies(pool,paidOnDelivery.sellerId)).policies));
    return reply.type('text/html').send(page(tr('Order placed','Đã đặt đơn mô phỏng'),`<p>${tr('Synthetic order placed. No payment was collected or processed. You can close this tab and return to ShowMeOut.','Đã đặt đơn mô phỏng. Chưa thu tiền. Bạn có thể đóng tab này và quay lại ShowMeOut.')}</p><dl class="ledger"><div><dt>${tr('Order','Mã đơn')}</dt><dd class="mono">${escape(order.id)}</dd></div><div><dt>${tr('Status','Trạng thái')}</dt><dd><span class="stamp">${order.status==='placed'?tr('placed','Đã đặt'):escape(order.status)}</span></dd></div></dl>`,shopName(order)));
  });
  const policies=orders?{
    privacy:()=>page(tr('Your data on this page','Dữ liệu của bạn trên trang này'),`<p>${tr('Your name, phone number, email, address and note are kept with the order and shown to the shop you order from, so that it can deliver.','Tên, số điện thoại, email, địa chỉ và ghi chú được lưu cùng đơn và cho shop bạn đặt xem để giao hàng.')}</p><p>${tr('Your email address is used for the one-time code and for news about this order.','Email dùng để gửi mã xác thực và tin về đơn này.')}</p><p>${tr('Anyone who has your order link can open the order. It stops working 30 days after the order ends.','Ai có link đơn hàng đều mở được đơn. Link hết hạn 30 ngày sau khi đơn kết thúc.')}</p>`),
    terms:()=>page(tr('Ordering and paying','Đặt hàng và thanh toán'),`<p>${tr('This page sends the shop a request. The shop answers with the delivery fee, and the order counts once you agree to the final price.','Trang này gửi yêu cầu cho shop. Shop trả lời kèm phí giao, và đơn có hiệu lực khi bạn đồng ý giá cuối.')}</p><p>${tr('You can cancel until the shop sends the parcel. You pay the shop on delivery; nothing is paid online.','Bạn hủy được đến khi shop gửi hàng. Bạn trả tiền cho shop khi nhận hàng, không thanh toán online.')}</p>`),
  }:undefined;
  for(const name of ['privacy','terms'] as const)app.get('/policies/'+name,async(_request,reply)=>{secure(reply);return reply.type('text/html').send(policies?.[name]()??page('Synthetic demo '+name,'<p>This demonstration stores synthetic carts and orders. No payment is collected. Use test credentials only.</p>'));});
}
