import {randomBytes} from 'node:crypto';
import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {buyerLanguage,buyerLocale,formatMoney,tr} from '../../packages/contracts/buyer-locale.ts';
import {provinceSelect,wardSelect,wardsOf,checkoutScript,placePickerStyle} from '../../packages/contracts/place-picker.ts';
import {quote,type Quote} from '../../packages/contracts/shop-checkout.ts';
import {placeOf,placeText,type Place} from '../../packages/contracts/vn-places.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {photoNameOf} from '../../packages/contracts/retailer-fixture.ts';
import {productPhotos} from '../../packages/contracts/product-photos.ts';
import {photosOf,repriceCheckout,type SaleGate} from './commerce.ts';
import type {CodOrders,Row} from './cod-orders.ts';
import {hash,same,transaction,type EmailCodeResult} from './email-codes.ts';
import {codeMail} from './order-mail.ts';
import {lostOrderPage,maskedEmail,orderPage,policyList,viaShowMeOut} from './order-pages.ts';
import {buyerScript,csrfInput,escape,page,plainTitle,secure} from './page.ts';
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
type Group={checkout:Row;cart:Row;settings?:ActiveSettings;quote?:Quote;order?:Row;problem?:string;photos?:Map<string,string>};

const style=`<style>${placePickerStyle}
.picker ul{padding:6px;border:0;border-radius:18px;box-shadow:0 0 0 1px var(--line),0 20px 48px #0a4a4438;overscroll-behavior:contain}.picker li{border-radius:12px;font-weight:600}.picker li[aria-selected=true]{background:var(--butter)}.picker li.none{color:var(--muted)}@media(hover:hover){.picker li[role=option]:hover{background:var(--soft)}}
.checkout{display:grid;gap:18px}.checkout>*{min-width:0;margin:0}
/* Labels sit inside their boxes: the whole form fits one screen. */
.slim .form-grid{gap:12px}.slim .field{position:relative}.slim .field>label{position:absolute;z-index:1;left:16px;right:16px;top:8px;margin:0;font-size:12.5px;line-height:18px;color:var(--muted);pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.slim .field input,.slim .field select{height:60px;padding:25px 15px 7px}.slim textarea{padding:28px 15px 8px;min-height:78px}.slim .field:focus-within>label{color:var(--link)}
.slim>.muted{margin:12px 2px 0}.submit{display:flex;align-items:center;gap:16px;margin:16px 0 0}.submit button{margin:0}.submit p{margin:0;line-height:1.3}.submit small{display:block;font-size:13px;color:var(--muted)}.submit strong{font-size:22px;letter-spacing:-.03em}
.bag{background:#fff;border-radius:24px;padding:16px;box-shadow:0 1px 0 #0a4a4414,0 18px 44px #0a4a441f}.bag-top{display:flex;align-items:center;gap:12px;min-height:44px;margin:0;list-style:none}.bag-top::-webkit-details-marker{display:none}.bag-top h2{flex:1;margin:0;font-size:19px}.bag-top>span{font-size:14px;font-weight:700;color:var(--muted);white-space:nowrap;text-align:right}.bag-top b{display:block;font-size:17px;font-weight:800;line-height:1.2;color:var(--ink)}
.stack{display:flex}.stack i{background:#d5efe2;color:var(--link)}.stack .shot svg{width:19px;height:19px}.stack img,.stack i{width:38px;height:38px;border-radius:11px;object-fit:cover;box-shadow:0 0 0 2.5px #fff}.stack>*+*{margin-left:-13px}
.group{border-radius:18px;padding:12px 14px 4px;margin:12px 0 0;background:var(--tone);scroll-margin-top:16px}.tone-0{--tone:#e1f6eb;--deep:#0d7a5f}.tone-1{--tone:#ffebdf;--deep:#b8431f}.tone-2{--tone:#e2f0fd;--deep:#22609c}.tone-3{--tone:#fff3cf;--deep:#8a5a00}
.group-head{display:flex;gap:10px;align-items:center}.group-head h2{margin:0;font-size:16px;min-width:0;overflow-wrap:anywhere}.group-head img,.group-head i{flex:none;width:30px;height:30px;border-radius:10px}.group-head img{object-fit:contain;background:#fff}.group-head i{display:grid;place-items:center;background:var(--deep);color:#fff;font-size:15px;font-style:normal;font-weight:800;line-height:1}.group [role=alert]{margin:10px 0 0;background:#fff;font-size:14.5px}
.lines{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:8px}.lines li{display:grid;grid-template-columns:54px minmax(0,1fr) auto;align-items:center;gap:12px;font-size:15px;line-height:1.35;font-weight:700;overflow-wrap:anywhere}.lines small{color:var(--muted);font-size:13.5px;font-weight:600}.lines li>span:last-child{white-space:nowrap}.shot{display:grid;place-items:center;width:54px;height:54px;border-radius:14px;object-fit:cover;background:#fff;color:var(--deep,var(--link))}.shot svg{width:26px;height:26px}
/* Every shop's figures stand in the same equal columns, so they line up from shop to shop. */
.sums{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:12px 0 0;padding:10px 0;border-radius:14px;background:#ffffffc2}.sums:has(>:nth-child(4)){grid-template-columns:repeat(2,minmax(0,1fr));row-gap:8px}.sums div{padding:0 10px;text-align:center}.sums div+div{border-left:1.5px solid var(--tone)}.sums dt{font-size:12.5px;line-height:1.35;color:var(--muted)}.sums dd{margin:2px 0 0;font-size:14.5px;line-height:1.3;font-weight:700;overflow-wrap:anywhere}.sums:has([data-none]){grid-template-columns:1fr 1.45fr 1fr}.sums [data-none]{font-size:12.5px;line-height:19px;font-weight:600}.sums [data-total]{font-size:16px;font-weight:800;color:var(--deep);white-space:nowrap}
.tools{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:2px}.tools button,.tools summary{display:flex;align-items:center;justify-content:center;width:100%;min-width:0;min-height:44px;margin:0;padding:4px;border-radius:12px;background:none!important;box-shadow:none!important;color:var(--deep);font-size:14px;line-height:1.25;font-weight:700;text-align:center;cursor:pointer;list-style:none}.tools summary::-webkit-details-marker,.tools summary::after{display:none!important}.tools button:hover,.tools summary:hover{text-decoration:underline;text-underline-offset:3px}.tools details{margin:0;border-radius:14px;background:none}.tools details[open]{grid-column:1/-1;background:#ffffffc2;margin-bottom:8px}.tools .policy-fact{padding-inline:14px}.tools .policy-fact h3{color:var(--deep)}
.edit{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px 12px;align-items:center;padding:2px 14px 0}.edit label{margin:0;overflow-wrap:anywhere}.edit>button{grid-column:1/-1;justify-self:start;width:auto;padding:8px 20px;background:var(--deep)!important;color:#fff;border-radius:99px}.tools .edit+.muted{margin:8px 14px 12px}.count{display:inline-flex;align-items:center;border-radius:99px;background:#fff;box-shadow:inset 0 0 0 1.5px var(--line)}.count button{width:42px;font-size:21px;text-decoration:none!important}.count input,.edit>input{width:58px;min-height:44px;padding:4px;text-align:center;font-weight:800;appearance:textfield;-moz-appearance:textfield}.count input{width:40px;border:0;background:none!important}.count input::-webkit-inner-spin-button{appearance:none;margin:0}.edit .wrong{grid-column:1/-1;margin:0}
.grand{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:12px 0 0;padding:14px 18px;border-radius:18px;background:var(--pine);color:#fff;line-height:1.3}.grand span{font-size:14px;font-weight:700}.grand strong{font-size:25px;letter-spacing:-.03em;color:var(--mango);white-space:nowrap}
.side{display:grid;gap:18px;align-content:start}.slip,.confirm{border-radius:24px;padding:18px 20px;margin:0;box-shadow:0 18px 44px #0a4a441f}.slip{background:#fff}.slip h2{margin:0;font-size:19px}.slip-top{display:flex;align-items:center;justify-content:space-between}.change{display:inline-flex;align-items:center;min-height:44px;font-size:15px}.slip .recipient-facts{margin:4px 0 0;padding:10px 16px}.slip .recipient-facts div{padding:3px 0}
.confirm{background:linear-gradient(160deg,#ffd473,var(--mango) 60%)}.confirm form>p:first-of-type{margin-top:0}.confirm [role=alert]{background:#fff}.confirm button{width:100%}.confirm .muted{color:#5b3f00;font-weight:600;text-align:center;margin:12px 0 0}.confirm .plain{min-height:44px;margin:2px 0 -6px;padding:6px;background:none;box-shadow:none;color:var(--pine);font-size:15px;text-decoration:underline;text-underline-offset:3px}.confirm .plain:hover{background:none;box-shadow:none}.proven{display:flex;gap:10px;align-items:center;font-weight:800;color:#0d5a3c}
/* Six real boxes that show what one ordinary field holds. Digits are centred by the box, whatever the font. Without the script the field shows itself. */
.cells{position:relative}.cells input{height:62px;text-align:center;font-size:24px;font-weight:800;border:0}.cells.live{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}.cells.live input{position:absolute;inset:0;z-index:1;width:100%;height:100%;opacity:0;cursor:text}.cells b{display:grid;place-items:center;height:62px;border-radius:15px;background:#fff;box-shadow:inset 0 0 0 2px #fff;color:var(--ink);font-size:28px;font-weight:800;line-height:1;transition:box-shadow 140ms ease,transform 160ms var(--ease)}.cells b.has{box-shadow:inset 0 0 0 2px var(--pine)}.cells b.now{box-shadow:inset 0 0 0 2.5px var(--cta),0 0 0 4px #cf3a1a33}.cells b.now:empty::after{content:"";width:2.5px;height:26px;border-radius:2px;background:var(--cta);animation:caret 1.1s steps(1) infinite}@keyframes caret{50%{opacity:0}}.cells b.pop{animation:digit 260ms var(--ease)}@keyframes digit{40%{transform:translateY(-5px) scale(1.06)}}.cells.bad{animation:shake 380ms ease}@keyframes shake{20%,60%{transform:translateX(-6px)}40%,80%{transform:translateX(6px)}}.cells.bad b:not(.now){box-shadow:inset 0 0 0 2px var(--coral);background:#fff7f4}.confirm .wrong{padding:8px 12px;border-radius:12px;background:#fff}
@media(max-width:699px){.bag-top{gap:9px}.bag-top h2{font-size:16px;letter-spacing:-.03em}.bag-top .stack>*{width:32px;height:32px}.bag-top .stack>*+*{margin-left:-15px}.sums:not(:has([data-none],>:nth-child(4))){grid-template-columns:1fr 1fr 1.2fr}.sums div{padding:0 4px}.sums [data-total]{font-size:15px;letter-spacing:-.03em}}@media(max-width:359px){.cells.live{gap:5px}.sums dd,.sums [data-total]{font-size:12.5px;letter-spacing:-.04em}.sums [data-none]{font-size:12px}}
/* The order is placed: one drawn tick, and a ticket for each shop. */
.won{display:block;width:104px;height:104px;margin:14px auto -4px;animation:pop 420ms var(--ease) backwards}.won .leaf{fill:var(--mango)}.won .disc{fill:#fff}.won .tick{fill:none;stroke:#137a52;stroke-width:8;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:62;animation:tick 420ms 260ms var(--ease) backwards}@keyframes pop{from{opacity:0;transform:scale(.88)}}@keyframes tick{from{stroke-dashoffset:62}}.front:has(.won){padding-bottom:64px}.front:has(.won) :is(h1,.lead){text-align:center}.front:has(.won) .lead{max-width:36rem;margin-inline:auto}
.tickets{display:grid;gap:16px}.ticket{display:grid;grid-template-rows:1fr auto;overflow:hidden;border-radius:24px;background:#fff;box-shadow:0 18px 44px #0a4a441f}.ticket>div{padding:18px 20px;background:var(--tone)}.ticket .group-head{margin:0 0 12px}.ticket .stamp{margin-left:auto;background:#fff;white-space:nowrap}.ticket dl{display:grid;grid-template-columns:1fr auto;gap:2px 16px;margin:0;padding:16px 20px 4px;border-top:2px dashed var(--line)}.ticket dt{color:var(--muted);font-size:13.5px}.ticket dd{margin:0;font-size:19px;font-weight:800;grid-row:2}.ticket dd+dt+dd,.ticket dt+dd+dt{text-align:right}.ticket dd:last-child{color:var(--deep)}.ticket a{display:flex;align-items:center;justify-content:center;min-height:50px;margin:12px 20px 18px;border-radius:99px;background:var(--deep);color:#fff;text-decoration:none;transition:transform 160ms var(--ease)}.ticket a:active{transform:scale(.97)}
.jump{display:flex;flex-wrap:wrap;gap:7px;margin-top:9px}.jump a{padding:4px 13px;border-radius:99px;background:#fff;color:#8d1f10;font-size:14px;text-decoration:none}
@media(min-width:960px){.wide .tickets{grid-template-columns:repeat(auto-fit,minmax(20rem,1fr))}.checkout{grid-template-columns:minmax(0,1fr) 27rem;gap:22px;align-items:start}.checkout>.first{grid-column:1;grid-row:1}.checkout>.second{grid-column:2;grid-row:1}.checkout.review{grid-template-columns:minmax(0,1fr) 25rem}.bag>summary{pointer-events:none}.bag::details-content{content-visibility:visible;height:auto}.bag .stack,.bag-top b{display:none}.slim.card{padding:24px}}
@media(max-width:959px){.slim .submit{position:sticky;bottom:0;z-index:5;margin:14px -20px -20px;padding:12px 20px calc(12px + env(safe-area-inset-bottom));background:#fffffff2;border-radius:0 0 24px 24px;box-shadow:0 -10px 24px #0a4a4414}.slim .submit button{flex:1;min-width:0}.bag[open]>summary .stack,.bag[open]>summary b{display:none}.bag:is(details)>summary::after{content:"";flex:none;width:9px;height:9px;margin:-4px 6px 0 2px;border:solid var(--link);border-width:0 2.5px 2.5px 0;transform:rotate(45deg);transition:transform 200ms var(--ease)}.bag[open]>summary::after{transform:rotate(225deg);margin-top:4px}.bag>summary{cursor:pointer}}
@media(min-width:960px){.slim .submit p{display:none}}
/* The parts arrive one after another, and a photograph comes closer under the pointer. */
@media(prefers-reduced-motion:no-preference){.checkout>*,.side>*,.ticket{animation:rise 520ms var(--ease) backwards}.checkout>.second,.side>:nth-child(2),.ticket:nth-child(2){animation-delay:90ms}.ticket:nth-child(n+3){animation-delay:180ms}@keyframes rise{from{opacity:0;transform:translateY(18px)}}.shot{transition:transform 260ms var(--ease)}}
@media(prefers-reduced-motion:no-preference) and (hover:hover){.lines li:hover .shot{transform:scale(1.12) rotate(-3deg)}}
@media(prefers-reduced-motion:reduce){.cells.bad,.cells b.pop{animation:none}.won,.won .tick,.cells b.now:empty::after{animation:none}}</style>`;
const parcel='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/></svg>';
const won='<svg class="won" viewBox="0 0 104 104" aria-hidden="true"><g class="leaf"><rect x="10" y="10" width="84" height="84" rx="22"/><rect x="10" y="10" width="84" height="84" rx="22" transform="rotate(45 52 52)"/></g><circle class="disc" cx="52" cy="52" r="33"/><path class="tick" d="M37 53 47.5 63.5 68 43"/></svg>';
const row=(label:string,value:string,attr='')=>`<div><dt>${label}</dt><dd${attr}>${value}</dd></div>`;

export function registerCodCheckout(app:FastifyInstance,pool:Pool,orders:CodOrders,gate:SaleGate){
  buyerLocale(app);
  app.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string'},(_request,body,done)=>{
    const params=new URLSearchParams(String(body));if(new Set(params.keys()).size!==[...params.keys()].length)return done(new Error('invalid_input'));done(null,Object.fromEntries(params));
  });
  // Pages name this script by its content, so that a browser never runs an old one on a new page.
  app.get('/assets/checkout.js',async(_request,reply)=>reply.type('text/javascript').header('cache-control','public, max-age=300').header('x-content-type-options','nosniff').send(checkoutScript));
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

  // Only pictures that ship with ShowMeOut are shown, from this origin: the buyer's browser is never sent to somebody else's server.
  const shotOf=(group:Group,line:Row)=>{const name=photoNameOf(group.photos?.get(line.variantId)??'');return name&&productPhotos.has(name)?`<img class="shot" src="/assets/photos/${name}" alt="" width="54" height="54">`:`<i class="shot">${parcel}</i>`};
  const dressed=async(groups:Group[])=>{const photos=await photosOf(pool,groups.flatMap(group=>group.cart.items.map((line:Row)=>line.variantId as string)));return groups.map(group=>({...group,photos}))};
  const linesOf=(group:Group)=>`<ul class="lines">${group.cart.items.map((line:Row)=>`<li>${shotOf(group,line)}<span>${escape(plainTitle(line.title,group.checkout.seller_name))}<br><small>${line.quantity} × ${money(Number(line.unitPrice))}</small></span><span>${money(line.quantity*Number(line.unitPrice))}</span></li>`).join('')}</ul>`;
  const headOf=(group:Group,more='')=>`<div class="group-head">${group.settings?.hasLogo?`<img src="/assets/shop-logo/${escape(group.checkout.seller_id)}" alt="">`:`<i aria-hidden="true">${escape([...String(group.checkout.seller_name).trim()][0]?.toUpperCase()??'S')}</i>`}<h2>${escape(group.checkout.seller_name)}</h2>${more}</div>`;
  const ticket=(group:Group,index:number)=>`<section class="ticket tone-${index%4}" aria-label="${escape(group.checkout.seller_name)}"><div>${headOf(group,`<span class="stamp">${tr('Ordered','Đã đặt')}</span>`)}${linesOf(group)}</div><footer><dl><dt>${tr('Order','Mã đơn')}</dt><dd>${escape(group.order!.code)}</dd><dt>${tr('Pay on delivery','Trả khi nhận hàng')}</dt><dd>${money(group.order!.cod)}</dd></dl><a href="/orders/${escape(group.order!.id)}">${tr('View this order','Xem đơn này')}</a></footer></section>`;
  const groupCard=(group:Group,id:string,csrf:string,index:number)=>{
    const {checkout,cart,settings,order}=group,fee=group.quote?.covered?group.quote:undefined,unknown=tr('choose an address','chọn địa chỉ để xem');
    if(order)return `<div class="group tone-${index%4}" style="padding-bottom:12px">${headOf(group,`<span class="stamp" style="margin-left:auto">${tr('Ordered','Đã đặt')}</span>`)}<p style="margin:8px 0 0">${tr('Order','Mã đơn')} <strong>${escape(order.code)}</strong>, ${tr('pay on delivery','trả khi nhận hàng')} <strong>${money(order.cod)}</strong>. <a href="/orders/${escape(order.id)}">${tr('View this order','Xem đơn này')}</a></p></div>`;
    const form=(action:string,body:string)=>`<form method="post" action="/checkout/${id}/${action}">${csrfInput(csrf)}<input type="hidden" name="checkout" value="${checkout.id}">${body}</form>`;
    return `<section class="group tone-${index%4}" id="group-${checkout.id}" aria-label="${escape(checkout.seller_name)}">${headOf(group)}${group.problem?`<p role="alert">${problemText()[group.problem]??escape(group.problem)}</p>`:''}${linesOf(group)}`+
      `<p class="wrong" data-reach ${group.quote&&!group.quote.covered&&!group.problem?'':'hidden'}>${problemText().not_covered}</p>`+
      `<dl class="sums">${row(tr('Goods','Tiền hàng'),money(Number(cart.subtotal)))}${Number(cart.discount)?row(tr('Discount','Giảm giá'),'−'+money(Number(cart.discount))):''}${row(tr('Delivery','Phí giao'),fee?feeText(fee):unknown,` data-fee${fee?'':' data-none'} data-empty="${unknown}"`)}${row(tr('Pay on delivery','Trả khi nhận'),fee?money(Number(cart.total)+fee.fee):'–',' data-total data-empty="–"')}</dl>`+
      `<div class="tools">${settings?policyList(settings.settings.policies,{name:checkout.seller_name,...settings.settings.profile},tr('Shop terms','Chính sách')):'<span></span>'}`+
      `<details><summary>${tr('Change quantities','Sửa số lượng')}</summary>${form('items',`<div class="edit">${cart.items.map((line:Row,at:number)=>`<label for="q-${checkout.id}-${at}">${escape(plainTitle(line.title,checkout.seller_name))}</label><input id="q-${checkout.id}-${at}" name="q_${at}" type="number" min="0" max="20" required value="${line.quantity}" data-count data-wrong="${tr('Type a number from 0 to 20.','Nhập số từ 0 đến 20.')}">`).join('')}<button>${tr('Update','Cập nhật')}</button></div><p class="muted">${tr('0 removes an item.','Nhập 0 để bỏ món.')}</p>`)}</details>${form('drop',`<button>${tr('Leave this shop out','Bỏ shop này')}</button>`)}</div></section>`;
  };
  const feeText=(fee:Extract<Quote,{covered:true}>)=>fee.free&&fee.before?tr(`Free (instead of ${money(fee.before)})`,`Miễn phí (thay vì ${money(fee.before)})`):fee.fee?money(fee.fee):tr('Free','Miễn phí');
  const sumOf=(groups:Group[])=>groups.filter(group=>!group.order).reduce((sum,group)=>sum+(group.quote?.covered?Number(group.cart.total)+group.quote.fee:0),0);
  const steps=(now:number)=>`<ol class="steps">${[tr('Delivery','Nhận hàng'),tr('Check and order','Kiểm tra và đặt'),tr('Done','Xong')].map((name,index)=>`<li${index===now?' aria-current="step"':index<now?' class="past"':''}><i aria-hidden="true">${index<now||now===2?'✓':index+1}</i>${name}</li>`).join('')}</ol>`;
  const grand=(groups:Group[])=>{const open=groups.filter(group=>!group.order);return open.length>1?`<p class="grand"><span>${tr(`${open.length} shops, each delivers and collects its own part`,`${open.length} shop, mỗi shop tự giao và thu tiền riêng`)}</span><strong data-grand data-empty="–">${sumOf(groups)?money(sumOf(groups)):'–'}</strong></p>`:''};
  const stackOf=(groups:Group[])=>groups.flatMap(group=>group.cart.items.map((line:Row)=>shotOf(group,line))).slice(0,3).join('');
  const piecesOf=(groups:Group[])=>{const count=groups.reduce((sum,group)=>sum+group.cart.items.reduce((all:number,line:Row)=>all+line.quantity,0),0);return tr(count===1?'1 item':`${count} items`,`${count} sản phẩm`)};
  function detailsPage(id:string,csrf:string,groups:Group[],values:Values,errors:Partial<Record<keyof Values,string>>={}){
    const field=(name:keyof Values,label:string,control:string,wide=false)=>`<div class="field${wide?' wide':''}"><label for="${name}">${label}</label>${control}${errors[name]?`<p class="wrong" id="${name}-wrong">${errors[name]}</p>`:''}</div>`;
    const bad=(name:keyof Values)=>errors[name]?` aria-invalid="true" aria-describedby="${name}-wrong"`:'';
    const input=(name:keyof Values,more:string)=>`<input id="${name}" name="${name}" value="${escape(values[name])}" ${more}${bad(name)}>`;
    const open=groups.filter(group=>!group.order),goods=open.reduce((sum,group)=>sum+Number(group.cart.total),0),known=sumOf(groups),look=groups.some(group=>group.problem),marked=Object.keys(errors) as (keyof Values)[];
    const names:Record<keyof Values,string>={name:tr('Recipient name','Tên người nhận'),phone:tr('Phone','Điện thoại'),email:'Email',province:tr('Province or city','Tỉnh/thành'),ward:tr('Ward or commune','Phường/xã'),street:tr('House number and street','Số nhà, tên đường'),deliveryNote:tr('Note for the shop (optional)','Ghi chú cho shop (không bắt buộc)')};
    // What the script says about a field before anything is sent. The answer that counts is the server's, in the same words.
    const all=errorsOf({deliveryNote:'x'.repeat(501)}),says=(name:keyof Values)=>` data-wrong="${all[name]??tr('Choose a province or city.','Chọn tỉnh/thành.')}"`;
    const bag=`<details class="bag second" id="bought"${look?' open':''}><summary class="bag-top"><span class="stack" aria-hidden="true">${stackOf(open)}</span><h2>${tr('Your order','Đơn hàng của bạn')}</h2><span>${piecesOf(open)}</span></summary>${groups.map((group,index)=>groupCard(group,id,csrf,index)).join('')}${grand(groups)}</details>`;
    return page(tr('Where should it go?','Thông tin nhận hàng'),style+(marked.length?`<div role="alert">${tr('Some details are missing or wrong. Check the marked fields.','Có thông tin còn thiếu hoặc chưa đúng. Xem các ô được đánh dấu.')}<div class="jump">${marked.map(name=>`<a href="#${name}" data-jump="${name}">${names[name]}</a>`).join('')}</div></div>`:'')+
      `<div class="checkout">${bag}<form class="card first slim" method="post" action="/checkout/${id}/details" data-quote="/checkout/${id}/quote" novalidate>${csrfInput(csrf)}<div class="form-grid">`+
      field('name',names.name,input('name','required maxlength="100" autocomplete="name" pattern="[^]*\\S[^]*\\S[^]*"'+says('name')))+field('phone',names.phone,input('phone','required type="tel" inputmode="tel" maxlength="20" autocomplete="tel" placeholder="0901 234 567" pattern="(?=(\\D*\\d){9})\\+?[0-9 .\\(\\)\\-]{7,20}"'+says('phone')))+
      field('email',names.email,input('email','required type="email" maxlength="254" autocomplete="email" placeholder="ban@example.com" pattern="[^@\\s]+@[^@\\s]+\\.[^@\\s]+"'+says('email')),true)+
      field('province',names.province,provinceSelect('province',values.province,tr('Choose a province','Chọn tỉnh/thành'),'required'+says('province')))+
      field('ward',names.ward,wardSelect('ward',values.province,values.ward,tr('Choose a ward','Chọn phường/xã'),'required'+says('ward')+bad('ward')))+
      `<div class="field wide" data-no-script><button class="secondary" name="intent" value="province">${tr('Show the wards of this province','Hiện phường/xã của tỉnh này')}</button></div>`+
      field('street',names.street,input('street','required maxlength="200" autocomplete="address-line1" pattern=".{3,}"'+says('street')),true)+
      field('deliveryNote',names.deliveryNote,`<textarea id="deliveryNote" name="deliveryNote" rows="2" maxlength="500"${says('deliveryNote')}${bad('deliveryNote')}>${escape(values.deliveryNote)}</textarea>`,true)+
      `</div><p class="muted">${tr('This email gets a code, then every update on your orders. Shops only see what they need to deliver.','Email này nhận mã xác thực và mọi cập nhật về đơn. Shop chỉ thấy thông tin cần để giao hàng.')}</p>`+
      `<div class="submit"><p><small data-sum-note data-empty="${tr('Before delivery','Chưa gồm phí giao')}" data-full="${tr('With delivery','Đã gồm phí giao')}">${known?tr('With delivery','Đã gồm phí giao'):tr('Before delivery','Chưa gồm phí giao')}</small><strong data-grand data-empty="${money(goods)}">${money(known||goods)}</strong></p><button>${tr('Continue','Tiếp tục')}</button></div></form></div>${buyerScript}`,'ShowMeOut',viaShowMeOut(),
      {wide:true,card:false,bar:steps(0),lead:tr('No account needed. You pay when the goods arrive.','Không cần tài khoản. Bạn trả tiền khi nhận hàng.')});
  }
  const valuesOf=(recipient:Recipient|null):Values=>recipient?{name:recipient.name,phone:recipient.phone,email:recipient.email,province:recipient.province.code,ward:recipient.ward.code,street:recipient.street,deliveryNote:recipient.deliveryNote}:{};
  async function reviewPage(id:string,csrf:string,purchase:Row,groups:Group[],code?:string){
    const recipient=recipientOf(purchase)!,open=groups.filter(group=>!group.order),ready=open.filter(group=>group.quote?.covered&&group.settings),done=groups.length>0&&!open.length;
    const waiting=!verified(purchase)&&await orders.codes.waiting(pool,'purchase:'+purchase.id,recipient.email),notice=codeNotice(code),asking=ready.length>0&&!verified(purchase);
    if(done)return page(groups.length>1?tr('Your orders are placed','Đã đặt các đơn hàng'):tr('Your order is placed','Đã đặt hàng'),style+`<div class="tickets">${groups.map(ticket).join('')}</div>`,'ShowMeOut',viaShowMeOut(),
      {wide:groups.length>1,card:false,bar:steps(2),mark:won,lead:`<span role="status">${tr('Each shop checks its stock and answers by email to ','Mỗi shop sẽ kiểm tra hàng và trả lời qua email ')}<strong>${escape(maskedEmail(recipient.email))}</strong>. ${tr('You can close this page.','Bạn có thể đóng trang này.')}</span>`});
    const failed=open.some(group=>purchase.results[group.checkout.id]),some=groups.some(group=>group.order),wrong=code==='wrong'||code==='expired';
    return page(tr('Check and order','Kiểm tra và đặt hàng'),style+(notice&&!asking?`<p role="alert">${notice}</p>`:'')+(failed?`<p role="alert">${some?tr('Some orders are placed. The rest need another look.','Một số đơn đã đặt xong. Phần còn lại cần bạn xem lại.'):tr('Nothing is ordered yet. Look at the marked shops.','Chưa đặt đơn nào. Xem lại các shop được đánh dấu.')}</p>`:'')+
      `<div class="checkout review"><details class="bag first"${open.some(group=>group.problem||!group.quote?.covered)?' open':''}><summary class="bag-top"><span class="stack" aria-hidden="true">${stackOf(open)}</span><h2>${tr('Your order','Đơn hàng của bạn')}</h2><span>${piecesOf(open)}<b>${money(sumOf(groups))}</b></span></summary>${groups.map((group,index)=>groupCard(group,id,csrf,index)).join('')}${grand(groups)}</details><div class="side second">`+
      `<section class="slip"><div class="slip-top"><h2>${tr('Deliver to','Giao đến')}</h2><a class="change" href="/checkout/${id}?edit=1">${tr('Change these details','Sửa thông tin')}</a></div><dl class="ledger recipient-facts">${row(tr('Recipient','Người nhận'),escape(recipient.name))}${row(tr('Phone','Điện thoại'),escape(recipient.phone))}${row('Email',escape(recipient.email))}${row(tr('Address','Địa chỉ'),escape(recipient.address))}${recipient.deliveryNote?row(tr('Note','Ghi chú'),escape(recipient.deliveryNote)):''}</dl></section>`+
      (ready.length?`<div class="confirm">${notice&&asking?`<p role="alert" id="code-notice">${notice}</p>`:''}<form method="post" action="/checkout/${id}/place">${csrfInput(csrf)}${open.map(group=>`<input type="hidden" name="seen_${group.checkout.id}" value="${seen(group,recipient)}">`).join('')}`+
        (verified(purchase)?`<p class="proven"><svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 11.5 9 16 17.5 7"/></svg>${tr('Your email is confirmed.','Email của bạn đã được xác thực.')}</p>`:`<p>${waiting?tr(`A 6-digit code was sent to <strong>${escape(maskedEmail(recipient.email))}</strong>. It works for 5 minutes.`,`Mã 6 số đã gửi tới <strong>${escape(maskedEmail(recipient.email))}</strong>, dùng được trong 5 phút.`):tr('Ask for a code to confirm your email.','Bấm “Gửi lại mã” để nhận mã xác thực email.')}</p>`+
          `<div class="field"><label for="code">${tr('Code from the email','Mã trong email')}</label><div class="cells${wrong?' bad':''}"><input id="code" name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,9}" maxlength="9" placeholder="000000" data-wrong="${tr('Type the 6 digits from the email.','Nhập đủ 6 số trong email.')}"${notice?' aria-describedby="code-notice" autofocus':''}></div></div>`)+
        `<button>${tr('Order, pay on delivery','Đặt hàng COD')} · ${money(sumOf(groups))}</button><p class="muted">${tr('You pay each shop when its parcel arrives. Nothing is charged now.','Bạn trả tiền cho từng shop khi nhận hàng. Bây giờ chưa thu tiền.')}</p></form>`+
        (verified(purchase)?'':`<form method="post" action="/checkout/${id}/code">${csrfInput(csrf)}<button class="plain">${tr('Send the code again','Gửi lại mã')}</button></form>`)+'</div>':
        `<p role="alert">${tr('No shop here can take this order as it is. Change the address or leave the marked shops out.','Chưa shop nào nhận được đơn này. Đổi địa chỉ hoặc bỏ các shop được đánh dấu.')}</p>`)+`</div></div>${buyerScript}`,'ShowMeOut',viaShowMeOut(),{wide:true,card:false,bar:steps(1)});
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
    const recipient=recipientOf(purchase),groups=await dressed(await groupsOf(pool,purchase,placeOfRecipient(recipient))),open=groups.some(group=>!group.order);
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
      return html(reply,detailsPage(id,csrfOf(raw),await dressed(await groupsOf(pool,purchase,placeOf(values.province,values.ward))),values,errors),intent==='province'?200:422);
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
