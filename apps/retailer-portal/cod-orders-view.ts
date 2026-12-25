import {z} from 'zod';
import {policyTopics} from '../../packages/contracts/shop-checkout.ts';
import {adjusted,CodOrderSchema,lostStages,OrderPageSchema,orderSorts,orderTabs,pageSize,reasonText,saidReason,shopMoves,shopReasons,soldStages,type Adjusted,type CodOrder,type Line,type OrderQuery,type OrderRow,type Reason,type ReasonCode} from '../../packages/contracts/cod-orders.ts';
import {caseBadges,caseStyle,escape,option,pick,said,shopCase} from './case-view.ts';
import {fill} from './i18n/vi.ts';
import {language,messages,portalTime,vnd} from './i18n/preferences.ts';

const t=()=>messages().codOrders;
export const CodPageSchema=z.discriminatedUnion('state',[OrderPageSchema.extend({state:z.literal('connected')}),z.strictObject({state:z.literal('not_configured')})]);
export {CodOrderSchema};
// The table's own part of the address: `via` is its channel, since `channel` belongs to the report further down.
export const tableFields=['tab','q','from','to','via','sort','page'] as const;
export type TableQuery=Partial<Record<typeof tableFields[number],string>>;
export const toQuery=({via,...rest}:TableQuery):Record<string,string>=>Object.fromEntries(Object.entries({...rest,channel:via}).filter((entry):entry is [string,string]=>!!entry[1]));
export type CodPageData={path:string;query:TableQuery;page?:z.infer<typeof CodPageSchema>;
  // order: the one shown in the drawer. missing: it was asked for and is not there.
  order?:CodOrder;missing?:boolean;act?:string;done?:string;error?:string;typed?:Record<string,string>;reviewed?:boolean};
export const link=(path:string,query:TableQuery,more:Record<string,string>={})=>{const search=new URLSearchParams([...Object.entries({...query,...more})].filter((entry):entry is [string,string]=>!!entry[1]));return path+(search.size?'?'+search:'')};

const style=`<style>${caseStyle}
nav.cod-tabs{display:flex;gap:8px;margin:4px 0 14px;flex-wrap:wrap}nav.cod-tabs a{padding:7px 13px;border:1px solid var(--line);border-radius:20px;color:var(--ink);font-size:13px}nav.cod-tabs a:hover,nav.cod-tabs a[aria-current]{background:none;border-color:var(--brand);color:var(--brand)}nav.cod-tabs b{font-variant-numeric:tabular-nums}
.cod-filter{display:grid;grid-template-columns:2fr repeat(4,minmax(0,1fr)) auto;gap:10px;align-items:end;margin:0 0 12px}.cod-filter .row{min-height:42px}
.cod-table tbody tr{position:relative}.cod-table tbody tr:hover,.cod-table tbody tr:focus-within{background:var(--soft)}.cod-table td.code a.open{font-weight:600;text-decoration:none}.cod-table td.code a.open::after{content:"";position:absolute;inset:0}.cod-table td.code a.open:focus-visible{outline:0}.cod-table td.code a.open:focus-visible::after{outline:3px solid #cc8617;outline-offset:-3px}.cod-table .num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.cod-table td.go{position:relative;z-index:1;width:52px;text-align:right}
.dots{background:none;color:var(--ink);min-width:40px;min-height:40px;padding:0;border-radius:8px;font-size:20px;line-height:1}.dots:hover{background:var(--soft)}.dots:focus-visible{outline-offset:-2px}
.menu{text-align:left;margin:auto;padding:4px;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:12px;box-shadow:0 8px 24px #0003;min-width:190px}.menu a{display:block;padding:11px 14px;border-radius:8px;color:var(--ink);text-decoration:none;font-size:14px}.menu a:hover,.menu a:focus{background:var(--soft)}.menu a.danger{color:var(--warn)}
@supports(position-area:bottom){.menu{inset:auto;position-area:bottom span-left;position-try-fallbacks:flip-block,flip-inline;margin:4px 0}}
.shade{position:fixed;inset:0;background:#0b140f73;z-index:20}.drawer{position:fixed;z-index:21;top:0;right:0;bottom:0;width:min(640px,100vw);overflow:auto;background:var(--surface);padding:22px 24px 40px;box-shadow:-12px 0 32px #0003;outline:0}.drawer h2{margin:0;overflow-wrap:anywhere}.drawer h3{font-size:14px;margin:22px 0 8px}.drawer .top{position:sticky;top:-22px;margin:-22px -24px 0;padding:18px 24px 12px;background:var(--surface);border-bottom:1px solid var(--line);z-index:2}.drawer .x{display:grid;place-items:center;min-width:44px;min-height:44px;border-radius:8px;font-size:24px;text-decoration:none;color:var(--ink)}.drawer .x:hover{background:var(--soft)}
.moves{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0}.moves a{padding:9px 14px;border-radius:8px;border:1.5px solid var(--field);text-decoration:none;font-weight:600;font-size:14px}.moves a.main{background:var(--brand);border-color:var(--brand);color:var(--on-action)}.moves a.danger{color:var(--warn);border-color:var(--warn)}.moves a[aria-current]{box-shadow:0 0 0 2px var(--soft),0 0 0 4px var(--brand)}
.act{background:var(--soft);border-radius:10px;padding:14px 16px;margin:0 0 14px}.act h3{margin:0 0 4px}.act form{margin-top:10px}.act .line{display:grid;grid-template-columns:1fr 92px 140px;gap:10px;align-items:end;border-top:1px solid var(--line);padding:10px 0}.act .line p{margin:0;overflow-wrap:anywhere}
.sum{margin:0;display:grid;grid-template-columns:1fr auto;gap:6px 16px}.sum dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}.sum .collect{font-weight:700;font-size:18px}.compare td,.compare th{vertical-align:top}.compare del{color:var(--muted)}.compare tr.changed td{background:light-dark(#fbf6e8,#362e20)}
.log{list-style:none;margin:0;padding:0}.log li{padding:6px 0;border-top:1px solid var(--line);font-size:13.5px}.who p{margin:0 0 4px;overflow-wrap:anywhere}.pager{display:flex;gap:14px;align-items:center;justify-content:flex-end;font-size:13px;margin-top:12px}
@media(max-width:1100px){.cod-filter{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:760px){.cod-filter{grid-template-columns:1fr 1fr}.cod-filter label:first-of-type{grid-column:1/-1}nav.cod-tabs{flex-wrap:nowrap;overflow-x:auto;padding-bottom:4px}nav.cod-tabs a{flex:none}.cod-table thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.cod-table,.cod-table tbody{display:block}.cod-table tbody tr{display:grid;grid-template-columns:1fr auto 44px;gap:2px 10px;padding:12px 0;border-bottom:1px solid var(--line)}.cod-table td{border:0;padding:0}.cod-table td.code{grid-area:1/1}.cod-table td.cod{grid-area:1/2;font-weight:600}.cod-table td.go{grid-area:1/3/3/4;width:auto}.cod-table td.buyer{grid-area:2/1/3/3}.cod-table td.stage{grid-area:3/1/4/4;margin-top:6px}.cod-table td.pieces{grid-area:4/1;font-size:12px;text-align:left!important}.cod-table td.placed{grid-area:4/2/5/4;font-size:12px;text-align:right}.drawer{padding:16px 16px 40px}.drawer .top{top:-16px;margin:-16px -16px 0;padding:12px 16px}.act .line{grid-template-columns:1fr 1fr}.act .line p{grid-column:1/-1}}
</style>`;
const calm=(stage:CodOrder['stage'])=>soldStages.includes(stage)?'ok':lostStages.includes(stage)||stage==='delivery_failed'?'bad':'';
const channelName=(channel:string|null)=>channel?pick(t().channels,channel,channel):'';
const moveName=(move:string,stage:CodOrder['stage'])=>t().moves[move==='ship'&&stage==='delivery_failed'?'reship':move]!;
const harsh=['reject','cancel','fail'];

function table({path,query,page}:CodPageData&{page:Extract<z.infer<typeof CodPageSchema>,{state:'connected'}>},showShop:boolean){
  const pages=Math.max(1,Math.ceil(page.total/pageSize)),filtered=!!(query.q||query.from||query.to||query.via||query.tab);
  const row=(order:OrderRow)=>{
    const at=(more:Record<string,string>={})=>escape(link(path,query,{order:order.id,...more}));
    return `<tr id="row-${order.id}"><td class="code"><a class="open" href="${at()}">${escape(order.code)}</a>${showShop?`<br><span class="muted">${escape(order.sellerName)}</span>`:''}</td><td class="buyer">${escape(order.buyer)}<br><span class="muted">${escape(order.phone)}</span></td><td class="num pieces">${fill(t().pieceCount,{n:order.pieces})}</td><td class="num cod">${vnd(order.cod)}</td><td class="stage"><span class="badge ${calm(order.stage)}">${t().stages[order.stage]}</span>${
      order.openCase?` <span class="badge bad">${t().dispute} ${escape(order.openCase)}</span>`:''}${order.dueAt&&['requested','awaiting_buyer'].includes(order.stage)?`<br><span class="muted">${fill(t().due,{time:portalTime(order.dueAt)})}</span>`:''}</td><td class="placed">${portalTime(order.createdAt)}${order.channel?`<br><span class="muted">${escape(channelName(order.channel))}</span>`:''}</td>
      <td class="go"><button type="button" class="dots" popovertarget="menu-${order.id}" aria-label="${escape(fill(t().menu,{code:order.code}))}">⋮</button><div class="menu" id="menu-${order.id}" popover><a href="${at()}">${t().open}</a>${shopMoves[order.stage].filter(move=>move!=='nudge'||order.canNudge).map(move=>`<a class="${harsh.includes(move)?'danger':''}" href="${at({act:move})}">${moveName(move,order.stage)}</a>`).join('')}</div></td></tr>`;
  };
  const tab=(value:string)=>`<a href="${escape(link(path,{...query,tab:value==='all'?'':value,page:''}))}"${(query.tab??'all')===value?' aria-current="page"':''}>${t().tabs[value]} <b>${page.counts[value]??0}</b></a>`;
  const input=(name:string,label:string,type:string,value?:string)=>`<label>${label}<input type="${type}" name="${name}" value="${escape(value)}"${type==='search'?' maxlength="100"':''}></label>`;
  return `<nav class="cod-tabs" aria-label="${t().stage}">${['all',...orderTabs].map(tab).join('')}</nav>
    <form class="cod-filter" method="get" action="${path}">${query.tab?`<input type="hidden" name="tab" value="${escape(query.tab)}">`:''}${input('q',t().search,'search',query.q)}${input('from',t().from,'date',query.from)}${input('to',t().to,'date',query.to)}
    <label>${t().channel}<select name="via">${option('',t().allChannels)}${page.channels.map(value=>option(value,channelName(value),query.via)).join('')}</select></label><label>${t().sort}<select name="sort">${orderSorts.map(value=>option(value,t().sorts[value],query.sort)).join('')}</select></label><div class="row"><button>${t().apply}</button>${filtered?`<a href="${path}">${t().clear}</a>`:''}</div></form>${
    page.orders.length?`<table class="cod-table"><thead><tr><th scope="col">${t().code}</th><th scope="col">${t().buyer}</th><th scope="col" class="num">${t().pieces}</th><th scope="col" class="num">${t().cod}</th><th scope="col">${t().stage}</th><th scope="col">${t().placed}</th><th scope="col"><span class="sr">${t().actions}</span></th></tr></thead><tbody>${page.orders.map(row).join('')}</tbody></table>`:`<p role="status">${filtered?t().none:t().noneYet}</p>`}${
    page.total>pageSize?`<nav class="pager" aria-label="${fill(t().page,{page:page.page,pages,n:page.total})}">${page.page>1?`<a href="${escape(link(path,{...query,page:String(page.page-1)}))}">${t().previous}</a>`:''}<span>${fill(t().page,{page:page.page,pages,n:page.total})}</span>${page.page<pages?`<a href="${escape(link(path,{...query,page:String(page.page+1)}))}">${t().nextPage}</a>`:''}</nav>`:''}`;
}

type Sums={items:readonly Line[];subtotal:number;discount:number};
const totals=(sums:Sums,fee:number)=>`<dl class="sum"><dt>${t().goods}</dt><dd>${vnd(sums.subtotal)}</dd>${sums.discount?`<dt>${t().discount}</dt><dd>−${vnd(sums.discount)}</dd>`:''}<dt>${t().fee}</dt><dd>${fee?vnd(fee):t().free}</dd><dt class="collect">${t().collect}</dt><dd class="collect">${vnd(sums.subtotal-sums.discount+fee)}</dd></dl>`;
// The same lines in the same order: a line that is gone from the second list was left out.
function compare(before:Sums,after:Sums,fee:number){
  const left=[...after.items],line=(entry:Line)=>`${entry.quantity} × <span class="nowrap">${vnd(entry.unitPrice)}</span>`;
  const rows=before.items.map(was=>{
    const at=left.findIndex(entry=>entry.variantId===was.variantId&&entry.title===was.title),now=at<0?undefined:left.splice(at,1)[0],same=now&&now.quantity===was.quantity&&now.unitPrice===was.unitPrice;
    return `<tr class="${same?'':'changed'}"><td>${escape(was.title)}</td><td>${line(was)}</td><td>${now?line(now):t().dropped}</td></tr>`;
  });
  const sum=(label:string,a:number,b:number,sign='')=>`<tr class="${a===b?'':'changed'}"><th scope="row">${label}</th><td class="nowrap">${sign}${vnd(a)}</td><td class="nowrap">${sign}${vnd(b)}</td></tr>`;
  const cod=(sums:Sums)=>sums.subtotal-sums.discount+fee;
  return `<div class="table-scroll"><table class="compare"><thead><tr><th scope="col">${t().items}</th><th scope="col">${t().before}</th><th scope="col">${t().after}</th></tr></thead><tbody>${rows.join('')}${sum(t().goods,before.subtotal,after.subtotal)}${before.discount?sum(t().discount,before.discount,after.discount,'−'):''}<tr><th scope="row">${t().fee}</th><td>${fee?vnd(fee):t().free}</td><td>${fee?vnd(fee):t().free}</td></tr>${sum(t().collect,cod(before),cod(after))}</tbody></table></div><p class="muted">${t().kept}</p>`;
}
const reasonLine=(reason:Reason|null)=>{const text=saidReason(reason,language()==='vi');return text?escape(text):reason?.code==='other'?escape(said(reasonText.other)):''};

export const linesOf=(order:Pick<CodOrder,'items'>,typed:Record<string,string>)=>order.items.map((line,index)=>({quantity:/^\d{1,4}$/.test(typed['q'+index]??'')?Number(typed['q'+index]):NaN,unitPrice:/^\d{1,12}$/.test(typed['p'+index]??'')?Number(typed['p'+index]):line.unitPrice}));
function actForm(data:CodPageData,order:CodOrder,csrf:string){
  const {act,typed={},error,reviewed}=data;
  if(!act||!shopMoves[order.stage].includes(act)||act==='nudge'&&!order.canNudge)return '';
  const hidden=(fields:Record<string,string|number>)=>Object.entries(fields).map(([name,value])=>`<input type="hidden" name="${name}" value="${escape(value)}">`).join('');
  const base=csrf+hidden({back:link('',data.query).slice(1),id:order.id,revision:order.revision,act});
  const back=`<a href="${escape(link(data.path,data.query,{order:order.id}))}">${t().back}</a>`,button=(label:string,danger=false)=>`<div class="row"><button${danger?' class="secondary danger"':''}>${label}</button>${back}</div>`;
  const reasons=(codes:readonly ReasonCode[])=>`<label>${t().reason}<select name="reason" required>${option('',t().chooseReason,typed.reason)}${codes.map(code=>option(code,said(reasonText[code]),typed.reason)).join('')}</select></label><label>${t().reasonText}<textarea name="text" maxlength="300">${escape(typed.text)}</textarea><span class="help">${t().reasonHint}</span></label>`;
  let body:string;
  if(act==='adjust'){
    const change=reviewed?adjusted(order,linesOf(order,typed)):undefined;
    if(change&&!('error' in change)){
      const keep=hidden(Object.fromEntries([...order.items.flatMap((_,index)=>[['q'+index,typed['q'+index]??''],['p'+index,typed['p'+index]??'']]),['reason',typed.reason??''],['text',typed.text??'']]));
      body=compare(order,change,order.shippingFee)+`<p><strong>${t().reason}:</strong> ${reasonLine({code:typed.reason as ReasonCode,text:typed.text||null})}</p><p>${change.kind==='price'?t().priceAbout:t().itemsAbout}</p><form class="stack" method="post" action="/actions/cod-order">${base}${keep}<div class="row"><button name="step" value="send">${change.kind==='price'?t().sendPrice:t().sendItems}</button><button class="secondary" name="step" value="edit">${t().edit}</button></div></form>`;
    }else body=`<form class="stack" method="post" action="/actions/cod-order">${base}<div>${order.items.map((line,index)=>`<div class="line"><p>${escape(line.title)}<br><span class="muted">${line.quantity} × ${vnd(line.unitPrice)}</span></p><label>${t().quantity}<input type="number" inputmode="numeric" name="q${index}" min="0" max="${line.quantity}" step="1" required value="${escape(typed['q'+index]??line.quantity)}"></label><label>${t().price}<input type="number" inputmode="numeric" name="p${index}" min="0" max="${line.unitPrice}" step="1" required value="${escape(typed['p'+index]??line.unitPrice)}"></label></div>`).join('')}</div>${reasons(shopReasons.adjust)}<div class="row"><button name="step" value="review">${t().review}</button>${back}</div></form>`;
  }else{
    const codes=act==='reject'||act==='cancel'||act==='fail'?shopReasons[act]:undefined;
    const note=act==='confirm'||act==='ship'?`<label>${act==='ship'?t().shipMessage:t().message}<textarea name="message" maxlength="300">${escape(typed.message)}</textarea></label>`:'';
    body=`<form class="stack" method="post" action="/actions/cod-order">${base}${codes?reasons(codes):note}${button(moveName(act,order.stage),!!codes)}</form>`;
  }
  return `<section class="act" id="act"><h3>${moveName(act,order.stage)}</h3><p class="muted">${t().ask[act]}</p>${error&&!typed.caseId?`<p class="alert" role="alert">${escape(pick(t().errors,error,t().failed))}</p>`:''}${body}</section>`;
}
function drawer(data:CodPageData,csrf:string,showShop:boolean){
  const {order,path,query,act,done,error,typed}=data;
  if(!order&&!data.missing)return '';
  const shut=escape(link(path,query)+(order?'#row-'+order.id:'')),close=`<a class="x" href="${shut}" aria-label="${t().close}">×</a>`;
  const frame=(title:string,body:string)=>`<a class="shade" href="${shut}" tabindex="-1" aria-hidden="true"></a><section class="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" tabindex="-1" autofocus lang="${language()}"><div class="split top"><h2 id="drawer-title">${title}</h2>${close}</div>${body}</section>`;
  if(!order)return frame(t().code,`<p class="alert" role="alert">${t().missing}</p>`);
  const moves=shopMoves[order.stage].filter(move=>move!=='nudge'||order.canNudge),line=(label:string,value:string|null|undefined)=>value?`<p><span class="muted">${label}:</span> ${value}</p>`:'';
  const formOpen=!!act&&moves.includes(act),caseError=typed?.caseId?pick(t().errors,error??'',t().failed):undefined,next=t().next[order.stage];
  const hint=next&&(!next.includes('{time}')||order.dueAt)?fill(next,{time:order.dueAt?portalTime(order.dueAt):''}):'';
  const terms=order.terms;
  return frame(escape(fill(t().detail,{code:order.code})),`<p><span class="badge ${calm(order.stage)}">${t().stages[order.stage]}</span>${showShop?` ${escape(order.sellerName)}`:''}</p>${done?`<p class="notice" role="status">${escape(pick(t().done,done,''))}</p>`:''}${error&&!formOpen&&!caseError?`<p class="alert" role="alert">${escape(pick(t().errors,error,t().failed))}</p>`:''}${
    hint?`<p>${hint}</p>`:''}${order.mailFailed?`<p class="notice" role="status">${t().mailFailed}</p>`:''}${moves.length?`<div class="moves">${moves.map((move,index)=>`<a class="${harsh.includes(move)?'danger':index?'':'main'}" href="${escape(link(path,query,{order:order.id,act:move}))}"${move===act?' aria-current="true"':''}>${moveName(move,order.stage)}</a>`).join('')}</div>`:''}${actForm(data,order,csrf)}${
    order.proposal?`<h3>${t().proposal}</h3>${compare(order,order.proposal,order.shippingFee)}${line(t().reason,reasonLine(order.proposal.reason))}`:''}
    <h3>${t().recipient}</h3><div class="who"><p><strong>${escape(order.recipient.name)}</strong> · <a href="tel:${escape(order.recipient.phone.replace(/[^+\d]/g,''))}">${escape(order.recipient.phone)}</a></p><p>${escape(order.recipient.address)}</p><p class="muted">${escape(order.recipient.email)}</p>${line(t().note,escape(order.recipient.deliveryNote))}</div>
    <h3>${t().items}</h3><ul class="log">${order.items.map(item=>`<li class="split"><span>${item.quantity} × ${escape(item.title)}<br><span class="muted">${item.variantId?escape(item.variantId)+' · ':''}${vnd(item.unitPrice)}</span></span><span>${vnd(item.unitPrice*item.quantity)}</span></li>`).join('')}</ul>${totals(order,order.shippingFee)}${line(t().reason,reasonLine(order.reason))}${line(t().said,escape(order.shopMessage))}${
    order.original?`<details><summary>${t().original}</summary>${compare(order.original,order,order.shippingFee)}</details>`:''}${order.cases.map(entry=>path==='/platform/orders'?`<section class="case"><div class="split"><h4><a href="/platform/complaints?case=${entry.id}">${messages().cases.title} ${escape(entry.code)}</a></h4><span>${caseBadges(entry)}</span></div></section>`:shopCase(entry,csrf,link('',query).slice(1),typed,caseError)).join('')}
    <h3>${t().history}</h3>${orderLog(order)}${terms?`<details><summary>${t().terms}</summary>${termsList(terms)}</details>`:''}`);
}
export const orderLog=(order:CodOrder)=>`<ol class="log">${[...order.events].reverse().map(event=>`<li>${portalTime(event.at)} · <strong>${t().by[event.by]}</strong>: ${t().events[event.kind]}${event.reason?` <span class="muted">(${reasonLine(event.reason)})</span>`:''}</li>`).join('')}</ol>`;
export const termsList=(terms:NonNullable<CodOrder['terms']>)=>`<dl class="facts">${policyTopics.filter(topic=>terms.policies[topic]).map(topic=>`<div><dt>${escape(messages().selling.policies.topics[topic])}</dt><dd>${escape(terms.policies[topic]!)}</dd></div>`).join('')}</dl>`;
export {compare,totals};

export function codOrdersView(data:CodPageData,csrf:string,showShop:boolean){
  const {page}=data;
  if(page?.state==='not_configured')return '';
  const open=!!(data.order||data.missing);
  return `${style}<section class="card" id="cod-orders" lang="${language()}" tabindex="-1"${open?' inert':''}><h2>${t().title}</h2><p class="muted">${t().about}</p>${page?table({...data,page},showShop):`<p role="status">${t().unavailable}</p>`}</section>${drawer(data,csrf,showShop)}`;
}
export type {Adjusted,OrderQuery};
