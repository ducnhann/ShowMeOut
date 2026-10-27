import {WARN_SHARE,usageShare,type Billing} from '../../packages/contracts/billing.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const number=(value:number)=>new Intl.NumberFormat('en-US').format(value);
const vnd=(value:number)=>number(value)+' VND';
const channels={claude:'Claude / MCP',web_agent:'Web agent / UCP',unknown:'Unknown provenance'} as const;
const monthName=(period:string)=>new Date(period+'-01T00:00:00Z').toLocaleString('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
type Plan=Billing['plan'];
const overage=(price:number|null,unit:string)=>price===null?'Not sold on this plan':`${vnd(price)} per extra ${unit}`;

// One warning per limit that is at 80% or more of the included amount, worded for the Overview and this page alike.
export function billingWarnings(billing:Billing){
  const warnings:string[]=[];
  const check=(used:number,included:number,unit:string,price:number|null)=>{
    const share=usageShare(used,included);
    if(share>=1)warnings.push(`${number(used)} of ${number(included)} included ${unit} used this month. ${price===null?(billing.enforced?'New AI requests are refused until next month or a plan upgrade.':'The plan sells no extra usage; upgrade to keep within it.'):`Extra ${unit} are billed at ${vnd(price)} each.`}`);
    else if(share>=WARN_SHARE)warnings.push(`${Math.floor(share*100)}% of the included ${unit} used this month (${number(used)} of ${number(included)}).`);
  };
  check(billing.usage.requests,billing.plan.includedRequests,'AI requests',billing.plan.requestOverage);
  check(billing.usage.orders,billing.plan.includedOrders,'orders',billing.plan.orderOverage);
  return warnings;
}

const meter=(label:string,used:number,included:number)=>{
  const share=usageShare(used,included),width=Math.min(100,Math.round(share*100));
  return `<div><p class="muted" style="margin:0">${label}</p><p style="font-size:18px;font-weight:600;margin:4px 0">${number(used)} <span class="muted">of ${number(included)}</span></p><div class="meter" role="img" aria-label="${Math.round(share*100)}% used"><span style="width:${width}%" class="${share>=1?'over':share>=WARN_SHARE?'near':''}"></span></div></div>`;
};
const lines=(rows:Billing['estimate']['lines'],total:number,caption:string)=>`<div class="table-scroll"><table><caption>${caption}</caption><thead><tr><th>Item</th><th>Quantity</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>${rows.map(line=>`<tr><td>${escape(line.description)}</td><td>${number(line.quantity)}</td><td>${vnd(line.unitPrice)}</td><td>${vnd(line.amount)}</td></tr>`).join('')}<tr><th scope="row" colspan="3">Total</th><td><strong>${vnd(total)}</strong></td></tr></tbody></table></div>`;
const planCard=(plan:Plan,current:Plan,next:Plan|undefined,csrf:string)=>{
  const state=plan.code===current.code?(next?'Current plan, ends this month':'Current plan'):plan.code===next?.code?'Starts next month':'';
  const chosen=next?plan.code===next.code:plan.code===current.code;
  return `<div class="plan${plan.code===current.code?' current':''}"><div class="split"><h3>${escape(plan.name)}</h3>${state?`<span class="badge ok">${state}</span>`:''}</div><p class="metric">${plan.monthlyFee?vnd(plan.monthlyFee):'Free'}<span class="muted"> / month</span></p><ul><li>${number(plan.includedRequests)} AI requests included</li><li>${number(plan.includedOrders)} orders included</li><li>${overage(plan.requestOverage,'request')}</li><li>${overage(plan.orderOverage,'order')}</li></ul>${chosen?'':`<form method="post" action="/actions/billing-plan">${csrf}<input type="hidden" name="plan" value="${plan.code}"><button>${plan.code===current.code?'Keep this plan':'Switch from next month'}</button></form>`}</div>`;
};

// Demo billing only: the estimate and invoices are computed from ShowMeOut's own counts; no payment is requested or taken.
export function billingView(billing:Billing|undefined,csrf:string){
  const heading='<div class="heading"><div><p class="eyebrow">Account</p><h1>Billing</h1><p class="muted">Your plan, this month\'s AI usage and invoices. Demo billing: no payment is taken.</p></div><a class="refresh" href="/billing">Refresh billing</a></div>';
  if(!billing)return heading+'<section class="card"><p role="status">Billing is unavailable.</p></section>';
  const month=monthName(billing.period),next=billing.nextPlan?.plan;
  const warnings=billingWarnings(billing);
  const usage=`<section class="card" id="usage"><div class="split"><div><p class="eyebrow">${escape(month)} · Vietnam time</p><h2>Usage this month</h2></div><span class="badge">${escape(billing.plan.name)} plan</span></div>${warnings.length?`<div class="notice" role="status"><ul>${warnings.map(text=>`<li>${escape(text)}</li>`).join('')}</ul></div>`:''}<div class="metric-grid">${meter('AI requests',billing.usage.requests,billing.plan.includedRequests)}${meter('Confirmed orders',billing.usage.orders,billing.plan.includedOrders)}<div><p class="muted" style="margin:0">Searches</p><p style="font-size:18px;font-weight:600;margin:4px 0">${number(billing.usage.searches)}</p><p class="muted" style="margin:0">Counted in AI requests, not billed separately</p></div></div><div class="table-scroll"><table><caption>By channel</caption><thead><tr><th>Channel</th><th>AI requests</th><th>Searches</th><th>Confirmed orders</th></tr></thead><tbody>${billing.usage.byChannel.filter(row=>row.channel!=='unknown'||row.orders).map(row=>`<tr><td>${channels[row.channel]}</td><td>${number(row.requests)}</td><td>${number(row.searches)}</td><td>${number(row.orders)}</td></tr>`).join('')}</tbody></table></div><p class="muted">An AI request is one call from Claude (MCP) or the web agent (UCP). Orders are the ones the retailer confirmed through ShowMeOut, the same as on Orders.</p></section>`;
  const estimate=`<section class="card" id="estimate"><div class="split"><h2>Estimated invoice for ${escape(month)}</h2><span class="badge">Estimate · updates as usage grows</span></div>${lines(billing.estimate.lines,billing.estimate.total,'Charges so far')}</section>`;
  const planSection=`<section class="card" id="plans"><h2>Plan</h2><p class="muted">A new plan starts on the first day of next month, so this month's invoice keeps the plan it started with.${next?` Next month: ${escape(next.name)}.`:''}</p><div class="plans">${billing.plans.map(plan=>planCard(plan,billing.plan,next,csrf)).join('')}</div></section>`;
  const history=`<section class="card" id="invoices"><h2>Invoices</h2>${billing.invoices.length?`<div class="table-scroll"><table><caption>Issued invoices, newest first</caption><thead><tr><th>Month</th><th>Plan</th><th>AI requests</th><th>Orders</th><th>Total</th><th>Status</th></tr></thead><tbody>${billing.invoices.map(invoice=>`<tr><td>${escape(monthName(invoice.period))}</td><td>${escape(invoice.plan.name)}</td><td>${number(invoice.requests)}</td><td>${number(invoice.orders)}</td><td>${vnd(invoice.total)}</td><td>Issued (demo, not charged)</td></tr>`).join('')}</tbody></table></div><details><summary>Invoice lines</summary>${billing.invoices.map(invoice=>lines(invoice.lines,invoice.total,escape(monthName(invoice.period)))).join('')}</details>`:'<p role="status">No invoice yet. A month is invoiced after it ends, when it had AI usage or orders.</p>'}</section>`;
  return heading+usage+estimate+planSection+history;
}
