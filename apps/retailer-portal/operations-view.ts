import {portalTime,common,ui} from './i18n/preferences.ts';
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

const localTime=(value:string)=>escape(portalTime(value));
const words=(value:string)=>escape(value.replaceAll('_',' '));
const unavailable=(fact:{ok:false;error:string})=>`<p role="status">${ui().unavailable} <span class="mono">${escape(fact.error)}</span></p>`;
const badge=(ok:boolean,text:string)=>`<span class="badge ${ok?'ok':''}">${escape(text)}</span>`;
const count=(value:number)=>new Intl.NumberFormat('en-US').format(value);

export function operationsView(data?:OperationsData,page:{eyebrow:string;title:string;refresh:string}={eyebrow:ui().deployment,title:ui().operations,refresh:'/operations'}){
  const heading=`<div class="heading"><div><p class="eyebrow">${page.eyebrow}</p><h1>${page.title}</h1><p class="muted">${ui().readOnlyHealthAndControlState}</p></div><a class="refresh" href="${page.refresh}">${ui().refresh}</a></div>`;
  if(!data)return heading+`<section class="card"><p role="status">${ui().operationsDataIsUnavailable}</p></section>`;
  const {health,ready,controls,shopping,capabilities,summary}=data;
  const api=`<section class="card" id="api-health"><div class="split"><h2>${ui().middlewareAPI}</h2>${badge(health.ok&&ready.ok,health.ok&&ready.ok?ui().healthyAndReady:!health.ok?ui().unreachable:ui().notReady)}</div><div class="metric-grid">`
    +`<div><p class="muted">${ui().health}</p>${health.ok?`<p class="metric">${ui().ok}</p><p>${ui().release} <span class="mono">${escape(health.value.release)}</span></p><p class="muted">${ui().claudeMCPCommerce} ${words(health.value.commerce)} ${ui().ucpCommerce} ${words(health.value.ucpCommerce)} ${ui().mcpAuth} ${words(health.value.mcpAuth)}</p>`:unavailable(health)}</div>`
    +`<div><p class="muted">${ui().readinessDatabaseReachable}</p>${ready.ok?`<p class="metric">${ui().ready}</p>`:unavailable(ready)}</div></div><p class="muted">${ui().checked} ${localTime(data.checkedAt)} ${ui().whenThisPageLoaded}</p></section>`;
  const switches=`<section class="card" id="commerce-controls"><h2>${ui().commerceControls}</h2><p>${ui().whenWritesAreOffForA}</p>`
    +(controls.ok?`<div class="table-scroll"><table><caption>${ui().currentStatePerCapability}</caption><thead><tr><th>${ui().capability}</th><th>${ui().writes}</th><th>${ui().lastChanged}</th><th>${ui().changedBy}</th></tr></thead><tbody>${controls.value.map(row=>`<tr><td>${escape(row.capability)}</td><td>${badge(row.writesEnabled,row.writesEnabled?ui().enabled:ui().disabled)}</td><td>${row.changedAt&&row.actor?localTime(row.changedAt):ui().neverChangedDefault}</td><td class="mono">${row.actor?escape(row.actor):'—'}</td></tr>`).join('')}</tbody></table></div>`:unavailable(controls))
    +(summary.ok?summary.value.commerceControlEvents.length?`<div class="table-scroll"><table><caption>${ui().recentSwitchChangesNewestFirst}</caption><thead><tr><th>${ui().changedAt}</th><th>${ui().capability}</th><th>${ui().writes}</th><th>${ui().changedBy}</th></tr></thead><tbody>${summary.value.commerceControlEvents.map(row=>`<tr><td>${localTime(row.changedAt)}</td><td>${escape(row.capability)}</td><td>${row.writesEnabled?ui().enabled:ui().disabled}</td><td class="mono">${escape(row.actor)}</td></tr>`).join('')}</tbody></table></div>`:`<p>${ui().noCommerceControlChangesHaveBeen}</p>`:`<p role="status">${ui().changeHistoryCouldNotBeLoaded}</p>`)
    +`<p class="muted">${ui().changedByShowsTheFirst8}</p></section>`;
  const s=shopping.ok?shopping.value:undefined;
  const guest=`<section class="card" id="shopping-status"><h2>${ui().guestShopping}</h2>${s?`<div class="metric-grid"><div><p class="muted">${ui().activeGuestSessions}</p><p class="metric">${count(s.sessions.active)}</p><p class="muted">${count(s.sessions.retained)} ${ui().retainedOf} ${count(s.limits.retainedSessions)} ${common().allowed}</p></div><div><p class="muted">${ui().admissionBucketsThisMinute}</p><p class="metric">${count(s.admission.buckets)}</p><p class="muted">${common().of} ${count(s.limits.admissionBuckets)} ${ui().busiestBucket} ${count(s.admission.busiest_bucket)} ${common().requestMany}</p></div></div>`
    +(s.operations.length?`<div class="table-scroll"><table><caption>${ui().retainedCommerceOperationsByStateLimit} ${count(s.limits.retainedOperations)}; ${count(s.limits.activeDispatches)} ${ui().concurrentDispatches}</caption><thead><tr><th>${ui().state}</th><th>${ui().operations}</th></tr></thead><tbody>${s.operations.map(row=>`<tr><td>${words(row.state)}</td><td>${count(row.count)}</td></tr>`).join('')}</tbody></table></div>`:`<p>${ui().noRetainedCommerceOperations}</p>`):unavailable(shopping as {ok:false;error:string})}<p class="muted">${ui().countsOnlyNoShopperIdentitiesSessions}</p></section>`;
  const limits=`<section class="card" id="rate-limits"><h2>${ui().requestLimits}</h2>${summary.ok?`<div class="metric-grid"><div><p class="muted">${ui().rejectedRequests}</p><p class="metric">${count(summary.value.requestLimits.rejectedRequests)}</p></div><div><p class="muted">${ui().clientsOverTheLimit}</p><p class="metric">${count(summary.value.requestLimits.limitedClients)}</p><p class="muted">${common().of} ${count(summary.value.requestLimits.clients)} ${ui().clientsSeen}</p></div></div><p class="muted">${ui().currentAndPreviousMinuteOnlyThe} ${summary.value.requestLimits.windowMinutes} ${ui().oneMinuteWindowsOf} ${summary.value.requestLimits.limitPerMinute} ${ui().requestsPerClientForNonGuest}</p>`:unavailable(summary)}</section>`;
  const c=capabilities.ok?capabilities.value:undefined;
  const caps=`<section class="card" id="capabilities"><h2>${ui().capabilities}</h2>${c?`<ul class="checklist"><li><strong>${ui().catalog}</strong> · ${words(c.catalog.state)} — ${c.catalog.backend==='snapshot_http'?ui().retailerSourceSnapshots:ui().syntheticCatalog}${c.catalog.commerceCompatibility?` · ${words(c.catalog.commerceCompatibility)}`:''}</li><li><strong>${ui().claudeMCPCommerce}</strong> · ${words(c.commerce.state)}${c.commerce.state==='blocked'?` — ${words(c.commerce.reason)}`:''}</li><li><strong>UCP</strong> · ${words(c.ucp.state)}${c.ucp.state==='blocked'?` — ${words(c.ucp.reason)}`:''}</li></ul>${c.ucp.state==='enabled'?`<p class="muted">${ui().ucpCapabilities}</p><ul>${c.ucp.capabilities.map(name=>`<li class="mono">${escape(name)}</li>`).join('')}</ul>`:''}`:unavailable(capabilities as {ok:false;error:string})}<p class="muted">${ui().capabilitiesAreFixedByDeploymentConfiguration}</p></section>`;
  return heading+api+switches+guest+limits+caps;
}
