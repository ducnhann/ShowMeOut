import type {ChannelPolicy,Sales} from '../../packages/contracts/retailer-settings.ts';
import type {Billing} from '../../packages/contracts/billing.ts';
import {billingWarnings} from './billing-view.ts';

type Source={state:string;total?:number;revision?:number;checkedAt?:string};
type Status={imports:{accepted:number;quarantined:number;created_at:string}[];jobs:{state:string}[]};
export type Attention={text:string;href:'/catalog'|'/imports'|'/channels'|'/orders'|'/billing';action:string};
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const utc=(value:string)=>{const date=new Date(value);return Number.isFinite(date.getTime())?date.toISOString().slice(0,16).replace('T',' ')+' UTC':value;};
const plural=(count:number,word:string)=>`${count} ${word}${count===1?'':'s'}`;
const channelLabels={claude:'Claude / MCP',web_agent:'Web agent / UCP'} as const;

// Built only from what the middleware reported for this page load; a missing response adds no item.
export function overviewAttention(source:Source,status?:Status,channels?:ChannelPolicy,sales?:Sales,billing?:Billing):Attention[]{
  const items:Attention[]=[];
  if(source.state!=='connected')items.push({text:source.state==='not_configured'?'Catalog source is not configured.':'Catalog source is unavailable.',href:'/catalog',action:'Check catalog connection'});
  // Jobs arrive newest first; a dead job older than the latest succeeded import has already been superseded.
  const latestSuccess=status?status.jobs.findIndex(job=>job.state==='succeeded'):-1;
  const dead=status?(latestSuccess<0?status.jobs:status.jobs.slice(0,latestSuccess)).filter(job=>job.state==='dead').length:0;
  if(dead)items.push({text:`${plural(dead,'import job')} stopped after exhausting retries${latestSuccess<0?'':' since the last successful import'}.`,href:'/imports',action:'Review imports'});
  const last=status?.imports[0];
  if(last&&last.quarantined>0)items.push({text:`${plural(last.quarantined,'record')} quarantined in the last import.`,href:'/imports',action:'Review quarantined records'});
  if(sales&&sales.pendingCount>0)items.push({text:`${plural(sales.pendingCount,'uncertain checkout request')} in the last ${sales.days} days.`,href:'/orders',action:'Review orders'});
  if(sales&&sales.failedCheckoutCount>0)items.push({text:`${plural(sales.failedCheckoutCount,'failed checkout')} in the last ${sales.days} days.`,href:'/orders',action:'See why checkouts failed'});
  if(channels&&!channels.channels.claude&&!channels.channels.web_agent)items.push({text:'No AI channel is enabled. Shoppers cannot discover products or start new shopping actions.',href:'/channels',action:'Open AI channels'});
  if(billing)for(const text of billingWarnings(billing))items.push({text,href:'/billing',action:'Open billing'});
  return items;
}

export function overviewView(source:Source,status?:Status,channels?:ChannelPolicy,sales?:Sales,billing?:Billing){
  const last=status?.imports[0];
  const enabled=channels?(Object.keys(channelLabels) as (keyof typeof channelLabels)[]).filter(key=>channels.channels[key]).map(key=>channelLabels[key]):[];
  const tile=(label:string,value:string,detail:string,href:string)=>`<div><p class="muted" style="margin:0">${label}</p><p style="font-size:18px;font-weight:600;margin:4px 0">${value}</p><p class="muted" style="margin:0">${detail} · <a href="${href}">Open</a></p></div>`;
  const row=`<section class="card" id="overview-status" aria-label="Status summary"><div class="metric-grid">${
    tile('Catalog source',`<span class="badge ${source.state==='connected'?'ok':''}">${escape(source.state.replaceAll('_',' '))}</span>`,source.state==='connected'?`${escape(source.total)} source rows · revision ${escape(source.revision)}`:'The provisioned source is not ready.','/catalog')}${
    tile('Last import',last?`${escape(last.accepted)} accepted · ${escape(last.quarantined)} quarantined`:'No import yet',last?escape(utc(last.created_at)):'Nothing has been imported','/imports')}${
    tile('AI channels',channels?(enabled.length?escape(enabled.join(', ')):'None enabled'):'Status unavailable',channels?`${enabled.length} of 2 on`:'Not reported','/channels')}</div></section>`;
  const items=overviewAttention(source,status,channels,sales,billing);
  const attention=`<section class="card" id="needs-attention"><h2>Needs attention</h2>${items.length?`<ul>${items.map(item=>`<li>${escape(item.text)} <a href="${item.href}">${escape(item.action)} →</a></li>`).join('')}</ul>`:'<p role="status">Nothing needs attention.</p>'}</section>`;
  return row+attention;
}
