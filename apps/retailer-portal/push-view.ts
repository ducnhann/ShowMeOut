import {portalTime,vnd,common,ui,messages} from './i18n/preferences.ts';
import {importReason} from './imports-view.ts';
import {z} from 'zod';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const when=(at:string|null)=>at?escape(portalTime(at)):common().never;

export const IngestionKeysSchema=z.object({keys:z.array(z.object({id:z.uuid(),label:z.string().max(80),created_at:z.string(),revoked_at:z.string().nullable(),last_used_at:z.string().nullable()}))});
export const IngestSnapshotsSchema=z.object({snapshots:z.array(z.object({id:z.uuid(),origin:z.enum(['push_api','file_upload']),revision:z.number().nullable(),
  mode:z.enum(['full_snapshot','partial']),total:z.number().int(),state:z.enum(['staged','blocked']),outcome_code:z.string().max(120).nullable(),waiting:z.number().int(),
  sample:z.array(z.object({id:z.string(),title:z.string(),price:z.number()}).nullable()).max(10).optional()})).max(20)});
export type PushData={keys?:z.infer<typeof IngestionKeysSchema>['keys'];snapshots?:z.infer<typeof IngestSnapshotsSchema>['snapshots']};

// The only page that ever holds a key. It is the direct answer to the request that created it and is never stored or redirected to.
export const issuedKeyView=(key:string)=>`<div class="heading"><div><p class="eyebrow">Push API</p><h1>${ui().copyYourNewKey}</h1></div></div>
  <section class="card" id="issued-key"><p class="notice" role="status"><strong>${ui().thisKeyIsShownOnce}</strong> ${ui().storeItInYourSystemS}</p><p class="mono">${escape(key)}</p><p class="muted">${ui().sendItAs} <span class="mono">Authorization: Bearer …</span>${ui().anyoneHoldingItCanSendProducts}</p><a class="button" href="/catalog?method=push">${ui().iHaveStoredIt}</a></section>`;

export function pushView({keys,snapshots}:PushData,csrf:string,active=false){
  const form=(action:string,id:string,button:string,fields='',style='')=>`<form method="post" action="/actions/${action}">${csrf}<input type="hidden" name="id" value="${escape(id)}">${fields}<button${style}>${button}</button></form>`;
  const skip=(id:string,button:string,warning:string)=>`<details><summary>${button}</summary><p class="muted">${warning}</p>${form('push-skip',id,button,
    `<label>${ui().reason}<input required name="reason" maxlength="200"></label><label class="confirm"><input required type="checkbox" name="confirm" value="on"> ${ui().confirmIrreversible}</label>`)}</details>`;
  const staged=(snapshots??[]).filter(s=>s.state==='staged'&&s.origin==='push_api').map(s=>`<article id="staged-baseline"><div class="split"><h3>${ui().firstFullCatalog} ${s.total} ${common().variants}</h3><span class="badge">${ui().waitingForApproval}</span></div>`+
    (s.outcome_code==='awaiting_switch'?`<p role="status">${ui().youApprovedTheStandardMappingYour}</p>${form('push-compare',s.id,ui().compareCatalog)}`:
      `<p>${ui().checkTheFirstRowsApprovingAccepts}</p><div class="table-scroll"><table><caption>${ui().first} ${s.sample?.length??0} ${common().rows}</caption><thead><tr><th>${ui().variant}</th><th>${ui().title}</th><th>${ui().price}</th></tr></thead><tbody>${(s.sample??[]).map(row=>
        row?`<tr><td class="mono">${escape(row.id)}</td><td>${escape(row.title)}</td><td>${vnd(row.price)}</td></tr>`:`<tr><td colspan="3">${ui().invalidRowItWillBeQuarantined}</td></tr>`).join('')}</tbody></table></div>${form('push-approve',s.id,ui().approveStandardMappingAndImport)}`)+
    skip(s.id,ui().discardThisUpload,ui().yourSystemCanThenSendA)+'</article>').join('');
  const blocked=(snapshots??[]).filter(s=>s.state==='blocked'&&s.origin==='push_api').map(s=>`<article id="blocked-upload"><div class="split"><h3>${ui().revision} ${escape(s.revision)} ${ui().isBlocked}</h3><span class="badge">${s.waiting} ${ui().waitingBehindIt}</span></div><p class="alert">${escape(importReason(s.outcome_code??''))}</p><p>${ui().threeAttemptsFailedLaterRevisionsWait}</p>${form('push-retry',s.id,ui().retry)}${
    skip(s.id,ui().skipThisRevision,ui().itsChangesAreLostPartialUpdates)}</article>`).join('');
  const hasKey=keys?.some(k=>!k.revoked_at);
  const manage=!!keys&&!!(hasKey||staged||blocked)&&(!active||!!staged||!!blocked);
  const rows=keys?.map(k=>`<tr><td>${escape(k.label)}</td><td>${when(k.created_at)}</td><td>${when(k.last_used_at)}</td><td>${k.revoked_at?`${ui().revoked} `+when(k.revoked_at):form('push-revoke',k.id,ui().revoke,'',' class="danger"')}</td></tr>`).join('');
  return `<style>#push-api .confirm{display:flex;gap:8px;align-items:center;margin:12px 0}#push-api article h3{margin:0}#push-api td form{margin:0}#push-api .danger{background:var(--surface);color:var(--warn);border:1px solid var(--warn);padding:6px 10px;font-size:13px}</style>
  <section class="card" id="push-api" tabindex="-1"><p class="eyebrow">${ui().forDevelopers}</p><h2>Push API</h2>${staged}${blocked}
    ${!staged&&!blocked&&keys&&(!active||!hasKey)?`<p>${hasKey?messages().wizard.pushNext:messages().wizard.pushPrepare}</p><p class="muted">${ui().yourOwnSystemSendsProductsTo}</p>${hasKey?`<a class="button" href="/catalog?method=push">${messages().wizard.check}</a>`:''}`:''}
    ${active&&!staged&&!blocked?`<a href="/catalog?method=result">← ${messages().wizard.current}</a>`:''}
    ${manage?`<details><summary>${messages().wizard.keySettings}</summary>`:''}${
    keys?`${rows?`<div class="table-scroll"><table><caption>${ui().keys}</caption><thead><tr><th>${ui().name}</th><th>${ui().created}</th><th>${ui().lastUsed}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:`<p>${ui().noKeyYet}</p>`}<form method="post" action="/actions/push-key">${csrf}<label>${ui().keyName}<input required name="label" maxlength="80" placeholder="${ui().storePOS}"></label><p><button>${ui().createKey}</button></p></form>`
      :staged||blocked?'':`<p role="status">${ui().pushAPISettingsAreUnavailableRefresh}</p>`}${manage?'</details>':''}</section>`;
}
