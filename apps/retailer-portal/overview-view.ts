import type {ChannelPolicy,Sales} from '../../packages/contracts/retailer-settings.ts';

type Source={state:string;total?:number;revision?:number;checkedAt?:string};
type Status={imports:{accepted:number;quarantined:number;created_at:string}[];jobs:{state:string}[]};
export type Attention={text:string;href:'/catalog'|'/imports'|'/channels'|'/orders';action:string};
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const utc=(value:string)=>{const date=new Date(value);return Number.isFinite(date.getTime())?date.toISOString().slice(0,16).replace('T',' ')+' UTC':value;};
const plural=(count:number,word:string)=>`${count} ${word}${count===1?'':'s'}`;
const channelLabels={claude:'Claude / MCP',web_agent:'Web agent / UCP'} as const;

// Built only from what the middleware reported for this page load; a missing response adds no item.
export function overviewAttention(source:Source,status?:Status,channels?:ChannelPolicy,sales?:Sales):Attention[]{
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
  return items;
}

// What a new retailer still has to do, in the order the demo walks through it. Each step is read from what this page already
// loaded; a fact the middleware did not report leaves its step unknown rather than claiming it is done.
export type OnboardingStep={title:string;detail:string;href:string;state:'done'|'now'|'later'|'unknown'};
export function onboardingSteps(source:Source,status?:Status,channels?:ChannelPolicy,sales?:Sales):OnboardingStep[]{
  const imported=status?(status.imports[0]?.accepted??0)>0:undefined;
  const live=channels?channels.channels.claude||channels.channels.web_agent:undefined;
  const sold=sales?sales.orderCount>0:undefined;
  const steps:(Omit<OnboardingStep,'state'>&{done?:boolean})[]=[
    {title:'Connect the catalog source',detail:source.state==='connected'?`Connected · ${source.total??0} source rows`:'The source is not ready yet.',href:'/catalog',done:source.state==='connected'},
    {title:'Approve a field mapping',detail:status?.imports.length?'A mapping has been approved and used.':'Preview the source fields, then approve the mapping.',href:'/catalog#preview',done:status?Boolean(status.imports.length):undefined},
    {title:'Import the catalog',detail:imported===undefined?'Import status is unavailable.':imported?`${plural(status!.imports[0]!.accepted,'product')} accepted in the last import`:'Nothing has been imported yet.',href:'/imports',done:imported},
    {title:'Turn on an AI channel',detail:live===undefined?'Channel status is unavailable.':live?'Shoppers can find your products.':'Both channels are off, so nothing is discoverable.',href:'/channels',done:live},
    {title:'Take the first order',detail:sold===undefined?'Order reporting is unavailable.':sold?`${plural(sales!.orderCount,'order')} in the last ${sales!.days} days`:'No order yet. Shop as a buyer to try the whole path.',href:'/orders',done:sold},
  ];
  let next=true;
  return steps.map(step=>{
    if(step.done===undefined)return {...step,state:'unknown' as const};
    if(step.done)return {...step,state:'done' as const};
    const state=next?'now' as const:'later' as const; next=false; return {...step,state};
  });
}
const stepMark={done:'✓',now:'→',later:'○',unknown:'?'} as const;
const stepLabel={done:'Done',now:'Do this next',later:'Later',unknown:'Unknown'} as const;
function onboardingView(source:Source,status?:Status,channels?:ChannelPolicy,sales?:Sales){
  const steps=onboardingSteps(source,status,channels,sales);
  const left=steps.filter(step=>step.state!=='done').length;
  return `<section class="card" id="onboarding"><div class="split"><h2>Getting started</h2><span class="badge ${left?'':'ok'}">${left?`${plural(left,'step')} left`:'All steps done'}</span></div>`+
    `<ol class="onboarding-steps">${steps.map(step=>`<li class="step-${step.state}"><span class="step-mark" aria-hidden="true">${stepMark[step.state]}</span><div><p class="step-title">${escape(step.title)} <span class="sr">(${stepLabel[step.state]})</span></p>`+
      `<p class="muted">${escape(step.detail)} · <a href="${step.href}">Open</a></p></div></li>`).join('')}</ol></section>`;
}

export function overviewView(source:Source,status?:Status,channels?:ChannelPolicy,sales?:Sales){
  const last=status?.imports[0];
  const enabled=channels?(Object.keys(channelLabels) as (keyof typeof channelLabels)[]).filter(key=>channels.channels[key]).map(key=>channelLabels[key]):[];
  const tile=(label:string,value:string,detail:string,href:string)=>`<div><p class="muted" style="margin:0">${label}</p><p style="font-size:18px;font-weight:600;margin:4px 0">${value}</p><p class="muted" style="margin:0">${detail} · <a href="${href}">Open</a></p></div>`;
  const row=`<section class="card" id="overview-status" aria-label="Status summary"><div class="metric-grid">${
    tile('Catalog source',`<span class="badge ${source.state==='connected'?'ok':''}">${escape(source.state.replaceAll('_',' '))}</span>`,source.state==='connected'?`${escape(source.total)} source rows · revision ${escape(source.revision)}`:'The provisioned source is not ready.','/catalog')}${
    tile('Last import',last?`${escape(last.accepted)} accepted · ${escape(last.quarantined)} quarantined`:'No import yet',last?escape(utc(last.created_at)):'Nothing has been imported','/imports')}${
    tile('AI channels',channels?(enabled.length?escape(enabled.join(', ')):'None enabled'):'Status unavailable',channels?`${enabled.length} of 2 on`:'Not reported','/channels')}</div></section>`;
  const items=overviewAttention(source,status,channels,sales);
  const attention=`<section class="card" id="needs-attention"><h2>Needs attention</h2>${items.length?`<ul>${items.map(item=>`<li>${escape(item.text)} <a href="${item.href}">${escape(item.action)} →</a></li>`).join('')}</ul>`:'<p role="status">Nothing needs attention.</p>'}</section>`;
  return row+onboardingView(source,status,channels,sales)+attention;
}
