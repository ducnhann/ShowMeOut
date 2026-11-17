import {createHash} from 'node:crypto';
import {z} from 'zod';
import {OperationsSummarySchema,type OperationsSummary} from '../../packages/contracts/operations.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const code=z.string().regex(/^[a-z_]{1,80}$/),iso=z.string().datetime();
const healthSchema=z.object({status:z.literal('ok'),release:z.string().regex(/^[a-z0-9_.-]{1,40}$/),mcpAuth:code,commerce:code,ucpCommerce:code});
const readySchema=z.object({status:z.literal('ready')});
// changedBy is the operator's client:subject; only its hash prefix leaves this module, like the channel history.
const controlsSchema=z.object({controls:z.array(z.object({capability:z.enum(['cart','checkout']),writesEnabled:z.boolean(),changedBy:z.string().max(401).nullable(),changedAt:iso.nullable()})).max(10)});
const shoppingSchema=z.object({sessions:z.object({retained:z.number().int().nonnegative(),active:z.number().int().nonnegative()}),operations:z.array(z.object({state:code,count:z.number().int().nonnegative()})).max(20),
  admission:z.object({buckets:z.number().int().nonnegative(),busiest_bucket:z.number().int().nonnegative()}),limits:z.object({retainedSessions:z.number(),retainedOperations:z.number(),activeDispatches:z.number(),admissionBuckets:z.number()})});
const state=z.discriminatedUnion('state',[z.object({state:z.enum(['enabled','demo_enabled'])}).passthrough(),z.object({state:z.literal('blocked'),reason:code})]);
const capabilitiesSchema=z.object({catalog:z.object({state:z.literal('enabled'),backend:z.enum(['snapshot_http','synthetic']),commerceCompatibility:code.optional()}),commerce:state,
  ucp:z.union([z.object({state:z.literal('enabled'),capabilities:z.array(z.string().regex(/^[a-z][a-z0-9_.]{0,100}$/)).max(20)}),z.object({state:z.literal('blocked'),reason:code})])});

type Fact<T>={ok:true;value:T}|{ok:false;error:string};
export type OperationsData={health:Fact<z.infer<typeof healthSchema>>;ready:Fact<unknown>;controls:Fact<{capability:'cart'|'checkout';writesEnabled:boolean;actor:string|null;changedAt:string|null}[]>;
  shopping:Fact<z.infer<typeof shoppingSchema>>;capabilities:Fact<z.infer<typeof capabilitiesSchema>>;summary:Fact<OperationsSummary>;checkedAt:string};

// Each fact is read on its own: one unreadable fact renders as unavailable without hiding the others. /health and /ready are public
// on the middleware but are still read from the same configured middleware origin.
export async function loadOperations(get:(route:string)=>Promise<unknown>):Promise<OperationsData>{
  const fact=async<T>(route:string,parse:(value:unknown)=>T):Promise<Fact<T>>=>{
    try{return {ok:true,value:parse(await get(route))};}
    catch(error){return {ok:false,error:error instanceof Error&&/^[a-z_]{1,80}$/.test(error.message)?error.message:error instanceof z.ZodError?'unexpected_response':'middleware_request_failed'};}
  };
  const [health,ready,controls,shopping,capabilities,summary]=await Promise.all([fact('/health',value=>healthSchema.parse(value)),fact('/ready',value=>readySchema.parse(value)),
    fact('/admin/commerce-controls',value=>controlsSchema.parse(value).controls.map(({changedBy,...control})=>({...control,actor:!changedBy||changedBy==='initial_default'?null:createHash('sha256').update(changedBy).digest('hex').slice(0,8)}))),
    fact('/admin/shopping-status',value=>shoppingSchema.parse(value)),fact('/admin/capabilities',value=>capabilitiesSchema.parse(value)),fact('/admin/operations-summary',value=>OperationsSummarySchema.parse(value))]);
  return {health,ready,controls,shopping,capabilities,summary,checkedAt:new Date().toISOString()};
}

const words=(value:string)=>escape(value.replaceAll('_',' '));
const utc=(value:string)=>escape(value.slice(0,16).replace('T',' ')+' UTC');
const unavailable=(fact:{ok:false;error:string})=>`<p role="status">Unavailable · <span class="mono">${escape(fact.error)}</span></p>`;
const badge=(ok:boolean,text:string)=>`<span class="badge ${ok?'ok':''}">${escape(text)}</span>`;
const count=(value:number)=>new Intl.NumberFormat('en-US').format(value);

export function operationsView(data?:OperationsData,page:{eyebrow:string;title:string;refresh:string}={eyebrow:'Deployment',title:'Operations',refresh:'/operations'}){
  const heading=`<div class="heading"><div><p class="eyebrow">${page.eyebrow}</p><h1>${page.title}</h1><p class="muted">Read-only health and control state of the middleware, its adapters and the agent channels.</p></div><a class="refresh" href="${page.refresh}">Refresh</a></div>`;
  if(!data)return heading+'<section class="card"><p role="status">Operations data is unavailable.</p></section>';
  const {health,ready,controls,shopping,capabilities,summary}=data;
  const api=`<section class="card" id="api-health"><div class="split"><h2>Middleware API</h2>${badge(health.ok&&ready.ok,health.ok&&ready.ok?'Healthy and ready':!health.ok?'Unreachable':'Not ready')}</div><div class="metric-grid">`
    +`<div><p class="muted">Health</p>${health.ok?`<p class="metric">OK</p><p>Release <span class="mono">${escape(health.value.release)}</span></p><p class="muted">Claude MCP commerce ${words(health.value.commerce)} · UCP commerce ${words(health.value.ucpCommerce)} · MCP auth ${words(health.value.mcpAuth)}</p>`:unavailable(health)}</div>`
    +`<div><p class="muted">Readiness (database reachable)</p>${ready.ok?'<p class="metric">Ready</p>':unavailable(ready)}</div></div><p class="muted">Checked ${utc(data.checkedAt)} when this page loaded.</p></section>`;
  const switches=`<section class="card" id="commerce-controls"><h2>Commerce controls</h2><p>When writes are off for a capability, the middleware refuses new cart or checkout changes for it; catalog browsing continues.</p>`
    +(controls.ok?`<div class="table-scroll"><table><caption>Current state per capability</caption><thead><tr><th>Capability</th><th>Writes</th><th>Last changed</th><th>Changed by</th></tr></thead><tbody>${controls.value.map(row=>`<tr><td>${escape(row.capability)}</td><td>${badge(row.writesEnabled,row.writesEnabled?'Enabled':'Disabled')}</td><td>${row.changedAt&&row.actor?utc(row.changedAt):'Never changed (default)'}</td><td class="mono">${row.actor?escape(row.actor):'—'}</td></tr>`).join('')}</tbody></table></div>`:unavailable(controls))
    +(summary.ok?summary.value.commerceControlEvents.length?`<div class="table-scroll"><table><caption>Recent switch changes (newest first)</caption><thead><tr><th>Changed at</th><th>Capability</th><th>Writes</th><th>Changed by</th></tr></thead><tbody>${summary.value.commerceControlEvents.map(row=>`<tr><td>${utc(row.changedAt)}</td><td>${escape(row.capability)}</td><td>${row.writesEnabled?'Enabled':'Disabled'}</td><td class="mono">${escape(row.actor)}</td></tr>`).join('')}</tbody></table></div>`:'<p>No commerce control changes have been recorded.</p>':'<p role="status">Change history could not be loaded.</p>')
    +'<p class="muted">Changed by shows the first 8 characters of a one-way hash, not an identity. This page is read-only: switching commerce writes off or on is a deployment administrator action through the middleware admin API, not a portal control.</p></section>';
  const s=shopping.ok?shopping.value:undefined;
  const guest=`<section class="card" id="shopping-status"><h2>Guest shopping</h2>${s?`<div class="metric-grid"><div><p class="muted">Active guest sessions</p><p class="metric">${count(s.sessions.active)}</p><p class="muted">${count(s.sessions.retained)} retained of ${count(s.limits.retainedSessions)} allowed</p></div><div><p class="muted">Admission buckets this minute</p><p class="metric">${count(s.admission.buckets)}</p><p class="muted">of ${count(s.limits.admissionBuckets)} · busiest bucket ${count(s.admission.busiest_bucket)} requests</p></div></div>`
    +(s.operations.length?`<div class="table-scroll"><table><caption>Retained commerce operations by state (limit ${count(s.limits.retainedOperations)}; ${count(s.limits.activeDispatches)} concurrent dispatches)</caption><thead><tr><th>State</th><th>Operations</th></tr></thead><tbody>${s.operations.map(row=>`<tr><td>${words(row.state)}</td><td>${count(row.count)}</td></tr>`).join('')}</tbody></table></div>`:'<p>No retained commerce operations.</p>'):unavailable(shopping as {ok:false;error:string})}<p class="muted">Counts only; no shopper identities, sessions or addresses are shown.</p></section>`;
  const limits=`<section class="card" id="rate-limits"><h2>Request limits</h2>${summary.ok?`<div class="metric-grid"><div><p class="muted">Rejected requests</p><p class="metric">${count(summary.value.requestLimits.rejectedRequests)}</p></div><div><p class="muted">Clients over the limit</p><p class="metric">${count(summary.value.requestLimits.limitedClients)}</p><p class="muted">of ${count(summary.value.requestLimits.clients)} clients seen</p></div></div><p class="muted">Current and previous minute only: the middleware keeps ${summary.value.requestLimits.windowMinutes} one-minute windows of ${summary.value.requestLimits.limitPerMinute} requests per client for non-guest routes (admin, public UCP catalog). Guest shopping admission is shown above. Older rejections are not recorded.</p>`:unavailable(summary)}</section>`;
  const c=capabilities.ok?capabilities.value:undefined;
  const caps=`<section class="card" id="capabilities"><h2>Capabilities</h2>${c?`<ul class="checklist"><li><strong>Catalog</strong> · ${words(c.catalog.state)} — ${c.catalog.backend==='snapshot_http'?'retailer source snapshots':'synthetic catalog'}${c.catalog.commerceCompatibility?` · ${words(c.catalog.commerceCompatibility)}`:''}</li><li><strong>Claude MCP commerce</strong> · ${words(c.commerce.state)}${c.commerce.state==='blocked'?` — ${words(c.commerce.reason)}`:''}</li><li><strong>UCP</strong> · ${words(c.ucp.state)}${c.ucp.state==='blocked'?` — ${words(c.ucp.reason)}`:''}</li></ul>${c.ucp.state==='enabled'?`<p class="muted">UCP capabilities</p><ul>${c.ucp.capabilities.map(name=>`<li class="mono">${escape(name)}</li>`).join('')}</ul>`:''}`:unavailable(capabilities as {ok:false;error:string})}<p class="muted">Capabilities are fixed by deployment configuration. This deployment serves one retailer.</p></section>`;
  return heading+api+switches+guest+limits+caps;
}
