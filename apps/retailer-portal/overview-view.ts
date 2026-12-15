import {portalTime,messages,language} from './i18n/preferences.ts';
import {fill} from './i18n/vi.ts';
import type {ChannelPolicy,Sales} from '../../packages/contracts/retailer-settings.ts';

type Source={state:string;total?:number;revision?:number;checkedAt?:string};
type Status={imports:{accepted:number;quarantined:number;created_at:string}[];jobs:{state:string}[]};
export type Attention={text:string;href:'/catalog'|'/imports'|'/channels'|'/orders';action:string};
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const t=()=>(messages().overview);
const channelLabels=()=>({claude:t().channels.claude,web_agent:t().channels.web_agent});

// Built only from what the middleware reported for this page load; a missing response adds no item.
export function overviewAttention(source:Source,status?:Status,channels?:ChannelPolicy,sales?:Sales):Attention[]{
  const items:Attention[]=[];
  if(source.state!=='connected')items.push({text:source.state==='not_configured'?t().attention.sourceMissing:t().attention.sourceDown,href:'/catalog',action:t().attention.checkSource});
  // Jobs arrive newest first; a dead job older than the latest succeeded import has already been superseded.
  const latestSuccess=status?status.jobs.findIndex(job=>job.state==='succeeded'):-1;
  const dead=status?(latestSuccess<0?status.jobs:status.jobs.slice(0,latestSuccess)).filter(job=>job.state==='dead').length:0;
  if(dead)items.push({text:fill(latestSuccess<0?t().attention.dead:t().attention.deadSince,{n:dead}),href:'/imports',action:t().attention.imports});
  const last=status?.imports[0];
  if(last&&last.quarantined>0)items.push({text:fill(t().attention.quarantined,{n:last.quarantined}),href:'/imports',action:t().attention.quarantine});
  if(sales&&sales.pendingCount>0)items.push({text:fill(t().attention.uncertain,{n:sales.pendingCount,days:sales.days}),href:'/orders',action:t().attention.orders});
  if(sales&&sales.failedCheckoutCount>0)items.push({text:fill(t().attention.failed,{n:sales.failedCheckoutCount,days:sales.days}),href:'/orders',action:t().attention.why});
  if(channels&&!channels.channels.claude&&!channels.channels.web_agent)items.push({text:t().attention.noChannel,href:'/channels',action:t().attention.openChannels});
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
    {title:t().start.source,detail:source.state==='connected'?fill(t().start.sourceDone,{n:source.total??0}):t().start.sourceNot,href:'/catalog',done:source.state==='connected'},
    {title:t().start.mapping,detail:status?.imports.length?t().start.mappingDone:t().start.mappingNot,href:'/catalog#preview',done:status?Boolean(status.imports.length):undefined},
    {title:t().start.import,detail:imported===undefined?t().start.importUnknown:imported?fill(t().start.importDone,{n:status!.imports[0]!.accepted}):t().start.importNot,href:'/imports',done:imported},
    {title:t().start.channel,detail:live===undefined?t().start.channelUnknown:live?t().start.channelDone:t().start.channelNot,href:'/channels',done:live},
    {title:t().start.order,detail:sold===undefined?t().start.orderUnknown:sold?fill(t().start.orderDone,{n:sales!.orderCount,days:sales!.days}):t().start.orderNot,href:'/orders',done:sold},
  ];
  let next=true;
  return steps.map(step=>{
    if(step.done===undefined)return {...step,state:'unknown' as const};
    if(step.done)return {...step,state:'done' as const};
    const state=next?'now' as const:'later' as const; next=false; return {...step,state};
  });
}
const stepMark={done:'✓',now:'→',later:'○',unknown:'?'} as const;
function onboardingView(source:Source,status?:Status,channels?:ChannelPolicy,sales?:Sales){
  const steps=onboardingSteps(source,status,channels,sales);
  const left=steps.filter(step=>step.state!=='done').length;
  return `<section class="card" id="onboarding" lang="${language()}"><div class="split"><h2>${t().start.title}</h2><span class="badge ${left?'':'ok'}">${left?fill(t().start.left,{n:left}):t().start.allDone}</span></div>`+
    `<ol class="onboarding-steps">${steps.map(step=>`<li class="step-${step.state}"><span class="step-mark" aria-hidden="true">${stepMark[step.state]}</span><div><p class="step-title">${escape(step.title)} <span class="sr">(${t().start.marks[step.state]})</span></p>`+
      `<p class="muted">${escape(step.detail)} · <a href="${step.href}">${t().open}</a></p></div></li>`).join('')}</ol></section>`;
}

export function overviewView(source:Source,status?:Status,channels?:ChannelPolicy,sales?:Sales){
  const last=status?.imports[0];
  const enabled=channels?(Object.keys(channelLabels()) as (keyof ReturnType<typeof channelLabels>)[]).filter(key=>channels.channels[key]).map(key=>channelLabels()[key]):[];
  const tile=(label:string,value:string,detail:string,href:string)=>`<div><p class="muted" style="margin:0">${label}</p><p style="font-size:18px;font-weight:600;margin:4px 0">${value}</p><p class="muted" style="margin:0">${detail} · <a href="${href}">${t().open}</a></p></div>`;
  const unavailable=language()==='vi'?'Chưa tải được':'Unavailable';
  const row=`<section class="card" id="overview-status" lang="${language()}" aria-label="${t().tiles.label}"><div class="metric-grid">${
    tile(t().tiles.source,`<span class="badge ${source.state==='connected'?'ok':''}">${escape(t().sourceStates[source.state]??source.state.replaceAll('_',' '))}</span>`,source.state==='connected'?escape(fill(t().tiles.rows,{n:source.total??0,revision:source.revision??0})):t().tiles.notReady,'/catalog')}${
    tile(t().tiles.last,!status?unavailable:last?escape(fill(t().counts,{n:last.accepted,m:last.quarantined})):t().tiles.noImport,!status?t().start.importUnknown:last?escape(portalTime(last.created_at)):t().tiles.nothing,'/imports')}${
    tile(t().tiles.channels,channels?(enabled.length?escape(enabled.join(', ')):t().tiles.channelsOff):t().tiles.channelsUnknown,channels?fill(t().tiles.on,{n:enabled.length}):t().tiles.channelsUnknown,'/channels')}</div></section>`;
  const items=overviewAttention(source,status,channels,sales);
  const attention=`<section class="card" id="needs-attention" lang="${language()}"><h2>${t().attention.title}</h2>${items.length?`<ul>${items.map(item=>`<li>${escape(item.text)} <a href="${item.href}">${escape(item.action)} →</a></li>`).join('')}</ul>`:`<p role="status">${!sales||!channels||!status?unavailable:t().attention.nothing}</p>`}</section>`;
  return row+onboardingView(source,status,channels,sales)+attention;
}
