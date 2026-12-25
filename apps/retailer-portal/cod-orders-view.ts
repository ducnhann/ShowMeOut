import {z} from 'zod';
import {CodOrderListSchema,codLists,lostStages,maxShippingFee,type CodOrder} from '../../packages/contracts/cod-orders.ts';
import {language,messages,portalTime,vnd} from './i18n/preferences.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const t=()=>messages().codOrders;
export const CodPageSchema=z.discriminatedUnion('state',[CodOrderListSchema.extend({state:z.literal('connected')}),z.strictObject({state:z.literal('not_configured')})]);
export const codSteps=['accept','ship','reject','reply'] as const;
// What the page's own address says: which list is open, and how the last button went.
export const codQuery={cod:z.enum(codLists).optional(),cod_done:z.enum(codSteps).optional(),cod_error:z.string().regex(/^[a-z_]{1,80}$/).optional()};
export type CodPageData={path:string;which:'open'|'ended';page?:z.infer<typeof CodPageSchema>;done?:typeof codSteps[number];error?:string};

const style=`<style>#cod-orders:focus{outline:0}nav.cod-tabs{display:flex;gap:8px;margin:4px 0 14px}nav.cod-tabs a{padding:7px 14px;border:1px solid var(--line);border-radius:20px;color:var(--ink);font-size:13px}nav.cod-tabs a:hover{background:none;border-color:var(--brand);color:var(--brand)}nav.cod-tabs a[aria-current]{background:none;border-color:var(--brand);color:var(--brand)}.cod-order{border:1px solid var(--line);border-radius:10px;padding:16px;margin:0 0 14px}.cod-order h3{margin:0;font-size:17px}.cod-order ul{list-style:none;margin:10px 0;padding:0}.cod-order .two{display:grid;grid-template-columns:repeat(auto-fit,minmax(15rem,1fr));gap:4px 28px;margin:12px 0}.cod-order .two p{margin:0 0 6px;overflow-wrap:anywhere}.cod-order .collect{font-size:20px;font-weight:700}.cod-order form{display:grid;gap:12px;max-width:34rem;margin:10px 0 0}.cod-order form button{justify-self:start}.cod-order details{margin-top:12px}.cod-order summary{cursor:pointer}.cod-order textarea{min-height:76px}.cod-order .complaint{border-left:3px solid var(--line);padding-left:12px;margin:12px 0;white-space:pre-line;overflow-wrap:anywhere}</style>`;
function card(order:CodOrder,csrf:string,showShop:boolean){
  const send=(step:typeof codSteps[number],body:string,label:string,look='')=>`<form method="post" action="/actions/cod-${step}">${csrf}<input type="hidden" name="id" value="${order.id}">${step==='reply'?'':`<input type="hidden" name="revision" value="${order.revision}">`}${body}<button${look?` class="${look}"`:''}>${label}</button></form>`;
  const refuse=(summary:string,button:string)=>`<details><summary>${summary}</summary>${send('reject',`<label>${t().reasonLabel}<input name="reason" required minlength="3" maxlength="300"></label>`,button,'secondary')}</details>`;
  const steps=order.stage==='requested'?send('accept',`<label>${t().feeLabel}<input name="shippingFee" type="number" inputmode="numeric" required min="0" max="${maxShippingFee}" step="1" placeholder="25000"><span class="muted">${t().feeHint}</span></label><label>${t().messageLabel}<input name="message" maxlength="300" placeholder="${escape(t().messageHint)}"></label>`,t().accept)+refuse(t().reject,t().confirmReject):
    order.stage==='awaiting_buyer'?refuse(t().rejectAgreed,t().confirmReject):
    order.stage==='agreed'?send('ship',`<label>${t().shipLabel}<input name="message" maxlength="300"></label>`,t().ship)+refuse(t().rejectAgreed,t().confirmReject):
    order.stage==='shipped'?refuse(t().undelivered,t().confirmUndelivered):'';
  const next=order.stage in t().next?t().next[order.stage as keyof ReturnType<typeof t>['next']].replace('{time}',order.dueAt?portalTime(order.dueAt):''):'';
  const line=(label:string,value:string|null|undefined)=>value?`<p><span class="muted">${label}:</span> ${escape(value)}</p>`:'';
  const complaints=order.complaints.map(entry=>`<div class="complaint"><strong>${t().complaint} · ${portalTime(entry.createdAt)}</strong>\n${escape(entry.message)}${entry.reply?`\n<span class="muted">${t().replied}: ${escape(entry.reply)}</span>`:send('reply',`<input type="hidden" name="complaintId" value="${entry.id}"><label>${t().replyLabel}<textarea name="reply" required minlength="2" maxlength="1000"></textarea></label>`,t().reply)}</div>`).join('');
  return `<article class="cod-order" id="order-${order.id}"><div class="split"><h3>${escape(order.code)}${showShop?` · ${escape(order.sellerName)}`:''}</h3><span class="badge ${['agreed','shipped','received'].includes(order.stage)?'ok':''}">${t().stages[order.stage]}</span></div>${
    next?`<p>${next}</p>`:''}${order.mailFailed?`<p class="notice" role="status">${t().mailFailed}</p>`:''}<ul>${order.items.map(item=>`<li>${item.quantity} × ${escape(item.title)} · ${vnd(item.unitPrice*item.quantity)}</li>`).join('')}</ul>
    <div class="two"><div><p><span class="muted">${t().goods}:</span> ${vnd(order.subtotal)}</p>${order.discount?`<p><span class="muted">${t().discount}:</span> −${vnd(order.discount)}</p>`:''}${order.shippingFee===null?'':`<p><span class="muted">${t().fee}:</span> ${vnd(order.shippingFee)}</p>${lostStages.includes(order.stage)?'':`<p class="collect">${t().collect}: ${vnd(order.total+order.shippingFee)}</p>`}`}<p><span class="muted">${t().placed}:</span> ${portalTime(order.createdAt)}</p>${line(t().said,order.shopMessage)}${line(t().reason,order.reason)}</div>
    <div>${line(t().recipient,order.recipient.name)}<p><a href="tel:${escape(order.recipient.phone.replace(/[^+\d]/g,''))}">${escape(order.recipient.phone)}</a></p><p>${escape(order.recipient.address)}</p><p class="muted">${escape(order.recipient.email)}</p>${line(t().note,order.recipient.deliveryNote)}</div></div>${complaints}${steps}</article>`;
}
// The orders a shop has to act on. The list further down the page is the record of all of them.
export function codOrdersView({path,which,page,done,error}:CodPageData,csrf:string,showShop:boolean){
  if(page?.state==='not_configured')return '';
  const tab=(value:'open'|'ended')=>`<a href="${path}${value==='open'?'':'?cod=ended'}#cod-orders"${which===value?' aria-current="page"':''}>${t()[value]}</a>`;
  const errors:Record<string,string>=t().errors;
  return `${style}<section class="card" id="cod-orders" lang="${language()}" tabindex="-1"><h2>${t().title}</h2><p class="muted">${t().about}</p>${error?`<p class="alert" role="alert">${Object.hasOwn(errors,error)?errors[error]:t().failed}</p>`:done?`<p class="notice" role="status">${t().done[done]}</p>`:''}<nav class="cod-tabs">${tab('open')}${tab('ended')}</nav>${
    !page?`<p role="status">${t().unavailable}</p>`:!page.orders.length?`<p role="status">${which==='open'?t().noneOpen:t().noneEnded}</p>`:
    page.orders.map(order=>card(order,csrf,showShop)).join('')+(page.more?`<p class="muted">${t().more.replace('{n}',String(page.orders.length))}</p>`:'')}</section>`;
}
