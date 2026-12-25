import {z} from 'zod';
import {CaseFileSchema,caseMoves,CasePageSchema,caseReasons,caseReasonText,caseStates,caseStateText,NoticeListSchema,pageSize,reasonText,saidReason} from '../../packages/contracts/cod-orders.ts';
import {caseBadges,caseStyle,caseThread,escape,option,pick,said} from './case-view.ts';
import {compare,orderLog,termsList,totals} from './cod-orders-view.ts';
import {fill} from './i18n/vi.ts';
import {language,messages,portalTime,vnd} from './i18n/preferences.ts';

const t=()=>messages().cases;
export const caseFields=['q','seller','reason','state','overdue','from','to','page'] as const;
export type CaseTableQuery=Partial<Record<typeof caseFields[number],string>>;
export type ComplaintsData={query:CaseTableQuery;list?:z.infer<typeof CasePageSchema>;file?:z.infer<typeof CaseFileSchema>;missing?:boolean;done?:string;warn?:boolean;error?:string;typed?:Record<string,string>};
const path='/platform/complaints';
const at=(query:CaseTableQuery,more:Record<string,string>={})=>{const search=new URLSearchParams(Object.entries({...query,...more}).filter((entry):entry is [string,string]=>!!entry[1]));return escape(path+(search.size?'?'+search:''))};
const style=`<style>${caseStyle}
.cod-filter{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;align-items:end;margin:0 0 12px}.cod-filter .row{min-height:42px}.sum{margin:0;display:grid;grid-template-columns:1fr auto;gap:6px 16px}.sum dd{margin:0;text-align:right}.sum .collect{font-weight:700}.compare tr.changed td{background:light-dark(#fbf6e8,#362e20)}.log{list-style:none;margin:0;padding:0}.log li{padding:6px 0;border-top:1px solid var(--line);font-size:13.5px}.pager{display:flex;gap:14px;justify-content:flex-end;font-size:13px;margin-top:12px}.pager a,.notices a{color:var(--brand)}.pager a:hover{background:none}
.two h3{margin:18px 0 6px;font-size:14px}.table-scroll td:first-child{white-space:nowrap}.two{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:18px;align-items:start}@media(max-width:1000px){.two{grid-template-columns:minmax(0,1fr)}}.notices{list-style:none;margin:0;padding:0}.notices li{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;padding:12px 0;border-top:1px solid var(--line)}.notices li.new a{font-weight:700}
</style>`;
const heading=()=>`<div class="heading"><div><p class="eyebrow">${messages().ui.showmeoutPlatform}</p><h1>${t().title}</h1><p class="muted">${t().about}</p></div></div>`;

export function complaintsView(data:ComplaintsData,csrf:string){
  if(data.file)return fileView(data as ComplaintsData&{file:NonNullable<ComplaintsData['file']>},csrf);
  const {query,list}=data;
  const alert=data.missing?`<p class="alert" role="alert">${t().missing}</p>`:'';
  if(!list)return style+heading()+alert+`<section class="card"><p role="status">${t().unavailable}</p></section>`;
  const pages=Math.max(1,Math.ceil(list.total/pageSize)),share=(n:number,m:number)=>m?new Intl.NumberFormat(language()==='vi'?'vi-VN':'en-GB',{style:'percent',maximumFractionDigits:1}).format(n/m):'—';
  const count=(label:string,n:number,href:string)=>`<div><p class="muted">${label}</p><p class="metric"><a href="${href}">${n}</a></p></div>`;
  const field=(name:string,label:string,type:string,value?:string)=>`<label>${label}<input type="${type}" name="${name}" value="${escape(value)}"${type==='search'?' maxlength="100"':''}></label>`;
  const codes=messages().codOrders;
  return `${style}${heading()}${alert}<section class="card" id="counts"><div class="metric-grid">${count(t().needsAdmin,list.counts.needsAdmin,at({state:'needs_admin'}))}${count(t().open,list.counts.open,at({state:'open'}))}${count(t().overdue,list.counts.overdue,at({overdue:'1'}))}</div></section>
  <section class="card" id="complaints"><form class="cod-filter" method="get" action="${path}">${field('q',t().search,'search',query.q)}<label>${t().shop}<select name="seller">${option('',messages().ui.allShops)}${list.shops.map(shop=>option(shop.sellerId,shop.sellerName,query.seller)).join('')}</select></label>
    <label>${t().reason}<select name="reason">${option('',t().allReasons)}${caseReasons.map(value=>option(value,said(caseReasonText[value]),query.reason)).join('')}</select></label><label>${t().state}<select name="state">${option('',t().allStates)}${option('open',t().anyOpen,query.state)}${caseStates.map(value=>option(value,said(caseStateText[value]),query.state)).join('')}</select></label>
    ${field('from',codes.from,'date',query.from)}${field('to',codes.to,'date',query.to)}<label class="pick"><input type="checkbox" name="overdue" value="1"${query.overdue?' checked':''}> ${t().onlyOverdue}</label><div class="row"><button>${codes.apply}</button><a href="${path}">${codes.clear}</a></div></form>${
    list.cases.length?`<div class="table-scroll"><table><thead><tr><th scope="col">${t().code}</th><th scope="col">${t().shop}</th><th scope="col">${t().reason}</th><th scope="col">${t().state}</th><th scope="col">${t().created}</th></tr></thead><tbody>${list.cases.map(entry=>`<tr><td><a href="${at(query,{case:entry.id})}"><strong>${escape(entry.code)}</strong></a><br><span class="muted">${t().order} ${escape(entry.orderCode)}</span></td><td>${escape(entry.sellerName)}</td><td>${escape(said(caseReasonText[entry.reason]))}</td><td>${caseBadges(entry)}${entry.handler?`<br><span class="muted">${t().handler}: ${escape(entry.handler)}</span>`:''}</td><td>${portalTime(entry.createdAt)}</td></tr>`).join('')}</tbody></table></div>`:`<p role="status">${t().none}</p>`}${
    list.total>pageSize?`<nav class="pager" aria-label="${fill(t().page,{page:list.page,pages,n:list.total})}">${list.page>1?`<a href="${at(query,{page:String(list.page-1)})}">${codes.previous}</a>`:''}<span>${fill(t().page,{page:list.page,pages,n:list.total})}</span>${list.page<pages?`<a href="${at(query,{page:String(list.page+1)})}">${codes.nextPage}</a>`:''}</nav>`:''}</section>
  ${list.shops.length?`<section class="card" id="shops"><h2>${t().shops}</h2><p class="muted">${t().rateAbout}</p><div class="table-scroll"><table><thead><tr><th scope="col">${t().shop}</th><th scope="col">${t().total}</th><th scope="col">${t().open}</th><th scope="col">${t().rate}</th></tr></thead><tbody>${list.shops.map(shop=>`<tr><th scope="row"><a href="${at({seller:shop.sellerId})}">${escape(shop.sellerName)}</a></th><td>${shop.cases}</td><td>${shop.open}</td><td>${share(shop.disputedOrders,shop.orders)} <span class="muted">(${fill(t().rateOf,{n:shop.disputedOrders,m:shop.orders})})</span></td></tr>`).join('')}</tbody></table></div></section>`:''}`;
}
function fileView({file:{case:entry,order},query,done,warn,error,typed}:ComplaintsData&{file:NonNullable<ComplaintsData['file']>},csrf:string){
  const moves=caseMoves[entry.state],back=new URLSearchParams(query as Record<string,string>).toString();
  const form=(action:string,body:string,button:string)=>`<form class="stack" method="post" action="/actions/case">${csrf}<input type="hidden" name="back" value="${escape(back)}"><input type="hidden" name="caseId" value="${entry.id}"><input type="hidden" name="revision" value="${entry.revision}"><input type="hidden" name="action" value="${action}">${body}<button>${button}</button></form>`;
  const mine=(action:string)=>typed?.action===action?typed:undefined;
  const box=(action:string,title:string,body:string,button:string,open=false)=>moves.includes(action as typeof moves[number])?`<details class="act-${action}"${open||mine(action)?' open':''}><summary>${title}</summary>${mine(action)&&error?`<p class="alert" role="alert">${escape(pick(t().errors,error,t().failed))}</p>`:''}${form(action,body,button)}</details>`:'';
  const text=(action:string,label:string,min=2)=>`<label>${label}<textarea name="text" required minlength="${min}" maxlength="1000">${escape(mine(action)?.text)}</textarea></label>`;
  const radio=(name:string,value:string,label:string,checked:boolean)=>`<label class="pick"><input type="radio" name="${name}" value="${value}" required${checked?' checked':''}> ${escape(label)}</label>`;
  const decide=mine('decide'),products=order.items.filter(item=>item.variantId);
  const reason=saidReason(order.reason,language()==='vi')||(order.reason?said(reasonText.other):'');
  return `${style}<div class="heading"><div><p class="eyebrow"><a href="${at(query)}">${t().back}</a></p><h1>${escape(entry.code)}</h1><p>${caseBadges(entry)}</p></div></div>${done?`<p class="notice" role="status">${escape(pick(t().done,done,''))}</p>`:''}${warn?`<p class="alert" role="alert">${t().sanctionFailed}</p>`:''}${error&&!(typed&&moves.includes(typed.action as typeof moves[number]))?`<p class="alert" role="alert">${escape(pick(t().errors,error,t().failed))}</p>`:''}
  <div class="two"><div><section class="card case" id="thread"><h2>${t().thread}</h2>${caseThread(entry)}</section><section class="card" id="act">${entry.handler?`<p class="muted">${t().handler}: ${escape(entry.handler)}</p>`:''}${
    box('take',t().take,`<p class="muted">${t().takeAbout}</p>`,t().take,true)}${
    box('ask',t().ask,`<fieldset><legend>${t().askTo}</legend>${radio('to','shop',t().toShop,mine('ask')?.to!=='buyer')}${radio('to','buyer',t().toBuyer,mine('ask')?.to==='buyer')}</fieldset>${text('ask',t().text)}`,t().askSend)}${
    box('decide',t().decide,`<fieldset><legend>${t().outcome}</legend>${Object.entries(t().outcomes).map(([value,name])=>radio('outcome',value,name,decide?.outcome===value)).join('')}</fieldset>${text('decide',t().decideText,3)}<label>${t().remedy}<textarea name="remedy" maxlength="500">${escape(decide?.remedy)}</textarea></label><label>${t().sanction}<select name="sanction">${Object.entries(t().sanctions).map(([value,name])=>option(value,name,decide?.sanction)).join('')}</select><span class="help">${t().sanctionAbout}</span></label>${
      products.length?`<fieldset><legend>${t().products}</legend>${products.map((item,index)=>`<label class="pick"><input type="checkbox" name="product${index}" value="${escape(item.variantId)}"${decide?.['product'+index]?' checked':''}> ${escape(item.title)}</label>`).join('')}</fieldset>`:''}<label class="pick"><input type="checkbox" name="seen" required> ${t().confirmDecide}</label>`,t().decideSend)}${
    box('verify',t().verify,text('verify',t().verifyText),t().verify)}${box('close',t().close,text('close',t().closeText,3),t().close)}${moves.length?'':`<p role="status">${said(caseStateText[entry.state])}</p>`}</section></div>
  <div><section class="card" id="order"><h2>${t().order} ${escape(order.code)}</h2><p>${escape(order.sellerName)} · <span class="badge">${messages().codOrders.stages[order.stage]}</span></p><p class="muted">${escape(order.recipient.name)} · ${escape(order.recipient.phone)}<br>${escape(order.recipient.address)}</p>${
    order.original?`<h3>${messages().codOrders.original}</h3>${compare(order.original,order,order.shippingFee)}`:`<ul class="log">${order.items.map(item=>`<li class="split"><span>${item.quantity} × ${escape(item.title)}</span><span>${vnd(item.unitPrice*item.quantity)}</span></li>`).join('')}</ul>${totals(order,order.shippingFee)}`}${reason?`<p><span class="muted">${messages().codOrders.reason}:</span> ${escape(reason)}</p>`:''}<h3>${messages().codOrders.history}</h3>${orderLog(order)}</section>${
    order.terms?`<section class="card" id="terms"><h2>${messages().codOrders.terms}</h2>${termsList(order.terms)}</section>`:''}</div></div>`;
}

export type NoticesData={list?:z.infer<typeof NoticeListSchema>;admin:boolean};
export function noticesView({list,admin}:NoticesData,csrf:string){
  const n=()=>messages().notices;
  const href=(notice:z.infer<typeof NoticeListSchema>['notices'][number])=>admin?`/platform/complaints${notice.caseId?'?case='+notice.caseId:''}`:'/orders?order='+notice.orderId+(notice.caseId?'#case-'+notice.caseId:'');
  return `${style}<div class="heading"><div><h1>${n().title}</h1>${list?.unread?`<p class="muted">${fill(n().unread,{n:list.unread})}</p>`:''}</div>${list?.unread?`<form method="post" action="/actions/notices-read">${csrf}<button class="secondary">${n().read}</button></form>`:''}</div><section class="card" id="notices">${!list?`<p role="status">${n().unavailable}</p>`:!list.notices.length?`<p role="status">${n().none}</p>`:
    `<ul class="notices">${list.notices.map(notice=>`<li class="${notice.read?'':'new'}">${notice.read?'':`<span class="badge">${n().fresh}</span>`}<a href="${href(notice)}">${fill(n().kinds[notice.kind],{order:escape(notice.orderCode),case:escape(notice.caseCode)})}</a>${admin?`<span class="muted">${escape(notice.sellerName)}</span>`:''}<span class="muted">${portalTime(notice.at)}</span></li>`).join('')}</ul>`}</section>`;
}
