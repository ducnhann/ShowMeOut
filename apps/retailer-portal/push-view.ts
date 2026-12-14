import {z} from 'zod';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const when=(at:string|null)=>at?escape(at.slice(0,16).replace('T',' '))+' UTC':'never';

export const IngestionKeysSchema=z.object({keys:z.array(z.object({id:z.uuid(),label:z.string().max(80),created_at:z.string(),revoked_at:z.string().nullable(),last_used_at:z.string().nullable()}))});
export const IngestSnapshotsSchema=z.object({snapshots:z.array(z.object({id:z.uuid(),origin:z.enum(['push_api','file_upload']),revision:z.number().nullable(),
  mode:z.enum(['full_snapshot','partial']),total:z.number().int(),state:z.enum(['staged','blocked']),outcome_code:z.string().max(120).nullable(),waiting:z.number().int(),
  sample:z.array(z.object({id:z.string(),title:z.string(),price:z.number()}).nullable()).max(10).optional()})).max(20)});
export type PushData={keys?:z.infer<typeof IngestionKeysSchema>['keys'];snapshots?:z.infer<typeof IngestSnapshotsSchema>['snapshots']};

// The only page that ever holds a key. It is the direct answer to the request that created it and is never stored or redirected to.
export const issuedKeyView=(key:string)=>`<div class="heading"><div><p class="eyebrow">Push API</p><h1>Copy your new key</h1></div></div>
  <section class="card" id="issued-key"><p class="notice" role="status"><strong>This key is shown once.</strong> Store it in your system's secret settings. If you lose it, revoke it and create another.</p><p class="mono">${escape(key)}</p><p class="muted">Send it as <span class="mono">Authorization: Bearer …</span>. Anyone holding it can send products for your shop.</p><a class="button" href="/catalog#push-api">I have stored it</a></section>`;

export function pushView({keys,snapshots}:PushData,csrf:string){
  const form=(action:string,id:string,button:string,fields='',style='')=>`<form method="post" action="/actions/${action}">${csrf}<input type="hidden" name="id" value="${escape(id)}">${fields}<button${style}>${button}</button></form>`;
  const skip=(id:string,button:string,warning:string)=>`<details><summary>${button}</summary><p class="muted">${warning}</p>${form('push-skip',id,button,
    '<label>Reason<input required name="reason" maxlength="200"></label><label class="confirm"><input required type="checkbox" name="confirm" value="on"> I understand this cannot be undone</label>')}</details>`;
  const staged=(snapshots??[]).filter(s=>s.state==='staged').map(s=>`<article id="staged-baseline"><div class="split"><h3>First full catalog · ${s.total} variants</h3><span class="badge">Waiting for approval</span></div>`+
    (s.outcome_code==='awaiting_switch'?`<p role="status">You approved the standard mapping. Your shop already has a catalog source. Compare the two catalogs, then confirm the replacement. The current catalog stays live until then.</p>${form('push-compare',s.id,'Compare with the current catalog')}`:
      `<p>Check the first rows. Approving accepts the standard retailer-rest-v1 columns for this source and imports the catalog. New products still wait for ShowMeOut's review.</p><div class="table-scroll"><table><caption>First ${s.sample?.length??0} rows</caption><thead><tr><th>Variant</th><th>Title</th><th>Price</th></tr></thead><tbody>${(s.sample??[]).map(row=>
        row?`<tr><td class="mono">${escape(row.id)}</td><td>${escape(row.title)}</td><td>${row.price.toLocaleString('en-US')} VND</td></tr>`:'<tr><td colspan="3">Invalid row: it will be quarantined, not published</td></tr>').join('')}</tbody></table></div>${form('push-approve',s.id,'Approve standard mapping and import')}`)+
    skip(s.id,'Discard this upload','Your system can then send a corrected full catalog with a higher revision.')+'</article>').join('');
  const blocked=(snapshots??[]).filter(s=>s.state==='blocked'&&s.origin==='push_api').map(s=>`<article id="blocked-upload"><div class="split"><h3>Revision ${escape(s.revision)} is blocked</h3><span class="badge">${s.waiting} waiting behind it</span></div><p class="alert">${escape(s.outcome_code)}</p><p>Three attempts failed. Later revisions wait so that no change is lost.</p>${form('push-retry',s.id,'Retry')}${
    skip(s.id,'Skip this revision','Its changes are lost. Partial updates are refused until your system sends a full catalog.')}</article>`).join('');
  const rows=keys?.map(k=>`<tr><td>${escape(k.label)}</td><td>${when(k.created_at)}</td><td>${when(k.last_used_at)}</td><td>${k.revoked_at?'Revoked '+when(k.revoked_at):form('push-revoke',k.id,'Revoke','',' class="danger"')}</td></tr>`).join('');
  return `<style>#push-api .confirm{display:flex;gap:8px;align-items:center;margin:12px 0}#push-api article h3{margin:0}#push-api td form{margin:0}#push-api .danger{background:#fff;color:var(--warn);border:1px solid var(--warn);padding:6px 10px;font-size:13px}</style>
  <section class="card" id="push-api" tabindex="-1"><p class="eyebrow">For developers</p><h2>Push API</h2><p>Your own system sends products to ShowMeOut over HTTPS. Prices stay visible for 15 minutes after the time you report, so send price and stock changes often.</p>${staged}${blocked}${
    keys?`${rows?`<div class="table-scroll"><table><caption>Keys</caption><thead><tr><th>Name</th><th>Created</th><th>Last used</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p>No key yet.</p>'}<form method="post" action="/actions/push-key">${csrf}<label>Key name<input required name="label" maxlength="80" placeholder="Store POS"></label><p><button>Create key</button></p></form>`
      :'<p role="status">Push API settings are unavailable. Refresh this page.</p>'}</section>`;
}
