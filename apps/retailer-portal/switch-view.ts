import {ui,language} from './i18n/preferences.ts';
import {z} from 'zod';
import {fileErrors} from './file-view.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
export const ReviewSchema=z.object({sourceId:z.uuid(),kind:z.string().max(40),previewId:z.uuid(),mappingId:z.uuid(),current:z.boolean(),removed:z.number().int(),
  counts:z.object({total:z.number().int(),matched:z.number().int(),added:z.number().int()}),examples:z.array(z.object({id:z.string(),title:z.string()})).max(50)});
export type SwitchData={review?:z.infer<typeof ReviewSchema>|null;error?:string};

// The file page's words for these speak of uploading a file again.
const switchErrors=():Record<string,string>=>({preview_outdated:ui().catalogChangedAfterComparisonNothingWas,
  no_valid_rows:ui().noRowsCanBeImportedFrom,
  deleted_identifier:ui().theNewSourceReusesARemoved,
  product_changed:ui().aVariantBelongsToAnotherProduct});

export const cancelForm=(sourceId:string,csrf:string)=>`<details><summary>${ui().cancelSourceChange}</summary><form method="post" action="/actions/switch-cancel">${csrf}<input type="hidden" name="sourceId" value="${escape(sourceId)}"><p class="muted">${ui().discardTheProposedSourceTheCurrent}</p><button>${ui().discardNewSource}</button></form></details>`;
// What replacing the source in use would do, and the only button that does it.
export function switchView({review,error}:SwitchData,csrf:string){
  if(!review&&!error)return '';
  const notice=error==='confirmed'?`<p class="notice" role="status">${ui().sourceChangeConfirmedShowMeOutIsImporting} <a href="/imports#sync-runs">${ui().viewResultsInSyncHistory}</a>${ui().ifYourCatalogChangedInThe}</p>`:
    error?`<p class="alert" role="alert">${escape(switchErrors()[error]??fileErrors()[error]??ui().requestFailed+error+').')}</p>`:'';
  let body='';
  if(review){
    const {counts:c,removed}=review,push=review.kind==='push_api';
    const again=`<form method="post" action="/actions/${push?'push-compare':'switch-compare'}">${csrf}<input type="hidden" name="${push?'id':'mappingId'}" value="${push?review.previewId:review.mappingId}"><button>${ui().compareAgain}</button></form>`;
    const numbers=`<div class="metric-grid">${([[ui().inNewSource,c.total],[ui().matchingExistingIDs,c.matched],[ui().newProducts,c.added],[ui().removed,removed]] as const).map(([name,n])=>`<div><p class="muted">${name}</p><p class="metric">${n}</p></div>`).join('')}</div>`;
    const list=removed?`<details${review.examples.length<=10?' open':''}><summary>${ui().removalCount} ${removed}</summary><div class="table-scroll"><table><caption>${review.examples.length} ${ui().firstVariants}</caption><thead><tr><th>${ui().variantID}</th><th>${ui().name}</th></tr></thead><tbody>${review.examples.map(e=>
      `<tr><td class="mono">${escape(e.id)}</td><td>${escape(e.title)}</td></tr>`).join('')}</tbody></table></div><p><a href="/catalog/switch/removals.csv">${ui().downloadFullList}</a></p></details>`:'';
    body=numbers+list+`<p class="muted">${ui().productsAreMatchedByExactVariant}</p>`+
      (review.current?`<form method="post" action="/actions/switch-confirm">${csrf}<input type="hidden" name="sourceId" value="${review.sourceId}"><input type="hidden" name="previewId" value="${review.previewId}">
      <label class="confirm"><input required type="checkbox" name="removals" value="${removed}"> <span>${removed?`${ui().iAgreeToRemove} ${removed} ${ui().variantsAndUnderstandTheirIDsCannot}`:ui().iUnderstandThisReplacesTheEntireAlt}</span></label><button>${ui().confirmSourceChange}</button></form><details><summary>${ui().compareAgain}</summary>${again}</details>`
      :`<p class="notice" role="status">${ui().catalogChangedAfterComparisonCompareAgain}</p>${again}`);
  }
  return `<style>#switch .confirm{display:flex;gap:8px;align-items:flex-start;margin:12px 0;font-weight:400;font-size:15px}#switch .confirm input{flex:none;width:auto;min-height:0;margin:5px 0 0;padding:0}</style><section class="card" id="switch" lang="${language()}" tabindex="-1"><h2>${ui().changeProductSource}</h2>${notice}${body}</section>`;
}
