import {buyerLanguage,buyerLocale,tr,formatMoney} from '../../packages/contracts/buyer-locale.ts';
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {AppError} from '../../packages/contracts/errors.ts';
import {defaultSeller} from '../../packages/contracts/commerce.ts';
import {RecipientInputSchema,recipientFields,type CheckoutPolicy} from '../../packages/contracts/retailer-policy.ts';
import {checkoutPolicy,storedRecipient,validateRecipient} from './checkout-policy.ts';
import {sellerStorePolicies} from './store-policies.ts';
import {priceLines} from './commerce.ts';

const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const token=()=>randomBytes(32).toString('base64url');
const equal=(left:string,right:string)=>{const a=Buffer.from(left),b=Buffer.from(right);return a.length===b.length&&timingSafeEqual(a,b);};
const cookie=(request:FastifyRequest,name:string)=>request.headers.cookie?.split(';').map(value=>value.trim().split('=')).find(([key])=>key===name)?.slice(1).join('=');
// Cookies are named per checkout (session) and per continuation (pre-sign-in), so hosted pages of several shops open in one
// browser keep independent state. The __Host- prefix forces Path=/, so scoping is by name, not by path.
const sessionName=(checkoutId:string)=>'__Host-smo_session_'+checkoutId;
const preName=(reference:string)=>'__Host-smo_pre_'+hash(reference).slice(0,32);
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
// Every page of one checkout is branded with the shop (marketplace seller) the checkout belongs to.
const shopName=(row?:{seller_name?:string|null}):string=>row?.seller_name||defaultSeller.name;
const shopHeader=(shop:string)=>`<header class="shop"><span class="mark" aria-hidden="true">${escape([...shop.trim()][0]?.toUpperCase()??'S')}</span><div><p class="eyebrow">${tr('Checkout of','Đặt hàng tại')}</p><p class="shop-name">${escape(shop)}</p></div></header><p class="via">${tr('Hosted checkout · ','Xác nhận tại shop · ')}${shop===defaultSeller.name?tr('synthetic demo store','shop mô phỏng'):tr(`sold by ${escape(shop)} on ShowMeOut demo retailer`,`shop ${escape(shop)} trên ShowMeOut`)}</p>`;
// The shop's shipping, returns and contact text, on the page where the buyer decides. Folded away so it never pushes the
// confirm button down the page, and left out entirely when the shop has written nothing.
export const policySummary=(policies:{shipping:string;returns:string;contact:string;faq:{question:string;answer:string}[]},shop?:string)=>{
  const facts=([[tr('Delivery','Giao hàng'),'shipping'],[tr('Returns','Đổi trả'),'returns'],[tr('Contact','Liên hệ'),'contact']] as const)
    .map(([label,key])=>[label,String(policies[key]??'').trim()] as const).filter(([,text])=>text);
  if(!facts.length&&!policies.faq.length)return '';
  const questions=policies.faq.slice(0,10).map(entry=>`<details><summary>${escape(entry.question)}</summary><p>${escape(entry.answer)}</p></details>`).join('');
  return `<details class="shop-policies"><summary>${shop?tr('','Chính sách của ')+escape(shop)+tr('’s terms',''):tr('Shipping, returns and contact','Giao hàng, đổi trả và liên hệ')}</summary>`+
    facts.map(([label,text])=>`<div class="policy-fact"><h3>${label}</h3><p>${escape(text)}</p></div>`).join('')+
    (questions?`<div class="policy-questions"><h3>${tr('Questions this shop answers','Câu hỏi thường gặp')}</h3>${questions}</div>`:'')+
    `<p class="muted">${tr('Written by ','Nội dung do ')}${shop?escape(shop):tr('the shop','shop')}${tr('. Each shop on ShowMeOut sets its own delivery, returns and contact terms.',' cung cấp. Mỗi shop có chính sách giao hàng, đổi trả và liên hệ riêng.')}</p></details>`;
};
export const itemsSummary=(items:{title:string;quantity:number;unitPrice:number}[]=[])=>items.length?`<h2>${tr('Items from this shop','Sản phẩm của shop')}</h2><ul class="items">${items.map(line=>`<li><span>${escape(line.quantity)} × ${escape(line.title)}</span><span>${formatMoney(line.quantity*line.unitPrice,'VND',buyerLanguage())}</span></li>`).join('')}</ul>`:'';
export const page=(title:string,body:string,shop:string=defaultSeller.name)=>`<!doctype html><html lang="${buyerLanguage()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} · ${escape(shop)}</title><style>:root{--paper:#F6F7F9;--surface:#fff;--ink:#14213D;--muted:#5B6678;--tag:#C8102E;--blue:#1D3FA8;--line:#D5DAE3;--field:#7A8497;--ok:#1E7A4F;--ok-bg:#E6F3EC;--display:Bahnschrift,"DIN Alternate","Arial Narrow",system-ui,sans-serif}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 "Segoe UI",system-ui,-apple-system,Roboto,sans-serif;font-variant-numeric:tabular-nums}.stripe{height:6px;background:repeating-linear-gradient(90deg,var(--tag) 0 14px,#fff 14px 28px,var(--blue) 28px 42px)}main{max-width:36rem;margin:0 auto;padding:20px 16px 48px}.brand{font:600 17px var(--display);margin:0 0 20px}h1{font:600 30px/1.15 var(--display);margin:0 0 12px}h2{font:600 22px/1.25 var(--display);margin:28px 0 10px;padding-top:20px;border-top:1px solid var(--line)}h2:first-of-type{border-top:0;padding-top:0}.divider+h2{border-top:0;padding-top:0;margin-top:8px}p{margin:10px 0}.muted{color:var(--muted);font-size:14px}.ledger+.muted{margin-top:14px}label{display:block;font-weight:600;font-size:14px;margin:0 0 6px}form{margin:0}.shop-policies{background:var(--surface);border:1px solid var(--line);border-radius:12px;margin:18px 0}.shop-policies>summary{cursor:pointer;padding:14px 18px;font-weight:600;font-size:15px;list-style:none;display:flex;justify-content:space-between;align-items:center}.shop-policies>summary::-webkit-details-marker{display:none}.shop-policies>summary::after{content:'Show';font-weight:400;font-size:13px;color:var(--muted)}.shop-policies[open]>summary::after{content:'Hide'}.shop-policies[open]>summary{border-bottom:1px solid var(--line)}.policy-fact{padding:14px 18px 0}.policy-fact h3,.policy-questions h3{font:600 14px var(--display);margin:0 0 4px}.policy-fact p{margin:0;font-size:14px;line-height:1.55;white-space:pre-wrap}.policy-questions{padding:14px 18px 0;border-top:1px solid var(--line);margin-top:14px}.policy-questions details{padding:8px 0;border-bottom:1px solid var(--line)}.policy-questions details:last-of-type{border-bottom:0}.policy-questions summary{cursor:pointer;font-size:14px;font-weight:550}.policy-questions details p{margin:6px 0 0;font-size:14px;color:var(--muted);white-space:pre-wrap}.shop-policies .muted{padding:12px 18px 16px;margin:0}.card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:18px 18px 20px;margin:12px 0 18px;box-shadow:0 1px 2px #14213D0D}.form-grid{display:grid;grid-template-columns:1fr;gap:16px}.field{min-width:0}.field.wide{grid-column:1/-1}.tag{font-weight:600;font-size:11px;letter-spacing:.04em;text-transform:uppercase;border-radius:999px;padding:1px 8px;margin-left:6px;vertical-align:1px;color:var(--muted);background:#EEF0F4}.tag.req{color:var(--tag);background:#FCE9EC}input,textarea{display:block;width:100%;margin:0;padding:12px 14px;min-height:48px;font:inherit;border-radius:8px;background:#fff;color:var(--ink);border:1.5px solid var(--line);transition:border-color .15s,box-shadow .15s}input::placeholder,textarea::placeholder{color:#8A93A5}input:hover,textarea:hover{border-color:var(--field)}input:focus,textarea:focus{outline:0;border-color:var(--blue);box-shadow:0 0 0 3px #1D3FA826}input:user-invalid,textarea:user-invalid{border-color:var(--tag)}textarea{resize:vertical;min-height:88px}button{display:block;width:100%;margin:20px 0 0;padding:12px 18px;min-height:50px;font:inherit;border-radius:8px;background:var(--blue);color:#fff;border:0;font-weight:600;cursor:pointer;transition:background .15s}button:hover{background:#16318A}button.secondary{background:#fff;color:var(--blue);border:1.5px solid var(--blue)}button.secondary:hover{background:#EEF2FC}a{color:var(--blue);text-underline-offset:4px}:focus-visible{outline:3px solid var(--blue);outline-offset:2px}.divider{display:flex;align-items:center;gap:12px;margin:22px 0 4px;color:var(--muted);font-size:13px}.divider:before,.divider:after{content:"";flex:1;height:1px;background:var(--line)}.total{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:18px 0 6px;padding:14px 0 8px;border-top:2px solid var(--ink)}.total span{font-size:15px;color:var(--muted)}.total strong{font:600 40px/1.1 var(--display)}.ledger{margin:8px 0 4px}.recipient-facts{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:6px 16px;margin:14px 0}.recipient-facts div+div{border-top:1px dashed var(--line)}.ledger div{display:flex;align-items:baseline;gap:10px;padding:6px 0}.ledger dt{flex:0 0 auto;color:var(--muted);font-size:14px}.ledger dd{flex:1;margin:0;text-align:right;overflow-wrap:anywhere}.stamp{display:inline-block;border:1.5px solid var(--ok);border-radius:3px;padding:1px 10px;font:600 15px var(--display);color:var(--ok);background:var(--ok-bg)}.mono{font-family:Consolas,monospace;font-size:13px}[role=alert]{border:1.5px solid var(--tag);border-top-width:4px;border-radius:0;background:#fff;color:var(--tag);font-weight:600;padding:12px 14px}.back{display:inline-block;margin-top:18px}.shop{display:flex;align-items:center;gap:14px;margin:0 0 6px}.mark{flex:none;display:grid;place-items:center;width:52px;height:52px;border-radius:12px;background:var(--ink);color:#fff;font:600 26px var(--display)}.eyebrow{margin:0;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}.shop-name{margin:0;font:600 26px/1.15 var(--display);overflow-wrap:anywhere}.via{margin:0 0 22px;padding-bottom:16px;border-bottom:1px solid var(--line);font-size:14px;color:var(--muted)}.items{list-style:none;margin:8px 0;padding:0}.items li{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px dashed var(--line)}.items li span:last-child{white-space:nowrap}@media(min-width:700px){main{padding-top:36px}h1{font-size:34px}.form-grid{grid-template-columns:1fr 1fr}button{width:auto;min-width:16rem}}</style></head><body><div class="stripe" aria-hidden="true"></div><main>${shopHeader(shop)}<h1>${escape(title)}</h1>${body}</main></body></html>`;
export const secure=(reply:{header(name:string,value:string):unknown})=>{
  reply.header('cache-control','no-store');reply.header('referrer-policy','same-origin');
  reply.header('content-security-policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
};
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
  variant_unavailable:tr('An item is out of stock or its price is not up to date. Go back to the chat to review the cart.','Hàng đã hết hoặc giá đã cũ. Quay lại kiểm tra giỏ.'),
  storefront_login_required:tr('This shop requires signing in with an existing shop account.','Cần đăng nhập bằng tài khoản tại shop.'),
  buyer_authorization_denied:tr('The account name or password is not right for this checkout.','Kiểm tra lại tài khoản và mật khẩu.'),
});
export const hostedFailure=(code:string,id?:string)=>page(tr('Checkout needs attention','Kiểm tra lại đơn hàng'),`<p role="alert">${escape(failureText()[code]??tr('This step could not be completed.','Không thể hoàn thành bước này.'))}</p><p class="muted">${tr('No new order is confirmed by this response. (Code: ','Phản hồi này chưa xác nhận đơn mới. (Mã ')}${escape(code)})</p>${id?`<a href="/checkout/${escape(id)}/requirements">${tr('Review requirements or sign in on this checkout','Xem lại yêu cầu hoặc đăng nhập tại shop')}</a>`:''}`);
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
async function ownedCheckout<T>(pool:Pool,request:FastifyRequest,id:string,csrf:string|undefined,work:(db:PoolClient,active:any,policy:CheckoutPolicy)=>Promise<T>){
  await session(pool,request,id);
  const db=await pool.connect();
  try{
    await db.query('BEGIN');const policy=await checkoutPolicy(db,true);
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
const labels=()=>({name:tr('Recipient name','Tên người nhận'),phone:tr('Phone','Điện thoại'),address:tr('Shipping address','Địa chỉ giao hàng'),email:'Email',deliveryNote:tr('Delivery note','Ghi chú giao hàng')});
const bounds={name:[2,100],phone:[7,20],address:[5,300],email:[0,254],deliveryNote:[0,500]} as const;
const fieldMeta={name:{autocomplete:'name',placeholder:'Jane Doe'},phone:{autocomplete:'tel',placeholder:'0901 234 567',type:'tel',inputmode:'tel'},address:{autocomplete:'street-address',placeholder:'Street, ward, district, city',wide:true},email:{autocomplete:'email',placeholder:'you@example.com',type:'email'},deliveryNote:{placeholder:'e.g. call before delivery',wide:true}} as Record<string,{autocomplete?:string;placeholder:string;type?:string;inputmode?:string;wide?:boolean}>;
const tag=(mode:string)=>mode==='required'?`<span class="tag req">${tr('Required','Bắt buộc')}</span>`:`<span class="tag">${tr('Optional','Không bắt buộc')}</span>`;
export const recipientInputs=(policy:CheckoutPolicy,values:Record<string,string>={})=>`<div class="form-grid">`+recipientFields.filter(field=>policy.fields[field]!=='off').map(field=>{
  const meta=fieldMeta[field]!,attrs=`id="recipient_${field}" name="${field}" ${policy.fields[field]==='required'?'required':''} minlength="${bounds[field][0]}" maxlength="${bounds[field][1]}" placeholder="${escape(meta.placeholder)}"${meta.autocomplete?` autocomplete="${meta.autocomplete}"`:''}`;
  return `<div class="field${meta.wide?' wide':''}"><label for="recipient_${field}">${labels()[field]}${tag(policy.fields[field])}</label>`+(field==='deliveryNote'?`<textarea ${attrs} rows="3">${escape(values[field])}</textarea>`:`<input ${attrs} type="${meta.type??'text'}"${meta.inputmode?` inputmode="${meta.inputmode}"`:''} value="${escape(values[field])}">`)+'</div>';
}).join('')+'</div>';
const loginForm=()=>`<div class="form-grid"><div class="field"><label for="buyer">${tr('Existing retailer account','Tài khoản có sẵn tại shop')}</label><input id="buyer" name="buyer" required maxlength="200" autocomplete="username" placeholder="${tr('Account name','Tên tài khoản')}"></div><div class="field"><label for="secret">${tr('Synthetic retailer password','Mật khẩu mô phỏng')}</label><input id="secret" name="secret" type="password" required minlength="32" maxlength="500" autocomplete="current-password" placeholder="${tr('Password','Mật khẩu')}"></div></div>`;
export const loginInputs=loginForm();
export const csrfInput=(csrf:string)=>`<input type="hidden" name="csrf" value="${escape(csrf)}">`;
const recovery=(id:string,active:any,policy:CheckoutPolicy,csrf:string)=>`<p role="status">${tr('Review current checkout requirements (policy ','Kiểm tra yêu cầu hiện tại của shop (bản ')}${policy.revision}${tr('). No payment is collected.','). Không thu tiền.')}</p>`+
  (policy.mode==='storefront_login_required'&&active.is_guest?`<h2>${tr('Storefront login required','Cần đăng nhập tại shop')}</h2><p>${tr('Use your existing retailer account. AI-platform identity does not authorize this checkout.','Dùng tài khoản hiện có tại shop. Tài khoản AI không có quyền xác nhận đơn.')}</p><form class="card" method="post" action="/checkout/${id}/login">${csrfInput(csrf)}${loginForm()}<button>${tr('Sign in on this checkout','Đăng nhập để đặt hàng')}</button></form>`:
    `<form class="card" method="post" action="/checkout/${id}/requirements">${csrfInput(csrf)}${recipientInputs(policy,active.recipient_information)}<button>${tr('Save information and review','Lưu thông tin và xem lại')}</button></form>`);

export function registerHostedCheckout(app:FastifyInstance,pool:Pool){
  buyerLocale(app);
  app.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string'},(_request,body,done)=>{
    const params=new URLSearchParams(String(body));if(new Set(params.keys()).size!==[...params.keys()].length)return done(new Error('invalid_input'));done(null,Object.fromEntries(params));
  });
  app.get('/checkout/continue',async(request,reply)=>{
    const reference=z.object({token:z.string().min(20).max(200)}).strict().parse(request.query).token,csrf=token(),db=await pool.connect();
    let checkout:any,policy:CheckoutPolicy;
    try{
      await db.query('BEGIN');policy=await checkoutPolicy(db,true);
      checkout=(await db.query(`UPDATE checkouts SET preauth_hash=$1 WHERE continuation_hash=$2 AND continuation_redeemed_at IS NULL AND continuation_expires_at>now() AND status='requires_buyer' RETURNING id,buyer_subject,seller_name,cart_id`,[hash(csrf),hash(reference)])).rows[0];
      if(!checkout){
        // A link opened again after it was used: this browser's own session goes on to the checkout (or its placed order).
        const used=(await db.query('SELECT id FROM checkouts WHERE continuation_hash=$1 AND continuation_redeemed_at IS NOT NULL',[hash(reference)])).rows[0];
        await db.query('ROLLBACK');
        if(used&&await session(pool,request,used.id).then(()=>true,()=>false)){secure(reply);return reply.code(303).header('location','/checkout/'+used.id).send();}
        throw new AppError('continuation_invalid',404);
      }
      checkout.items=(await db.query('SELECT items FROM carts WHERE id=$1',[checkout.cart_id])).rows[0]?.items;await db.query('COMMIT');
    }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
    secure(reply);reply.header('set-cookie',`${preName(reference)}=${csrf}; Path=/; Secure; HttpOnly; SameSite=Lax`);
    const hidden=`<input type="hidden" name="token" value="${escape(reference)}">${csrfInput(csrf)}`;
    const guestForm=!checkout.buyer_subject&&policy.mode==='guest_allowed'?`<h2>${tr('Checkout without an account','Đặt hàng không cần tài khoản')}</h2><form class="card" method="post" action="/checkout/guest">${hidden}${recipientInputs(policy)}<button>${tr('Continue to review','Xem lại đơn')}</button></form><div class="divider">${tr('or','hoặc')}</div><h2>${tr('Sign in to the retailer','Đăng nhập tại shop')}</h2>`:`<h2>${tr('Existing retailer login required','Cần đăng nhập bằng tài khoản của shop')}</h2>`;
    return reply.type('text/html').send(page(tr('Continue checkout','Tiếp tục đặt đơn mô phỏng'),`<p>${tr('Use synthetic information only. No payment is collected.','Chỉ dùng thông tin giả lập. Đơn mô phỏng, không thu tiền.')}</p>${itemsSummary(checkout.items)}${guestForm}<form class="card" method="post" action="/checkout/continue">${hidden}${loginForm()}<button class="secondary">${tr('Sign in and continue','Đăng nhập và tiếp tục')}</button></form>`,shopName(checkout)));
  });
  const redeem=async(request:FastifyRequest,reply:any,guest:boolean)=>{
    const base=z.object({token:z.string().min(20).max(200),csrf:z.string().min(20).max(200)});
    const body=(guest?base.extend(RecipientInputSchema.shape):base.extend({buyer:z.string().min(1).max(200),secret:z.string().min(32).max(500)})).strict().parse(request.body) as any;
    const pre=cookie(request,preName(body.token));if(!pre||!equal(pre,body.csrf))throw new AppError('csrf_denied',403);
    const db=await pool.connect();let id:string,raw:string;
    try{
      await db.query('BEGIN');const policy=await checkoutPolicy(db,true);
      const checkout=(await db.query(`SELECT * FROM checkouts WHERE continuation_hash=$1 AND continuation_redeemed_at IS NULL AND continuation_expires_at>now() AND status='requires_buyer' FOR UPDATE`,[hash(body.token)])).rows[0];
      if(!checkout||!equal(checkout.preauth_hash??'',hash(body.csrf)))throw new AppError('continuation_invalid',403);
      let subject:string,information=checkout.recipient_information;
      if(guest){
        if(policy.mode!=='guest_allowed')throw new AppError('storefront_login_required',403);
        if(checkout.buyer_subject)throw new AppError('buyer_authorization_denied',403);
        const {token:_reference,csrf:_csrf,...recipient}=body;information=validateRecipient(policy,recipient);subject='retailer-guest:'+randomUUID();
        await db.query('INSERT INTO buyers(subject,secret_hash,is_guest) VALUES($1,$2,true)',[subject,hash(token())]);
      }else{
        const buyer=(await db.query('SELECT secret_hash FROM buyers WHERE subject=$1 AND NOT is_guest',[body.buyer])).rows[0];
        if(!buyer||(checkout.buyer_subject&&checkout.buyer_subject!==body.buyer)||!equal(buyer.secret_hash,hash(body.secret)))throw new AppError('buyer_authorization_denied',403);subject=body.buyer;
      }
      id=checkout.id;raw=await newSession(db,id,subject);
      await db.query('UPDATE checkouts SET buyer_subject=$2,recipient_information=$3,continuation_redeemed_at=now(),preauth_hash=NULL WHERE id=$1',[id,subject,information]);
      await db.query('COMMIT');
    }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
    secure(reply);return reply.header('set-cookie',sessionCookie(id,raw)).code(303).header('location','/checkout/'+id).send();
  };
  app.post('/checkout/continue',{bodyLimit:16384},(request,reply)=>redeem(request,reply,false));
  app.post('/checkout/guest',{bodyLimit:16384},(request,reply)=>redeem(request,reply,true));
  for(const route of ['/checkout/:id','/checkout/:id/requirements'])app.get(route,async(request,reply)=>{
    const id=z.string().uuid().parse((request.params as {id:string}).id);
    const html=await ownedCheckout(pool,request,id,undefined,async(db,active,policy)=>{
      const csrf=token();let review=route==='/checkout/:id'&&active.status==='requires_buyer';
      if(active.status==='completed'){
        const order=(await db.query('SELECT id FROM orders WHERE checkout_id=$1',[id])).rows[0];return page(tr('Order already placed','Đã đặt đơn mô phỏng'),`<p>${tr('No payment collected.','Chưa thu tiền. Bạn có thể đóng tab này và quay lại ShowMeOut.')}</p><a href="/orders/${order.id}">${tr('Read this order','Xem đơn')}</a>`,shopName(active));
      }
      pending(active);try{identity(policy,active);storedRecipient(policy,active.recipient_information);}catch{review=false;}
      await db.query('UPDATE checkout_sessions SET csrf_hash=$1,reviewed_revision=$2,reviewed_policy_revision=$3 WHERE id=$4',[hash(csrf),review?active.revision:null,review?policy.revision:null,active.session_id]);
      if(!review)return page(tr('Checkout requirements','Yêu cầu đặt hàng'),recovery(id,active,policy,csrf),shopName(active));
      const recipient=storedRecipient(policy,active.recipient_information);
      const items=(await db.query('SELECT items FROM carts WHERE id=$1',[active.cart_id])).rows[0]?.items;
      return page(tr('Review and confirm order','Xem lại và xác nhận đơn'),`<p>${tr('Synthetic order placement only. No payment is collected or processed.','Đơn mô phỏng, không thu tiền.')}</p>${itemsSummary(items)}<p class="total"><span>${tr('Total','Tổng cộng')}</span><strong>${escape(formatMoney(Number(active.total),active.currency,buyerLanguage()))}</strong></p><dl class="ledger recipient-facts">${Object.entries(recipient).map(([name,value])=>`<div><dt>${escape(labels()[name as keyof ReturnType<typeof labels>])}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl><p class="muted">${tr('Policy revision ','Phiên bản chính sách ')}${policy.revision}</p>${policySummary((await sellerStorePolicies(db,active.seller_id)).policies,shopName(active))}<form method="post" action="/checkout/${id}/confirm">${csrfInput(csrf)}<button>${tr('Confirm order','Xác nhận đơn mô phỏng')}</button></form><a class="back" href="/checkout/${id}/requirements">${tr('Change recipient information','Đổi thông tin người nhận')}</a>`,shopName(active));
    });secure(reply);return reply.type('text/html').send(html);
  });
  app.post('/checkout/:id/requirements',{bodyLimit:16384},async(request,reply)=>{
    const id=z.string().uuid().parse((request.params as {id:string}).id),body=RecipientInputSchema.extend({csrf:z.string().min(20).max(200)}).strict().parse(request.body);
    await ownedCheckout(pool,request,id,body.csrf,async(db,active,policy)=>{
      pending(active);identity(policy,active);const {csrf:_csrf,...values}=body,information=validateRecipient(policy,values);
      await db.query('UPDATE checkouts SET recipient_information=$2,revision=revision+1,updated_at=now() WHERE id=$1',[id,information]);
      await db.query('UPDATE checkout_sessions SET reviewed_revision=NULL,reviewed_policy_revision=NULL WHERE checkout_id=$1',[id]);
    });secure(reply);return reply.code(303).header('location','/checkout/'+id).send();
  });
  app.post('/checkout/:id/login',{bodyLimit:16384},async(request,reply)=>{
    const id=z.string().uuid().parse((request.params as {id:string}).id),body=z.object({csrf:z.string().min(20).max(200),buyer:z.string().min(1).max(200),secret:z.string().min(32).max(500)}).strict().parse(request.body);
    const raw=await ownedCheckout(pool,request,id,body.csrf,async(db,active)=>{
      pending(active);if(!active.is_guest)throw new AppError('buyer_already_bound',409);
      const buyer=(await db.query('SELECT secret_hash FROM buyers WHERE subject=$1 AND NOT is_guest',[body.buyer])).rows[0];
      if(!buyer||!equal(buyer.secret_hash,hash(body.secret)))throw new AppError('buyer_authorization_denied',403);
      await db.query('UPDATE checkouts SET buyer_subject=$2,revision=revision+1,updated_at=now() WHERE id=$1',[id,body.buyer]);
      return newSession(db,id,body.buyer);
    });secure(reply);return reply.header('set-cookie',sessionCookie(id,raw)).code(303).header('location','/checkout/'+id).send();
  });
  app.post('/checkout/:id/confirm',{bodyLimit:16384},async(request,reply)=>{
    const id=z.string().uuid().parse((request.params as {id:string}).id),body=z.object({csrf:z.string().min(20).max(200)}).strict().parse(request.body);
    const orderId=await ownedCheckout(pool,request,id,body.csrf,async(db,active,policy)=>{
      if(!['requires_buyer','completed'].includes(active.status))throw new AppError('checkout_not_active',409);
      let order=(await db.query('SELECT * FROM orders WHERE checkout_id=$1',[id])).rows[0];
      if(!order){
        pending(active);identity(policy,active);
        if(Number(active.reviewed_policy_revision)!==policy.revision)throw new AppError('checkout_policy_changed',409);
        if(active.reviewed_revision!==active.revision)throw new AppError('buyer_review_required',409);
        storedRecipient(policy,active.recipient_information);
        const cart=(await db.query('SELECT items,subtotal FROM carts WHERE id=$1',[active.cart_id])).rows[0],priced=await priceLines(db,cart.items);
        if('error' in priced)throw new AppError(priced.error,409);if(priced.subtotal!==Number(cart.subtotal))throw new AppError('price_changed',409);
        order=(await db.query("INSERT INTO orders(checkout_id,owner_key,status,currency,total) VALUES($1,$2,'placed',$3,$4) RETURNING *",[id,active.owner_key,active.currency,active.total])).rows[0];
        await db.query("UPDATE checkouts SET status='completed',revision=revision+1,updated_at=now() WHERE id=$1",[id]);
      }return order.id;
    });secure(reply);return reply.code(303).header('location','/orders/'+orderId).send();
  });
  app.get('/orders/:id',async(request,reply)=>{
    const id=z.string().uuid().parse((request.params as {id:string}).id),orderCheckout=(await pool.query('SELECT checkout_id FROM orders WHERE id=$1',[id])).rows[0]?.checkout_id;
    if(!orderCheckout)throw new AppError('order_not_found',404);const active=await session(pool,request,orderCheckout);
    const order=(await pool.query('SELECT o.*,c.seller_name FROM orders o JOIN checkouts c ON c.id=o.checkout_id WHERE o.id=$1 AND c.buyer_subject=$2',[id,active.subject])).rows[0];
    if(!order)throw new AppError('order_not_found',404);secure(reply);return reply.type('text/html').send(page(tr('Order placed','Đã đặt đơn mô phỏng'),`<p>${tr('Synthetic order placed. No payment was collected or processed. You can close this tab and return to ShowMeOut.','Đã đặt đơn mô phỏng. Chưa thu tiền. Bạn có thể đóng tab này và quay lại ShowMeOut.')}</p><dl class="ledger"><div><dt>${tr('Order','Mã đơn')}</dt><dd class="mono">${escape(order.id)}</dd></div><div><dt>${tr('Status','Trạng thái')}</dt><dd><span class="stamp">${order.status==='placed'?tr('placed','Đã đặt'):escape(order.status)}</span></dd></div></dl>`,shopName(order)));
  });
  for(const name of ['privacy','terms'])app.get('/policies/'+name,async(_request,reply)=>{secure(reply);return reply.type('text/html').send(page('Synthetic demo '+name,'<p>This demonstration stores synthetic carts and orders. No payment is collected. Use test credentials only.</p>'));});
}
