import type {ChannelHistory,ChannelPolicy} from '../../packages/contracts/retailer-settings.ts';
import {channelStatus,type ChannelReadiness} from './channel-status.ts';

export type ChannelsPageData={policy:ChannelPolicy;readiness:Omit<ChannelReadiness,'channels'>;history?:ChannelHistory['history']};
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const labels=[['claude','Claude / MCP','Controls exposure through the public MCP route. This label does not authenticate the host as Claude.'],['web_agent','Web agent / UCP','Controls discovery and new actions through the configured UCP platform client.']] as const;
const onOff=(value:boolean)=>value?'On':'Off';

// The retailer reads it at /channels; the ShowMeOut super admin, who switches the platform's AI channels on and off, at /platform/channels.
export function channelsView(data:ChannelsPageData|undefined,csrf:string,page='/channels'){
  const channels=data?.policy;
  // One card per channel: state, on/off switch and the setup checklist. Passing checks fold away; a failing check keeps the list open.
  const card=([key,label,description]:typeof labels[number])=>{
    const result=data?channelStatus({...data.readiness,channels:data.policy.channels},key):undefined;
    const passed=result?.checks.filter(check=>check.pass).length??0,total=result?.checks.length??0,failing=total-passed;
    const checks=result?`<details class="checks" ${failing?'open':''}><summary>${failing?`${failing} of ${total} setup checks need attention`:`All ${total} setup checks pass`}</summary><ul class="checklist">${result.checks.map(check=>`<li class="${check.pass?'pass':'fail'}"><strong>${check.pass?'✓ Pass':'✗ Fail'}</strong> · ${escape(check.label)} — <span class="muted">${escape(check.detail)}</span>${!check.pass&&check.href?` <a href="${escape(check.href)}">Fix</a>`:''}</li>`).join('')}</ul></details>`:'';
    return `<article class="channel"><div class="split"><label class="toggle"><input type="checkbox" name="${key}" ${channels?.channels[key]?'checked':''}><span><strong>${label}</strong></span></label>${result?`<span class="badge ${result.state==='active'||result.state==='ready'?'ok':''}" data-channel-status="${key}">${result.label}</span>`:''}</div><p class="muted">${description}</p>${checks}</article>`;
  };
  const history=!data?'':data.history===undefined?'<p role="status">Change history could not be loaded.</p>':!data.history.length?'<p>No channel changes have been saved yet.</p>':`<div class="table-scroll"><table><caption>Recent saved changes (newest first)</caption><thead><tr><th>Revision</th><th>Claude / MCP</th><th>Web agent / UCP</th><th>Changed at</th><th>Operator</th></tr></thead><tbody>${data.history.map(row=>`<tr><td>${escape(row.revision)}</td><td>${onOff(row.channels.claude)}</td><td>${onOff(row.channels.web_agent)}</td><td>${escape(row.changedAt)}</td><td class="mono">${escape(row.actor.slice(0,8))}</td></tr>`).join('')}</tbody></table></div><p class="muted">Operator shows the first 8 characters of a one-way hash, not an identity.</p>`;
  return `<div class="heading"><div><p class="eyebrow">Distribution</p><h1>AI channels</h1><p class="muted">Choose where shoppers can discover products and start new shopping actions.</p></div><a class="refresh" href="${page}">Refresh settings</a></div>`
    +`<section class="card" id="channel-settings" tabindex="-1"><div class="split"><h2>Channels</h2><span class="badge ok">Revision ${channels?.revision??''}</span></div><p class="muted">Ready: setup checks pass, channel off. Active: checks pass, channel on. Paused: channel on, but commerce writes are disabled. Not ready: a check fails.</p><form method="post" action="/actions/channels">${csrf}<input type="hidden" name="returnTo" value="${page}"><input type="hidden" name="expectedRevision" value="${channels?.revision??''}">${labels.map(card).join('')}<p class="notice">Disabling a channel hides discovery and blocks new actions, including previously prepared requests. Shoppers can still read owned resources, cancel, and recover dispatched requests.</p><button>Save channels</button></form></section>`
    +(data?`<section class="card" id="channel-history"><details><summary>Change history</summary>${history}</details></section>`:'')
    +'<p class="muted"><label class="toggle"><input type="checkbox" disabled>Other AI platforms — Coming soon</label></p>';
}
