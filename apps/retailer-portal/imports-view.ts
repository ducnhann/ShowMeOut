import {portalTime,sourceState,common,ui,language} from './i18n/preferences.ts';
import {fileErrors} from './file-view.ts';
import type {Status} from './view.ts';
import type {HealthState,SourceHealth} from '../api/catalog-sources.ts';
import type {SyncRuns} from '../api/sync-runs.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
export const QUARANTINE_DISPLAY_LIMIT=50;
const jobStates=():Record<string,string>=>({pending:ui().queuedOrWaitingToRetryAfter,running:ui().aWorkerHoldsTheJobLease,succeeded:ui().theSnapshotWasValidatedAndIts,dead:ui().threeAttemptsFailedTheAcceptedCatalog});
const errorCodes=():Record<string,string>=>({source_or_validation_failure:ui().theCatalogSourceCouldNotBe,incomplete_snapshot:ui().theSourceReturnedAnIncompleteSnapshot,duplicate_variant:ui().theSnapshotListsTheSameSource,unidentifiable_record:ui().aSourceRowHasNoUsable,older_snapshot:ui().theSourceRevisionIsOlderThan,same_revision_conflict:ui().theSourceRevisionMatchesTheAccepted,activation_conflict:ui().anotherActivationChangedTheCatalogFirst,job_lease_lost:ui().theWorkerLeaseExpiredBeforeActivation,mapping_not_approved:ui().theApprovedMappingCouldNotBe,catalog_not_initialized:ui().theCatalogHasNotBeenInitialized});
const reasons=():Record<string,string>=>({invalid_source_item:ui().theRowDidNotPassMapping});
export const importReason=(code:string)=>reasons()[code]??errorCodes()[code]??fileErrors()[code]??code;
// Rounded down so a rate never overstates acceptance.
const rate=(accepted:number,received:number)=>received>0?`${Math.floor(accepted/received*1000)/10}%`:'—';

// Import history and data-quality report. Shows only what the worker recorded: imports exist only for activated snapshots.
const when=(at:string|null)=>at?escape(portalTime(at)):'—';
export const healthNames=():Record<HealthState,string>=>({never_synced:ui().neverSynced,paused:ui().paused,failing:ui().failing,expired:ui().expired,stale:ui().pricesOutOfDate,degraded:ui().partlyOutOfDate,healthy:ui().healthy});
// Shown on every page of the shop until the state changes. One change, one banner.
const alerts=():Partial<Record<HealthState,string>>=>({
  failing:ui().theLastThreeReadsFailedCatalog,
  expired:ui().allDescriptionsHaveExpiredBuyersCan,
  stale:ui().mostProductsShowCheckPriceIn});
export const alertBanner=(health?:SourceHealth)=>health?.alert&&alerts()[health.alert.status]?`<p class="alert" id="source-alert" role="status" lang="${language()}">${alerts()[health.alert.status]} <a href="/imports#source-health">${ui().viewSyncHistory}</a></p>`:'';
export function healthView(health:SourceHealth){
  const {kind,state,status,failedAttempts,overdue,lastSuccessAt,lastObservedAt,lastErrorCode,nextRunAt,offers}=health;
  if(!kind)return `<span class="muted">${ui().noCatalogSourceConnected}</span>`;
  const name={retailer_rest:ui().retailerAdapter,file_feed:ui().scheduledFeedName,file_upload:'CSV',push_api:'Push API',kiotviet:'KiotViet'}[kind];
  return `<p><strong>${name}</strong> · ${escape(sourceState(state))} <span class="badge ${status==='healthy'?'ok':''}">${status?healthNames()[status]:''}</span></p>`+
    `<p>${ui().readingTheSource} ${failedAttempts?`${failedAttempts===3?ui().threeOrMore:failedAttempts} ${common().failedAttempts}`:lastSuccessAt?common().working:ui().notTriedYet}${overdue?` ${ui().laterThanExpected}`:''}</p>`+
    (lastErrorCode?`<p class="alert">${ui().lastError} ${escape(importReason(lastErrorCode))}</p>`:'')+
    `<p>${offers.total} ${ui().offers} ${offers.commercialFresh} ${ui().freshPrices}${rate(offers.commercialFresh,offers.total)}) · ${offers.commercialStale} ${ui().stalePrices} ${offers.descriptiveExpired} ${ui().expiredDescriptions}</p>`+
    `<p class="muted">${ui().lastSuccessfulCheck} ${when(lastSuccessAt)}<br>${ui().lastDataObservation} ${when(lastObservedAt)}<br>${ui().nextRun} ${when(nextRunAt)}</p>`;
}
const outcomes=()=>({success:ui().imported,partial:ui().importedSomeRowsQuarantined,not_modified:ui().nothingNew,failed:ui().failed,rejected:ui().refused} as const);
function runsView({runs,offers}:SyncRuns){
  return `<section class="card" id="sync-runs"><h2>${ui().syncHistory}</h2><p class="muted">${ui().everyAttemptToReadTheSource}</p>${runs.length?`<div class="table-scroll"><table class="wide"><caption>${ui().last} ${runs.length} ${ui().attemptsNewestFirst}</caption><thead><tr><th>${ui().started}</th><th>${ui().result}</th><th>${ui().rowCount}</th><th>${ui().dataObserved}</th></tr></thead><tbody>${runs.map(r=>
    `<tr><td>${when(r.startedAt)}</td><td><span class="badge ${['success','not_modified'].includes(r.outcome)?'ok':''}">${outcomes()[r.outcome]}</span>${r.errorCode?`<br><span class="mono">${escape(importReason(r.errorCode))}</span>`:''}</td><td>${r.total===null?'—':r.accepted===null?r.total:`${r.accepted} ${common().of} ${r.total}`}${r.hasRowErrors?`<br><a href="/imports/${r.id}/quarantine.csv">${ui().downloadRowErrors}</a>`:''}</td><td>${when(r.observedAt)}</td></tr>`).join('')}</tbody></table></div>`:`<p>${ui().theSourceHasNotBeenRead}</p>`}</section>`+
    (offers.length?`<section class="card" id="stale-offers"><h2>${ui().offersWithoutACurrentPrice}</h2><p class="muted">${ui().staleOfferHelp}</p><div class="table-scroll"><table><caption>${ui().first} ${offers.length}${ui().expiredOnesFirst}</caption><thead><tr><th>${ui().variant}</th><th>${ui().title}</th><th>${ui().state}</th><th>${ui().dataObserved}</th></tr></thead><tbody>${offers.map(o=>
    `<tr><td class="mono">${escape(o.id)}</td><td>${escape(o.title)}</td><td>${o.status==='expired'?ui().expired:ui().priceHidden}</td><td>${when(o.observedAt)}</td></tr>`).join('')}</tbody></table></div></section>`:'');
}
export function importsView(status?:Status,health?:SourceHealth,sync?:SyncRuns,shop=false){
  const imports=status?.imports??[],jobs=status?.jobs??[],latest=imports[0];
  const active=status?.catalog?.activated_at?status.catalog.generation:undefined;
  let html=`<div class="heading"><div><p class="eyebrow">${ui().catalog}</p><h1>${ui().importHistory}</h1><p class="muted">${ui().everyActivatedCatalogSnapshotTheWorker}</p></div><a class="refresh" href="/imports">${ui().refreshHistory}</a></div>`;
  if(shop&&(!health||!sync))html+=`<p role="status">${!health?ui().catalogSync:''} ${!sync?ui().syncHistory:''} · ${language()==='vi'?'Chưa tải được':'Unavailable'} <a href="/imports">${ui().refreshHistory}</a></p>`;
  if(health)html+=`<section class="card" id="source-health"><h2>${ui().catalogSync}</h2>`+healthView(health)+'</section>';
  if(sync)html+=runsView(sync);
  if(!status)return html+`<p role="alert">${language()==='vi'?'Chưa tải được lịch sử nhập.':'Import history unavailable.'} <a href="/imports">${ui().refreshHistory}</a></p>`;
  if(!imports.length&&!jobs.length&&!status.catalog&&(!shop||health&&sync&&!health.kind&&!sync.runs.length))
    return html+`<section class="card"><p>${ui().noImportHasRunYetSo}</p><a class="button" href="/catalog">${ui().catalogConnection}</a></section>`;
  html+=`<section class="card" id="imports"><h2>${ui().recentImports}</h2><p class="muted">${ui().eachRowIsASnapshotThe}</p>${imports.length?`<div class="table-scroll"><table><caption>${ui().last} ${imports.length} ${ui().importsNewestFirst}</caption><thead><tr><th>${ui().time}</th><th>${ui().generation}</th><th>${ui().received}</th><th>${ui().accepted}</th><th>${ui().quarantined}</th><th>${ui().acceptanceRate}</th><th>${ui().catalog}</th></tr></thead><tbody>${imports.map(row=>`<tr><td>${when(row.created_at)}</td><td>${escape(row.generation)}</td><td>${escape(row.received)}</td><td>${escape(row.accepted)}</td><td>${escape(row.quarantined)}</td><td>${rate(row.accepted,row.received)}</td><td>${row.generation===active?`<span class="badge ok">${ui().active}</span>`:ui().superseded}</td></tr>`).join('')}</tbody></table></div>`:`<p>${ui().noImportsYetApproveAMapping}</p>`}</section>`;
  const jobsPanel=`<details class="card" id="jobs"><summary>${ui().importJobs}</summary><dl>${Object.entries(jobStates()).map(([state,text])=>`<dt><strong>${state}</strong></dt><dd class="muted">${text}</dd>`).join('')}</dl>${jobs.length?`<div class="table-scroll"><table><caption>${ui().last} ${jobs.length} ${ui().jobCount}</caption><thead><tr><th>${ui().job}</th><th>${ui().state}</th><th>${ui().attempts}</th><th>${ui().errorCode}</th></tr></thead><tbody>${jobs.map(job=>`<tr><td class="mono"><details><summary>${escape(job.id.slice(0,8))}…</summary>${escape(job.id)}</details></td><td>${escape(sourceState(job.state))}${job.state==='pending'&&job.error_code&&job.available_at?`<br><span class="muted">${ui().retryNotBefore} ${when(job.available_at)}</span>`:''}</td><td>${escape(job.attempts)}</td><td>${job.error_code?`<span class="mono">${escape(job.error_code)}</span>${errorCodes()[job.error_code]?`<br><span class="muted">${escape(errorCodes()[job.error_code])}</span>`:''}`:'—'}</td></tr>`).join('')}</tbody></table></div><p class="muted">${ui().anErrorCodeIsTheMost}</p>`:`<p>${ui().noImportJobsYet}</p>`}</details>`;
  html+=`<section class="card" id="quality"><h2>${ui().dataQualityReport}</h2>`;
  if(!latest)html+=`<p>${ui().noImportHasRunYetSo}</p>`;
  else if(!latest.quarantined)html+=`<p role="status">${ui().theLatestImportGeneration} ${escape(latest.generation)}${ui().quarantinedNoRecordsAll} ${escape(latest.received)} ${ui().receivedRowsWereAccepted}</p>`;
  else{
    const records=status!.quarantine.filter(row=>row.import_id===latest.id).slice(0,QUARANTINE_DISPLAY_LIMIT),hidden=latest.quarantined-records.length;
    html+=`<p role="status">${ui().theLatestImportGeneration} ${escape(latest.generation)}, ${when(latest.created_at)}${ui().quarantinedCount} ${escape(latest.quarantined)} ${common().of} ${escape(latest.received)} ${ui().receivedRowsQuarantinedRowsAreLeft}</p>`;
    html+=status!.quarantineReasons?.length?`<div class="table-scroll"><table><caption>${ui().quarantinedRecordsByReason}</caption><thead><tr><th>${ui().reason}</th><th>${ui().records}</th><th>${ui().whatItMeans}</th></tr></thead><tbody>${status!.quarantineReasons.map(row=>`<tr><td class="mono">${escape(row.reason)}</td><td>${escape(row.count)}</td><td>${escape(reasons()[row.reason]??'')}</td></tr>`).join('')}</tbody></table></div>`:`<p class="muted">${ui().reasonCountsWereNotReported}</p>`;
    html+=records.length?`<div class="table-scroll"><table><caption>${ui().quarantinedRecords}</caption><thead><tr><th>${ui().sourceID} · ${language()==='vi'?'Tra mã trong nguồn':'Find this ID in the source'}</th><th>${ui().reason}</th></tr></thead><tbody>${records.map(row=>`<tr><td class="mono">${escape(row.source_id)}</td><td class="mono">${escape(row.reason)}</td></tr>`).join('')}</tbody></table></div>`:`<p>${ui().noQuarantinedRecordsWereReturnedFor}</p>`;
    if(hidden>0)html+=`<p role="status">${hidden} ${ui().moreQuarantined} ${language()==='en'?(hidden===1?'record ':'records '):''}${ui().notShown}</p>`;
  }
  html+=`<p><a href="/catalog">${ui().fixFieldMappingInCatalogConnection}</a></p></section>`;
  return html+jobsPanel;
}
