import {common,ui} from './i18n/preferences.ts';
import type {ChannelHistory,ChannelPolicy} from '../../packages/contracts/retailer-settings.ts';
import {channelStatus,type ChannelReadiness} from './channel-status.ts';

export type ChannelsPageData={policy:ChannelPolicy;readiness:Omit<ChannelReadiness,'channels'>;history?:ChannelHistory['history']};
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const labels=()=>([['claude','Claude / MCP',ui().controlsExposureThroughThePublicMCP],['web_agent','Web agent / UCP',ui().controlsDiscoveryAndNewActionsThrough]] as const);
const onOff=(value:boolean)=>value?ui().on:ui().off;

// The retailer reads it at /channels; the ShowMeOut super admin, who switches the platform's AI channels on and off, at /platform/channels.
export function channelsView(data:ChannelsPageData|undefined,csrf:string,page='/channels'){
  const channels=data?.policy;
  // One card per channel: state, on/off switch and the setup checklist. Passing checks fold away; a failing check keeps the list open.
  const card=([key,label,description]:ReturnType<typeof labels>[number])=>{
    const result=data?channelStatus({...data.readiness,channels:data.policy.channels},key):undefined;
    const passed=result?.checks.filter(check=>check.pass).length??0,total=result?.checks.length??0,failing=total-passed;
    const checks=result?`<details class="checks" ${failing?'open':''}><summary>${failing?`${failing} ${common().of} ${total} ${ui().setupChecksNeedAttention}`:`${ui().all} ${total} ${ui().setupChecksPass}`}</summary><ul class="checklist">${result.checks.map(check=>`<li class="${check.pass?'pass':'fail'}"><strong>${check.pass?ui().pass:ui().fail}</strong> · ${escape(check.label)} — <span class="muted">${escape(check.detail)}</span>${!check.pass&&check.href?` <a href="${escape(check.href)}">${ui().fix}</a>`:''}</li>`).join('')}</ul></details>`:'';
    return `<article class="channel"><div class="split"><label class="toggle"><input type="checkbox" name="${key}" ${channels?.channels[key]?'checked':''}><span><strong>${label}</strong></span></label>${result?`<span class="badge ${result.state==='active'||result.state==='ready'?'ok':''}" data-channel-status="${key}">${result.label}</span>`:''}</div><p class="muted">${description}</p>${checks}</article>`;
  };
  const history=!data?'':data.history===undefined?`<p role="status">${ui().changeHistoryCouldNotBeLoaded}</p>`:!data.history.length?`<p>${ui().noChannelChangesHaveBeenSaved}</p>`:`<div class="table-scroll"><table><caption>${ui().recentSavedChangesNewestFirst}</caption><thead><tr><th>${ui().revision}</th><th>Claude / MCP</th><th>Web agent / UCP</th><th>${ui().changedAt}</th><th>${ui().operator}</th></tr></thead><tbody>${data.history.map(row=>`<tr><td>${escape(row.revision)}</td><td>${onOff(row.channels.claude)}</td><td>${onOff(row.channels.web_agent)}</td><td>${escape(row.changedAt)}</td><td class="mono">${escape(row.actor.slice(0,8))}</td></tr>`).join('')}</tbody></table></div><p class="muted">${ui().operatorShowsTheFirst8Characters}</p>`;
  return `<div class="heading"><div><p class="eyebrow">${ui().distribution}</p><h1>${ui().aiChannels}</h1><p class="muted">${ui().chooseWhereShoppersCanDiscoverProducts}</p></div><a class="refresh" href="${page}">${ui().refreshSettings}</a></div>`
    +`<section class="card" id="channel-settings" tabindex="-1"><div class="split"><h2>${ui().channels}</h2><span class="badge ok">${ui().revision} ${channels?.revision??''}</span></div><p class="muted">${ui().readySetupChecksPassChannelOff}</p><form method="post" action="/actions/channels">${csrf}<input type="hidden" name="returnTo" value="${page}"><input type="hidden" name="expectedRevision" value="${channels?.revision??''}">${labels().map(card).join('')}<p class="notice">${ui().disablingAChannelHidesDiscoveryAnd}</p><button>${ui().saveChannels}</button></form></section>`
    +(data?`<section class="card" id="channel-history"><details><summary>${ui().changeHistory}</summary>${history}</details></section>`:'')
    +`<p class="muted"><label class="toggle"><input type="checkbox" disabled>${ui().otherAIPlatformsComingSoon}</label></p>`;
}
