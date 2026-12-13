import type {Status} from './view.ts';
import type {SourceHealth} from '../api/catalog-sources.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
export const QUARANTINE_DISPLAY_LIMIT=50;
const jobStates:Record<string,string>={pending:'Queued, or waiting to retry after a failed attempt.',running:'A worker holds the job lease and is reading and validating the source.',succeeded:'The snapshot was validated and its catalog generation activated.',dead:'Three attempts failed. The accepted catalog is unchanged; fix the cause and start a new import.'};
const errorCodes:Record<string,string>={source_or_validation_failure:'The catalog source could not be read or its response was rejected.',incomplete_snapshot:'The source returned an incomplete snapshot (row count mismatch, more than 10,000 rows, or an invalid revision).',duplicate_variant:'The snapshot lists the same source record more than once.',unidentifiable_record:'A source row has no usable identifier under the approved mapping.',older_snapshot:'The source revision is older than the accepted catalog.',same_revision_conflict:'The source revision matches the accepted catalog but its content differs.',activation_conflict:'Another activation changed the catalog first.',job_lease_lost:'The worker lease expired before activation.',mapping_not_approved:'The approved mapping could not be found.',catalog_not_initialized:'The catalog has not been initialized for this workspace.'};
const reasons:Record<string,string>={invalid_source_item:'The row did not pass mapping validation: a required field is missing or invalid, the price is not whole VND, a URL is not HTTPS, or the stock value matches neither availability value.'};
// Rounded down so a rate never overstates acceptance.
const rate=(accepted:number,received:number)=>received>0?`${Math.floor(accepted/received*1000)/10}%`:'—';

// Import history and data-quality report. Shows only what the worker recorded: imports exist only for activated snapshots.
const when=(at:string|null)=>at?escape(at.slice(0,16).replace('T',' '))+' UTC':'—';
export function healthView(health:SourceHealth){
  const {kind,state,lastSuccessAt,lastObservedAt,lastErrorCode,nextRunAt,offers}=health;
  if(!kind)return '<span class="muted">No catalog source connected</span>';
  const name={retailer_rest:'Retailer adapter',file_feed:'Scheduled feed',file_upload:'CSV',push_api:'Push API',kiotviet:'KiotViet'}[kind];
  return `<p><strong>${name}</strong> · ${escape(state)}</p>`+
    (lastErrorCode?`<p class="alert">Last error · ${escape(lastErrorCode)}</p>`:'')+
    `<p>${offers.total} offers · ${offers.commercialFresh} fresh prices · ${offers.commercialStale} stale prices · ${offers.descriptiveExpired} expired descriptions</p>`+
    `<p class="muted">Last success · ${when(lastSuccessAt)}<br>Last observation · ${when(lastObservedAt)}<br>Next run · ${when(nextRunAt)}</p>`;
}
export function importsView(status?:Status,health?:SourceHealth){
  const imports=status?.imports??[],jobs=status?.jobs??[],latest=imports[0];
  const active=status?.catalog?.activated_at?status.catalog.generation:undefined;
  let html='<div class="heading"><div><p class="eyebrow">Catalog</p><h1>Import history</h1><p class="muted">Every activated catalog snapshot, the worker jobs behind them, and what was quarantined.</p></div><a class="refresh" href="/imports">Refresh history</a></div>';
  if(health)html+='<section class="card" id="source-health"><h2>Catalog sync</h2>'+healthView(health)+'</section>';
  html+=`<section class="card" id="imports"><h2>Recent imports</h2><p class="muted">Each row is a snapshot the worker validated and activated as a new catalog generation. Failed attempts do not create a row; see import jobs below. Acceptance rate is accepted ÷ received, rounded down.</p>${imports.length?`<div class="table-scroll"><table><caption>Last ${imports.length} imports, newest first</caption><thead><tr><th>Time</th><th>Generation</th><th>Received</th><th>Accepted</th><th>Quarantined</th><th>Acceptance rate</th><th>Catalog</th></tr></thead><tbody>${imports.map(row=>`<tr><td>${escape(row.created_at)}</td><td>${escape(row.generation)}</td><td>${escape(row.received)}</td><td>${escape(row.accepted)}</td><td>${escape(row.quarantined)}</td><td>${rate(row.accepted,row.received)}</td><td>${row.generation===active?'<span class="badge ok">Active</span>':'Superseded'}</td></tr>`).join('')}</tbody></table></div>`:'<p>No imports yet. Approve a mapping and start an import from catalog connection.</p>'}</section>`;
  html+=`<section class="card" id="jobs"><h2>Import jobs</h2><dl>${Object.entries(jobStates).map(([state,text])=>`<dt><strong>${state}</strong></dt><dd class="muted">${text}</dd>`).join('')}</dl>${jobs.length?`<div class="table-scroll"><table><caption>Last ${jobs.length} import jobs</caption><thead><tr><th>Job</th><th>State</th><th>Attempts</th><th>Error code</th></tr></thead><tbody>${jobs.map(job=>`<tr><td class="mono">${escape(job.id)}</td><td>${escape(job.state)}${job.state==='pending'&&job.error_code&&job.available_at?`<br><span class="muted">Retry not before ${escape(job.available_at)}</span>`:''}</td><td>${escape(job.attempts)}</td><td>${job.error_code?`<span class="mono">${escape(job.error_code)}</span>${errorCodes[job.error_code]?`<br><span class="muted">${escape(errorCodes[job.error_code])}</span>`:''}`:'—'}</td></tr>`).join('')}</tbody></table></div><p class="muted">An error code is the most recent failure; a job that later succeeded may still show it.</p>`:'<p>No import jobs yet.</p>'}</section>`;
  html+=`<section class="card" id="quality"><h2>Data quality report</h2>`;
  if(!latest)html+='<p>No import has run yet, so there is nothing to report.</p>';
  else if(!latest.quarantined)html+=`<p role="status">The latest import (generation ${escape(latest.generation)}) quarantined no records. All ${escape(latest.received)} received rows were accepted.</p>`;
  else{
    const records=status!.quarantine.filter(row=>row.import_id===latest.id).slice(0,QUARANTINE_DISPLAY_LIMIT),hidden=latest.quarantined-records.length;
    html+=`<p role="status">The latest import (generation ${escape(latest.generation)}, ${escape(latest.created_at)}) quarantined ${escape(latest.quarantined)} of ${escape(latest.received)} received rows. Quarantined rows are left out of the catalog; fix the source data or the field mapping, then import again.</p>`;
    html+=status!.quarantineReasons?.length?`<div class="table-scroll"><table><caption>Quarantined records by reason</caption><thead><tr><th>Reason</th><th>Records</th><th>What it means</th></tr></thead><tbody>${status!.quarantineReasons.map(row=>`<tr><td class="mono">${escape(row.reason)}</td><td>${escape(row.count)}</td><td>${escape(reasons[row.reason]??'')}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">Reason counts were not reported.</p>';
    html+=records.length?`<div class="table-scroll"><table><caption>Quarantined records</caption><thead><tr><th>Source ID</th><th>Reason</th></tr></thead><tbody>${records.map(row=>`<tr><td class="mono">${escape(row.source_id)}</td><td class="mono">${escape(row.reason)}</td></tr>`).join('')}</tbody></table></div>`:'<p>No quarantined records were returned for this import.</p>';
    if(hidden>0)html+=`<p role="status">${hidden} more quarantined ${hidden===1?'record':'records'} not shown.</p>`;
  }
  html+='<p><a href="/catalog">Fix field mapping in catalog connection →</a></p></section>';
  return html;
}
