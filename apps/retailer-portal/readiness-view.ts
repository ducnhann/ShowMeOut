import {vnd,messages,language} from './i18n/preferences.ts';
import {z} from 'zod';
import type {Readiness} from '../../packages/contracts/readiness.ts';
import {stepOf} from '../../packages/contracts/readiness.ts';
import type {OwnReadinessSchema,ReviewSetSchema,ShopReadinessSchema} from '../api/readiness.ts';
import {acceptTermsView,vnTime} from './onboarding-view.ts';
import {fill} from './i18n/vi.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const money=(value:number)=>vnd(value);
// Only what the cards show. The whole answer is printed below them as the AI gets it.
export const AgentPreviewSchema=z.object({waiting:z.array(z.string()).max(1000),items:z.array(z.looseObject({id:z.string(),title:z.string(),priceMinor:z.number().nullable(),availability:z.enum(['in_stock','out_of_stock','unknown']),
  retailerUrl:z.string().optional(),imageUrl:z.string().optional(),options:z.object({size:z.string().optional(),color:z.string().optional()}).optional()})).max(1000)});
export type ReadinessData={readiness?:Readiness;query?:string;preview?:z.infer<typeof AgentPreviewSchema>;error?:string;termsError?:string;examples?:string[];visibility?:z.infer<typeof OwnReadinessSchema>['visibility'];visibilityError?:string;orders?:z.infer<typeof OwnReadinessSchema>['orders'];ordersError?:string};
// A code from the address bar may be any word, "constructor" too.
const message=(errors:Record<string,string>,code:string,otherwise:string)=>Object.hasOwn(errors,code)?errors[code]:otherwise;
const link=(url:string|undefined,text:string)=>url&&/^https:\/\//i.test(url)?`<a href="${escape(url)}" rel="noreferrer noopener" target="_blank">${text}</a>`:'';

const t=()=>(messages().readiness);
const fixes:Partial<Record<Readiness['blockers'][number]|Readiness['warnings'][number]['code'],string>>={not_approved:'/access',no_source:'/catalog',policies_missing:'/policies',no_approved_product:'/imports',prices_hidden:'/catalog',
  other_website:'/readiness/issues.csv',details_missing:'/readiness/issues.csv',restricted_words:'/readiness/issues.csv'};
// The shop's own switch. The number in the confirmation is what the API checks again before it turns the shop on.
function visibilityView(r:Readiness,{state,changedAt,channels}:NonNullable<ReadinessData['visibility']>,csrf:string,error?:string){
  const v=messages().visibility,ready=!r.blockers.length&&!r.unchecked.length,live=state==='live',closed=r.blockers.includes('not_approved');
  const text=live?closed?v.liveButClosed:!r.counts.approvedProducts?v.liveButEmpty:r.blockers.length?v.liveButBlocked:v.live:(state==='paused'?v.paused+' ':ready?v.ready:'')+(ready?'':r.blockers.length?v.notReady:v.unchecked);
  const form=(body:string)=>`<form method="post" action="/actions/shop-visibility">${csrf}${body}</form>`;
  return `<section class="card" id="visibility"><div class="split"><h2>${v.title}</h2><span class="badge ${live&&!closed&&r.counts.approvedProducts?'ok':''}">${live?closed||!r.counts.approvedProducts?v.states.on:v.states.live:state==='paused'?v.states.paused:ready?v.states.ready:v.states.not_ready}</span></div>${
    error?`<p class="alert" role="alert">${message(v.errors,error,v.failed)}</p>`:''}<p role="status">${text}${changedAt?` ${fill(v.since,{time:vnTime(changedAt)})}`:''}</p>${
    (['claude','web_agent'] as const).filter(channel=>!channels[channel]).map(channel=>`<p class="notice">${fill(v.channelOff,{channel:messages().overview.channels[channel]})}</p>`).join('')}${
    live?form(`<input type="hidden" name="state" value="paused"><p class="muted">${v.pauseAbout}</p><button class="secondary">${v.pause}</button>`):
    ready?form(`<input type="hidden" name="state" value="live"><input type="hidden" name="products" value="${r.counts.approvedProducts}"><label class="toggle"><input type="checkbox" name="seen" required> <span>${fill(v.confirm,{n:r.counts.approvedProducts})}</span></label><p><button>${state==='paused'?v.resume:v.turnOn}</button></p>`):
    `<p><button disabled>${state==='paused'?v.resume:v.turnOn}</button></p>`}</section>`;
}
// Where buyers finish an order (ADR 0013).
function ordersView({mode,website}:NonNullable<ReadinessData['orders']>,csrf:string,error?:string){
  const o=messages().orders,at=escape(website);
  const form=(to:string,body:string,label:string)=>`<form method="post" action="/actions/shop-orders">${csrf}<input type="hidden" name="mode" value="${to}">${body}<p><button class="secondary">${label}</button></p></form>`;
  const address=`<label>${o.website}<input name="website" required maxlength="200" inputmode="url" placeholder="shop.example" value="${at}"></label>`;
  return `<section class="card" id="orders"><div class="split"><h2>${o.title}</h2><span class="badge">${o.badge[mode]}</span></div>${error?`<p class="alert" role="alert">${message(o.errors,error,o.failed)}</p>`:''}<p role="status">${
    fill(o.now[mode],{website:at})}</p>${mode==='website'?`<p class="muted">${fill(o.links,{website:at})}</p>`+form('website',address,o.saveWebsite)+form('showmeout','',o.toShowmeout):form('website',address,o.toWebsite)}<p class="muted">${o.about}</p></section>`;
}
export function readinessView({readiness:r,query,preview,error,termsError,examples=[],visibility,visibilityError,orders,ordersError}:ReadinessData,csrf:string){
  const fix=(code:keyof typeof fixes)=>fixes[code]?` <a href="${fixes[code]}">${t().fix}</a>`:'';
  const heading=`<div class="heading"><div><p class="eyebrow">${t().eyebrow}</p><h1>${escape(t().title)}</h1><p class="muted">${t().lead}</p></div><a class="refresh" href="/readiness">${t().refresh}</a></div>`;
  const checks=!r?`<section class="card"><p role="status">${t().unavailable}</p></section>`:
    `<section class="card" id="blockers"><div class="split"><h2>${t().blockersTitle}</h2><span class="badge ${r.blockers.length||r.unchecked.length?'':'ok'}">${r.blockers.length?r.blockers.length+' '+t().left:r.unchecked.length?'?':'✓'}</span></div>${
      r.blockers.length?`<ul>${r.blockers.map(code=>`<li>${t().blockers[code]}${code==='terms_outdated'?acceptTermsView(csrf,termsError):code==='no_approved_product'&&r.counts.waitingProducts?' '+t().waitingNow:fix(code)}</li>`).join('')}</ul>`:r.unchecked.length?'':`<p role="status">${t().ready}</p>`}${r.unchecked.length?`<p class="notice" role="status">${t().unchecked}</p>`:''}${
      r.warnings.length?`<h3>${t().warningsTitle}</h3><ul>${r.warnings.map(({code,count})=>`<li>${fill(t().warnings[code],{n:count})}${fix(code)}</li>`).join('')}</ul>`:''}</section>
    <section class="card" id="score"><h2>${t().scoreTitle}</h2>${r.score===null||r.band===null?`<p role="status">${t().noScore}</p>`:
      `<div class="metric-grid"><div><p class="muted">${t().average}</p><p class="metric">${r.score}/100</p><p><span class="badge ${r.band==='good'?'ok':''}">${t().bands[r.band]}</span></p></div>${
      ([[t().products,r.counts.products],[t().approved,r.counts.approvedProducts],[t().waiting,r.counts.waitingProducts]] as const).map(([name,n])=>`<div><p class="muted">${name}</p><p class="metric">${n}</p></div>`).join('')}</div>${
      r.topIssues.length?`<h3>${t().common}</h3><ul>${r.topIssues.map(({code,count})=>`<li>${t().issues[code]}: ${count}</li>`).join('')}</ul><p><a href="/readiness/issues.csv">${t().csv}</a></p>`:''}`}<p class="muted">${t().scoreNote}</p></section>`;
  const shown=r&&visibility?visibilityView(r,visibility,csrf,visibilityError):'';
  const card=(item:NonNullable<typeof preview>['items'][number])=>`<article><div class="split"><strong>${escape(item.title)}</strong><span>${item.priceMinor===null?t().priceAtShop:money(item.priceMinor)}</span></div>
    <p class="muted">${[item.options?.size,item.options?.color].filter(Boolean).map(escape).concat(t()[item.availability]).join(' · ')} ${link(item.imageUrl??'',t().image)} ${link(item.retailerUrl,t().open)}</p>${
    preview!.waiting.includes(item.id)?`<p><span class="badge">${t().notShown}</span></p>`:''}</article>`;
  const form=(value:string,label:string)=>`<form method="post" action="/readiness#preview" style="display:inline">${csrf}<input type="hidden" name="query" value="${escape(value)}"><button class="secondary">${escape(label)}</button></form>`;
  const result=error?`<p class="alert" role="alert">${message(t().errors,error,t().failed)}</p>`:!preview?'':!preview.items.length?`<p role="status">${t().none}</p>`:
    `<h3>${t().cards} · ${fill(t().found,{n:preview.items.length})}</h3>${preview.items.map(card).join('')}<details><summary>${t().data}</summary><pre class="mono" style="white-space:pre-wrap">${escape(JSON.stringify(preview.items,null,2))}</pre></details>`;
  return `<div lang="${language()}" class="readiness">${heading}${checks}<section class="card" id="preview"><h2>${t().previewTitle}</h2><p class="muted">${t().previewNote}</p>
    <form class="window-form" method="post" action="/readiness#preview">${csrf}<label style="flex:1">${t().query}<input name="query" required maxlength="200" placeholder="${t().example}" value="${escape(query)}"></label><button>${t().search}</button></form>${
    examples.length?`<p class="muted">${t().tryOne} ${examples.map(e=>form(e,e)).join(' ')}</p>`:''}${result}</section>${orders?ordersView(orders,csrf,ordersError):''}${shown}</div>`;
}

const p=()=>(messages().platform);
export type ReviewData={set?:z.infer<typeof ReviewSetSchema>;error?:string;approved?:number};
// The super admin's bulk approval: choose a shop, read the exact list, then approve that list and nothing else.
export function reviewView({set,error,approved}:ReviewData,csrf:string){
  const s=set?.selected;
  const choose=!set?`<p role="status">${p().reviewUnavailable}</p>`:!set.shops.length?`<p role="status">${p().reviewNone}</p>`:
    `<form class="window-form" method="get" action="/platform/catalog#review"><label>${p().choose}<select name="review">${set.shops.map(shop=>`<option value="${escape(shop.sellerId)}" ${shop.sellerId===s?.sellerId?'selected':''}>${escape(shop.name)} (${shop.waiting})</option>`).join('')}</select></label><button>${p().view}</button></form>`;
  const list=!s?'':`<p role="status">${fill(p().waitingOf,{m:s.meeting,n:s.waiting})}</p>${!s.products.length?`<p>${p().reviewEmpty}</p>`:
    `<div class="table-scroll"><table><thead><tr><th>${p().product}</th><th>${p().variants}</th><th>${p().price}</th></tr></thead><tbody>${s.products.map(product=>
      `<tr><td>${escape(product.title)}<br><span class="mono">${escape(product.productId)}</span>${product.category?`<br><span class="muted">${escape(product.category)}</span>`:''}</td><td><ul class="looks">${product.looks.map(look=>`<li>${escape(look.title)}${look.options?' · '+escape(look.options):''} <span class="mono">${escape(look.id)}</span>${look.details?`<br><span class="muted">${escape(look.details)}</span>`:''} ${link(look.imageUrl,p().image)} ${link(look.url,p().link)}</li>`).join('')}</ul></td><td>${money(product.minPrice)}${product.maxPrice>product.minPrice?' – '+money(product.maxPrice):''}</td></tr>`).join('')}</tbody></table></div>${
    s.meeting>s.products.length?`<p class="notice">${fill(p().more,{n:s.products.length,m:s.meeting-s.products.length})}</p>`:''}
    <form method="post" action="/actions/review-approve">${csrf}<input type="hidden" name="shop" value="${escape(s.sellerId)}"><input type="hidden" name="digest" value="${s.digest}">
    <label class="toggle"><input type="checkbox" name="seen" required> ${p().confirm}</label><p><button>${fill(p().approve,{n:s.products.length})}</button></p></form>`}`;
  return `<section class="card" id="review" lang="${language()}"><h2>${p().reviewTitle}</h2><p class="muted">${p().reviewLead}</p>${error?`<p class="alert" role="alert">${message(p().errors,error,p().failed)}</p>`:approved!==undefined?`<p class="notice" role="status">${fill(p().done,{n:approved})}</p>`:''}${choose}${list}</section>`;
}
export function shopReadinessView(data?:z.infer<typeof ShopReadinessSchema>){
  return `<section class="card" id="readiness" lang="${language()}"><h2>${p().readinessTitle}</h2>${!data?`<p role="status">${p().unavailable}</p>`:!data.shops.length?`<p role="status">${p().noShops}</p>`:
    `<div class="table-scroll"><table><thead><tr><th>${p().shop}</th><th>${p().step}</th><th>${p().score}</th><th>${p().blockers}</th><th>${p().visibility}</th></tr></thead><tbody>${data.shops.map(({sellerId,name,visibility,readiness:r})=>
    `<tr id="ready-${escape(sellerId)}"><th scope="row">${escape(name)}<br><span class="mono">${escape(sellerId)}</span><br><a href="/platform/catalog?review=${encodeURIComponent(sellerId)}#review">${language()==='vi'?'Duyệt theo shop':'Review shop'}</a></th>${r?`<td>${stepOf(r)} · ${escape(messages().steps[stepOf(r)-1])}</td><td>${r.score===null||r.band===null?'—':`${r.score} · ${t().bands[r.band]}`}</td><td>${r.blockers.length}${r.unchecked.length?' · '+p().uncheckedPolicies:''}</td>`:`<td colspan="3">${p().unread}</td>`}<td>${p().visibilities[visibility]}</td></tr>`).join('')}</tbody></table></div>`}</section>`;
}
