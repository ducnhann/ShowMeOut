import type {ChannelHistory,ChannelPolicy} from '../../packages/contracts/retailer-settings.ts';
import {channelStatus,type ChannelReadiness} from './channel-status.ts';

export type ChannelsPageData={policy:ChannelPolicy;readiness:Omit<ChannelReadiness,'channels'>;history?:ChannelHistory['history']};
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const labels=[['claude','Claude / MCP','Controls exposure through the public MCP route. This label does not authenticate the host as Claude.'],['web_agent','Web agent / UCP','Controls discovery and new actions through the configured UCP platform client.']] as const;
const onOff=(value:boolean)=>value?'On':'Off';

export function channelsView(data:ChannelsPageData|undefined,csrf:string){
  const channels=data?.policy;
  const status=data?labels.map(([key,label])=>{
    const result=channelStatus({...data.readiness,channels:data.policy.channels},key);
    return `<article><div class="split"><h3>${label}</h3><span class="badge ${result.state==='active'||result.state==='ready'?'ok':''}" data-channel-status="${key}">${result.label}</span></div><ul class="checklist">${result.checks.map(check=>`<li><strong>${check.pass?'✓ Pass':'✗ Fail'}</strong> · ${escape(check.label)} — <span class="muted">${escape(check.detail)}</span>${!check.pass&&check.href?` <a href="${escape(check.href)}">Fix</a>`:''}</li>`).join('')}</ul></article>`;
  }).join(''):'';
  const history=!data?'':data.history===undefined?'<p role="status">Change history could not be loaded.</p>':!data.history.length?'<p>No channel changes have been saved yet.</p>':`<div class="table-scroll"><table><caption>Recent saved changes (newest first)</caption><thead><tr><th>Revision</th><th>Claude / MCP</th><th>Web agent / UCP</th><th>Changed at</th><th>Operator</th></tr></thead><tbody>${data.history.map(row=>`<tr><td>${escape(row.revision)}</td><td>${onOff(row.channels.claude)}</td><td>${onOff(row.channels.web_agent)}</td><td>${escape(row.changedAt)}</td><td class="mono">${escape(row.actor.slice(0,8))}</td></tr>`).join('')}</tbody></table></div><p class="muted">Operator shows the first 8 characters of a one-way hash, not an identity.</p>`;
  return `<div class="heading"><div><p class="eyebrow">Distribution</p><h1>AI channels</h1><p class="muted">Choose where shoppers can discover products and start new shopping actions.</p></div><a href="/channels">Refresh settings</a></div>`
    +(data?`<section class="card" id="channel-status"><h2>Channel status</h2><p class="muted">Not ready: a setup check fails. Ready: all checks pass and the channel is off. Active: all checks pass and the channel is on. Paused: the channel is on but commerce writes are disabled.</p>${status}</section>`:'')
    +`<section class="card" id="channel-settings" tabindex="-1"><div class="split"><h2>Available channels</h2><span class="badge ok">Revision ${channels?.revision??''}</span></div><form method="post" action="/actions/channels">${csrf}<input type="hidden" name="expectedRevision" value="${channels?.revision??''}">${labels.map(([key,label,description])=>`<article><label class="toggle"><input type="checkbox" name="${key}" ${channels?.channels[key]?'checked':''}>${label}</label><p class="muted">${description}</p></article>`).join('')}<p>Disabling a channel hides discovery and blocks new actions, including previously prepared requests. Shoppers can still read owned resources, cancel, and recover dispatched requests.</p><button>Save channels</button></form></section>`
    +(data?`<section class="card" id="channel-history"><h2>Change history</h2>${history}</section>`:'')
    +'<section class="card"><h2>More platforms</h2><p class="muted">Coming soon</p><label class="toggle"><input type="checkbox" disabled>Other AI platforms — Coming soon</label></section>';
}
