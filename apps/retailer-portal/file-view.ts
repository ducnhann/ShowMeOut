import {portalTime,vnd,ui,language,messages} from './i18n/preferences.ts';
import {z} from 'zod';
import {cancelForm} from './switch-view.ts';
import {FileColumnsSchema,fileFields,templateColumns,type FileField} from '../../packages/contracts/catalog-file.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const errorSchema=z.object({row:z.number().int(),field:z.string().max(40).optional(),code:z.string().max(80)});
const fileSchema=z.object({id:z.uuid(),state:z.string().max(20),outcomeCode:z.string().max(120).nullable(),mode:z.enum(['partial','full_snapshot']),
  exportedAt:z.iso.datetime().nullable(),uploadedAt:z.iso.datetime(),total:z.number().int(),headers:z.array(z.string().max(200)).max(100),columns:FileColumnsSchema.nullable(),
  errorCount:z.number().int(),errors:z.array(errorSchema).max(50),mappingApproved:z.boolean(),fixedColumns:z.boolean()});
export const CatalogFileSchema=z.object({file:fileSchema.nullable()});
export const CatalogFeedSchema=z.object({replaces:z.boolean(),source:z.object({id:z.uuid(),state:z.enum(['draft','active','paused','disabled']),url:z.string().max(2048),mode:z.enum(['partial','full_snapshot']),
  observedColumn:z.string().max(200).nullable(),refreshSeconds:z.number().int(),hasSecret:z.boolean()}).nullable(),file:fileSchema.nullable()});
export type FeedData=FileData&{replaces?:boolean;source?:z.infer<typeof CatalogFeedSchema>['source']};
const example=z.object({id:z.string(),title:z.string(),price:z.number().nullable(),url:z.string().max(4096).optional(),was:z.number().nullable().optional()});
const groups=['new','updated','unchanged','removed'] as const;
export const FilePreviewSchema=z.object({previewId:z.uuid(),counts:z.object({rows:z.number(),valid:z.number(),existing:z.number(),new:z.number(),updated:z.number(),unchanged:z.number(),removed:z.number(),invalid:z.number()}),
  examples:z.object({new:z.array(example),updated:z.array(example),unchanged:z.array(example),removed:z.array(example)}),errors:z.array(errorSchema).max(50),errorCount:z.number().int(),
  blockers:z.array(z.string().max(80)).max(20),repeated:z.object({observedAt:z.string().nullable()}).nullable(),replaces:z.boolean()});
export const FileRowsSchema=z.object({previewId:z.uuid(),rows:z.array(z.union([z.string(),errorSchema]))});
export type FileData={file?:NonNullable<z.infer<typeof CatalogFileSchema>['file']>;preview?:z.infer<typeof FilePreviewSchema>;error?:string;unavailable?:true};

export const fieldNames=():Record<FileField,string>=>({ma_san_pham:ui().productID,ma_bien_the:ui().variantID,ten:ui().name,gia_ban:ui().priceVND,ton_kho:ui().stock,url:ui().productURL,anh:ui().imageURL,
  ten_san_pham:ui().sharedProductName,danh_muc:ui().category,kich_co:ui().size,mau:ui().color});
const optionalFields:FileField[]=['ten_san_pham','danh_muc','kich_co','mau'];
// Row errors, refusals of the whole file, and outcomes.
export const fileErrors=():Record<string,string>=>({
  invalid_price:ui().useWholeVNDForExample150000,unknown_stock_label:ui().stockValueMatchesNeitherSelectedLabel,missing_value:ui().missingValue,invalid_value:ui().invalidValue,
  https_required:ui().urlsMustStartWithHttps,duplicate_variant:ui().duplicateVariantIDInFile,deleted_identifier:ui().removedIDsCannotBeReused,product_changed:ui().thisVariantBelongsToAnotherProduct,
  row_too_long:ui().rowExceeds8KB,wrong_column_count:ui().columnCountDiffersFromHeader,
  file_required:ui().chooseACSVFile,file_too_large:ui().fileExceeds10MB,file_encoding:ui().fileIsNotUTF8In,header_required:ui().theFirstRowMustContainColumn,
  invalid_header:ui().duplicateOrOverlyLongColumnName,too_many_columns:ui().fileExceeds100Columns,too_many_rows:ui().fileExceeds10000Rows,file_empty:ui().fileHasNoDataRows,malformed_quotes:ui().unmatchedDoubleQuotesInFile,
  export_time_required:ui().enterTheExportTimeOrSelect,export_time_ambiguous:ui().chooseEitherATimeOrThe,export_time_in_future:ui().exportTimeIsInTheFuture,
  import_in_progress:ui().waitForTheCurrentImportTo,file_already_decided:ui().fileAlreadyProcessedUploadANew,missing_columns:ui().aSelectedColumnIsMissing,columns_required:ui().chooseAColumnForEachField,
  upload_expired:ui().fileIsOver24HoursOld,source_superseded:ui().sourceSettingsChangedUploadTheFile,preview_required:ui().previewBeforeConfirming,
  preview_outdated:ui().theCatalogChangedAfterPreviewNothing,mapping_not_approved:ui().confirmYourColumnSelection,
  acknowledge_removals_required:ui().confirmTheRemovalCount,attestation_required:ui().confirmThisIsANewExport,
  no_valid_rows:ui().noValidRows,unidentified_rows:ui().someVariantIDsAreUnreadableSo,catalog_too_large:ui().catalogWouldExceed10000Variants,
  older_observation:ui().catalogDataIsAsRecentAs,undated_replay:ui().contentAlreadyImported,full_baseline_required:ui().afterSkippingAFileChooseReplace,
  full_file_required_to_replace:ui().toSwitchFromAnotherSourceTo,invalid_replacement:ui().allRowsMustBeValidWhen,
  shop_busy:ui().aCatalogImportIsRunningTry,rate_limited:ui().tooManyRequestsTryAgainIn,
  unauthorized:ui().accessDeniedCheckTheAuthorizationValue,unreachable:ui().connectionFailedCheckTheDomainAnd,
  timeout:ui().theServerWasTooSlowRetry,invalid_snapshot:ui().useADirectCSVOrJSON,
  invalid_source_json:ui().invalidJSONFormatSeeDocsFEED,incomplete_snapshot:ui().rowCountDiffersFromTheDeclared,observed_column_missing:ui().exportTimeColumnNotFound,
  inconsistent_observation:ui().allRowsMustHaveTheSame,invalid_observation:ui().useATimeLike202612,
  full_needs_total:ui().onlyJSONWithADeclaredRow,
  source_not_configured:ui().sourceNoLongerExistsEnterThe,replacement_not_needed:ui().noSourceToReplaceRunA,mapping_not_found:ui().selectAndConfirmColumnsForThe,
  missing_fields:ui().selectedColumnMissingFromNewSource,approval_revoked:ui().youNoLongerHavePermissionTo,activation_required:ui().feedIsRunningContactShowMeOutTo,
  same_revision_conflict:ui().fileContentsChangedWithoutANew,
  replaced_by_upload:ui().replacedByANewerFile,invalid_input:ui().invalidSubmissionCheckYourEntries});
const message=(code:string)=>{
  const vi=language()==='vi';
  const hint=code==='action_in_progress'?(vi?'Đang xử lý yêu cầu trước':'Previous request in progress'):
    fileErrors()[code]??(vi?'Chưa xác nhận được kết quả. Kiểm tra trạng thái trước khi gửi lại.':'Outcome unknown. Check status before resubmitting.');
  return `${escape(hint)} <span class="muted">(${escape(code)})</span>`;
};
const money=(value:number|null|undefined)=>value==null?ui().checkPriceInStore:vnd(value);
const modes=()=>({partial:ui().updateProductsInTheFileAnd,
  full_snapshot:ui().replaceEntireCatalogMissingProductsWill});

// The form's time is Vietnam time. Never guessed: the shop states it or says it does not know.
export function exportTime(value:string|undefined,unknown:boolean){
  if(unknown)return 'unknown';
  return value&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)?(value.length===16?value+':00':value)+'+07:00':undefined;
}

// A file waiting for a decision, or what became of the last one. A scheduled feed's first file is reviewed the same way.
function review({file,preview}:FileData,csrf:string,feed=false){
  const id=file?`<input type="hidden" name="id" value="${file.id}">${feed?'<input type="hidden" name="back" value="feed">':''}`:'';
  const check=(name:string,text:string,value='on')=>`<label class="confirm"><input required type="checkbox" name="${name}" value="${value}"> <span>${text}</span></label>`;
  const errorTable=(errors:z.infer<typeof errorSchema>[],count:number,link='')=>!count?'':`<details open><summary>${count} ${ui().fileErrors}</summary><div class="table-scroll"><table><thead><tr><th>${ui().row}</th><th>${ui().column}</th><th>${ui().error}</th></tr></thead><tbody>${errors.map(e=>
    `<tr><td>${e.row}</td><td>${escape(fieldNames()[e.field as FileField]??'')}</td><td>${message(e.code)}</td></tr>`).join('')}</tbody></table></div>${link}</details>`;

  function decided(f:NonNullable<FileData['file']>,facts:string){
    const status=({queued:ui().fileConfirmedAndQueuedReloadFor,active:ui().latestFileImportedNewProductsAwait,
      confirmed:ui().thisFileWasConfirmedUnderThe,
      rejected:ui().latestFileNotImportedCatalogUnchanged,skipped:ui().latestFileSkipped,expired:ui().latestFileExpired,blocked:ui().importFailedAfterThreeAttempts} as Record<string,string>)[f.state];
    if(feed&&f.state==='active')return '';
    const recover=f.state!=='blocked'?'':`<form method="post" action="/actions/file-retry">${csrf}${id}<button>${ui().retry}</button></form><details><summary>${ui().skipThisFile}</summary>${feed?'':`<p class="muted">${ui().theNextFileMustReplaceThe}</p>`}
      <form method="post" action="/actions/file-skip">${csrf}${id}<label>${ui().reason}<input required name="reason" maxlength="200"></label>${check('confirm',ui().iUnderstandThisCannotBeUndone)}<button>${ui().skip}</button></form></details>`;
    return `<article id="${feed?'feed':'file'}-status"><h3>${ui().latestFile}</h3>${facts}<p role="status">${status??escape(f.state)}${f.outcomeCode&&['rejected','blocked'].includes(f.state)?' '+message(f.outcomeCode):''}</p>${recover}</article>`;
  }
  function waiting(f:NonNullable<FileData['file']>,facts:string){
    const saved=f.columns??{columns:Object.fromEntries(fileFields.filter(x=>f.headers.includes(x)).map(x=>[x,x])) as Partial<Record<FileField,string>>,inStock:templateColumns.inStock,outOfStock:templateColumns.outOfStock};
    const select=(field:FileField)=>{const extra=optionalFields.includes(field);
      return `<label>${fieldNames()[field]}${extra?` ${ui().optional}`:''}<select ${extra?'':'required '}name="${field}"><option value="">${extra?ui().none:ui().chooseColumn}</option>${f.headers.filter(Boolean).map(h=>`<option value="${escape(h)}" ${saved.columns[field]===h?'selected':''}>${escape(h)}</option>`).join('')}</select></label>`};
    const columns=`<form method="post" action="/actions/file-columns">${csrf}${id}<div class="fields">${fileFields.map(select).join('')}
      <label>${ui().inStockLabelInFile}<input required name="inStock" maxlength="80" value="${escape(saved.inStock)}"></label><label>${ui().outOfStockLabelInFile}<input required name="outOfStock" maxlength="80" value="${escape(saved.outOfStock)}"></label></div><p><button>${ui().saveColumnsAndPreview}</button></p></form>`;
    const start=`<article id="${feed?'feed':'file'}-preview" tabindex="-1"><p role="status">${ui().fileAwaitingConfirmation}</p>${facts}`;
    if(!f.columns||!preview)return start+(f.columns?'':`<p>${ui().matchEachFieldToAColumn}</p>`)+errorTable(f.errors,f.errorCount)+(f.fixedColumns?'':columns)+'</article>';
    const c=preview.counts,names={new:ui().newProducts,updated:ui().changed,unchanged:ui().unchanged,removed:ui().removed};
    const download=(list:string,text:string)=>`<p><a href="/catalog/file/${f.id}/${list}.csv">${text}</a></p>`;
    const numbers=`<div class="metric-grid">${([...groups,'invalid'] as const).map(g=>`<div><p class="muted">${g==='invalid'?ui().invalidRows:names[g]}</p><p class="metric">${c[g]}</p></div>`).join('')}</div>`;
    const lists=groups.filter(g=>c[g]).map(g=>`<details ${g==='removed'?'open':''}><summary>${names[g]}: ${c[g]}</summary><div class="table-scroll"><table><caption>${preview.examples[g].length} ${ui().firstVariants}</caption><thead><tr><th>${ui().variantID}</th><th>${ui().name}</th><th>${ui().price}</th></tr></thead><tbody>${preview.examples[g].map(e=>
      `<tr><td class="mono">${escape(e.id)}</td><td>${escape(e.title)}</td><td>${e.was!=null&&e.was!==e.price?`<s>${money(e.was)}</s> `:''}${e.price===null&&e.url?.startsWith('https://')?`<a href="${escape(e.url)}" rel="noopener noreferrer" target="_blank">${money(null)}</a>`:money(e.price)}</td></tr>`).join('')}</tbody></table></div>${g==='removed'?download('removals',ui().downloadFullList):''}</details>`).join('');
    const problems=errorTable(preview.errors,preview.errorCount,download('errors',ui().downloadErrors))+(c.invalid?`<p class="muted">${ui().invalidRowsAreSkippedExistingProducts}</p>`:'');
    const confirm=preview.blockers.length?`<div class="alert" role="status">${preview.blockers.map(b=>`<p>${message(b)}</p>`).join('')}</div>`:
      `<form method="post" action="/actions/file-confirm">${csrf}${id}<input type="hidden" name="previewId" value="${preview.previewId}">`+
      (f.mappingApproved?'':check('approve',f.fixedColumns?ui().theseDetailsMatchMyProducts:ui().theseColumnsMatchMyData))+
      (f.mode==='full_snapshot'?check('removals',c.removed?`${ui().iAgreeToRemove} ${c.removed} ${ui().variantsAndUnderstandTheirIDsCannot}`:ui().iUnderstandThisReplacesTheEntire,String(c.removed)):'')+
      (preview.repeated?check('attest',`${ui().contentMatchesTheImportedFile}${preview.repeated.observedAt?` ${ui().exportedAt} `+portalTime(preview.repeated.observedAt)+')':''}${ui().iConfirmThisIsANew}`):'')+
      `<button>${preview.replaces?ui().confirmSourceChange:ui().confirmImport}</button></form>`;
    return start+(preview.replaces?`<p class="notice">${ui().thisFileWillReplaceYourCurrent}</p>`:'')+numbers+lists+problems+confirm+(f.fixedColumns?'':`<details><summary>${ui().editColumns}</summary>${columns}</details>`)+'</article>';
  }
  const facts=file?`<p>${file.total} ${ui().rows} ${file.mode==='partial'?ui().updateFromFile:ui().replaceEntireCatalog} · ${file.exportedAt?`${ui().exportTimeLabel} `+portalTime(file.exportedAt):ui().unknownExportTime}</p>`:'';
  return !file?'':isOpen(file)?waiting(file,facts):decided(file,facts);
}
const isOpen=(file:FileData['file'])=>!!file&&['staged','previewed'].includes(file.state),isBusy=(file:FileData['file'])=>!!file&&['queued','blocked'].includes(file.state);
const style=(id:string)=>`<style>#${id} .confirm{display:flex;gap:8px;align-items:flex-start;margin:12px 0;font-weight:400;font-size:15px}#${id} .confirm input{flex:none;width:auto;min-height:0;margin:5px 0 0;padding:0}#${id} th{white-space:nowrap}#${id} legend{font-weight:600;font-size:13px;margin-top:14px}#${id} form>label:not(.confirm){margin-top:12px}</style>`;

export function fileStep({file,preview}:FileData){
  if(isBusy(file))return file?.state==='blocked'?'blocked':'waiting';
  if(isOpen(file))return preview?'confirm':'mapping';
  return 'setup';
}
function fileTitle(data:FileData,setup:string){
  const step=fileStep(data);
  return step==='setup'?setup:messages().wizard[step];
}
export function fileView(data:FileData,csrf:string,replaces=false){
  const {file,error,unavailable}=data,open=isOpen(file),busy=isBusy(file);
  const uploadForm=(unknown:boolean)=>`<form method="post" action="/actions/file-upload" enctype="multipart/form-data">${csrf}
    ${unknown?'<input type="hidden" name="unknown" value="on">':`<label>${ui().exportTimeVietnamTime}<input required type="datetime-local" name="exportedAt"></label>`}
    <label>${ui().csvFileUpTo10MB}<input required type="file" name="file" accept=".csv,text/csv"></label>
    <fieldset><legend>${ui().importMethod}</legend>${replaces?`<input type="hidden" name="mode" value="full_snapshot"><p class="notice">${ui().thisFileWillReplaceYourCurrent} ${modes().full_snapshot}</p>`:`<label class="confirm"><input type="radio" name="mode" value="partial" checked> <span>${modes().partial}</span></label><label class="confirm"><input type="radio" name="mode" value="full_snapshot"> <span>${modes().full_snapshot}</span></label>`}</fieldset>
    <button>${ui().uploadAndCheck}</button></form>`;
  const upload=`<p>${ui().pricesAndStockAreShownFor}</p>
    <details name="export-time"><summary>${ui().exportTimeVietnamTime}</summary>${uploadForm(false)}</details>
    <details name="export-time"><summary>${ui().iDonTKnowTheExport}</summary>${uploadForm(true)}</details>`;
  const body=unavailable?`<p role="status">${ui().fileStatusUnavailableReloadThePage}</p>`:
    review(data,csrf)+(busy?'':open?`<details><summary>${ui().replaceThisFile}</summary>${upload}</details>`:upload);
  return `${style('catalog-file')}
  <section class="card" id="catalog-file" lang="${language()}" tabindex="-1"><h2>${fileTitle(data,ui().uploadACSV)}</h2>${error?`<p class="alert" role="alert">${message(error)}</p>`:''}${open||busy?'':`<p>${ui().saveAsCSVUTF8In} <a href="/catalog/file/template.csv">${ui().template}</a>${ui().nothingIsImportedUntilYouConfirm}</p>`}${body}</section>`;
}

const intervals=()=>({900:ui().step15Minutes,1800:ui().step30Minutes,3600:ui().step1Hour,21600:ui().step6Hours,86400:ui().step1Day});
// The address of a file the shop's software exports by itself. Once confirmed, ShowMeOut reads it on the chosen schedule.
export function feedView(data:FeedData,csrf:string){
  const {source,file,error,unavailable,replaces}=data;
  const running=!!source&&source.state!=='draft',busy=isBusy(file);
  const refresh=source?.refreshSeconds??3600,known=refresh in intervals();
  const schedule=`<label>${ui().readEvery}<select name="refreshSeconds">${known?'':`<option value="${refresh}" selected>${refresh} ${ui().seconds}</option>`}${Object.entries(intervals()).map(([value,name])=>`<option value="${value}" ${Number(value)===refresh?'selected':''}>${name}</option>`).join('')}</select></label>`;
  const secret=(saved?:boolean)=>`<label>${ui().authorizationHeader}${saved?ui().leaveBlankToKeepCurrentValue:ui().optionalHint})<input type="password" name="authorization" maxlength="512" autocomplete="off" placeholder="Bearer …"></label>`;
  const fixed=source?`<input type="hidden" name="url" value="${escape(source.url)}"><input type="hidden" name="mode" value="${source.mode}"><input type="hidden" name="observedColumn" value="${escape(source.observedColumn??'')}">`:'';
  const connect=(source:FeedData['source'],replaces?:boolean)=>`<form method="post" action="/actions/feed-connect">${csrf}<label>${ui().csvOrJSONFileURL}<input required type="url" name="url" maxlength="2048" placeholder="https://shop-cua-ban.vn/export/san-pham.csv" value="${escape(source?.url)}"></label>
    ${replaces?`<input type="hidden" name="mode" value="full_snapshot"><input type="hidden" name="observedColumn" value=""><p class="notice">${ui().toReplaceAnActiveSourceUse}</p>`:`<fieldset><legend>${ui().importMethod}</legend>${(['partial','full_snapshot'] as const).map(m=>`<label class="confirm"><input type="radio" name="mode" value="${m}" ${(source?.mode??'partial')===m?'checked':''}> <span>${modes()[m]}${m==='full_snapshot'?` ${ui().onlyAvailableForJSONWithA}`:''}</span></label>`).join('')}</fieldset>`}
    <div class="fields">${replaces?'':`<label>${ui().csvExportTimeColumnOptional}<input name="observedColumn" maxlength="200" value="${escape(source?.observedColumn??'')}"></label>`}${schedule}${secret(source?.hasSecret)}</div>
    <p class="muted">${ui().keepPasswordsAndKeysOutOf}</p><p><button>${ui().saveAndTest}</button></p></form>`;
  const form=running?`<form method="post" action="/actions/feed-connect">${csrf}${fixed}<div class="fields">${schedule}${secret(source.hasSecret)}</div><p><button>${ui().saveChanges}</button></p></form><details><summary>${ui().switchToAnotherURL}</summary>${connect(null,true)}</details>`:connect(source,replaces);
  const status=running?`<p role="status">${source.state==='active'?ui().showmeoutIsReadingThisFileAutomatically:ui().feedPaused} <a href="/imports#sync-runs">${ui().viewSyncHistory}</a></p><p class="mono">${escape(source.url)}</p>`:
    source&&!error&&!file?`<p class="notice" role="status">${ui().urlSavedButNotTestedSelect}</p>`:'';
  const body=unavailable?`<p role="status">${ui().feedStatusUnavailableReloadThePage}</p>`:status+review(data,csrf,true)+(busy?'':isOpen(file)?`<details><summary>${ui().editURLOrReadAgain}</summary>${form}</details>`:form)+(replaces&&source&&!busy?cancelForm(source.id,csrf):'');
  return `${style('feed')}<section class="card" id="feed" lang="${language()}" tabindex="-1"><h2>${fileTitle(data,ui().scheduledFeed)}</h2>${error?`<p class="alert" role="alert">${message(error)}</p>`:''}${isOpen(file)||busy?'':`<p>${ui().ifYourSoftwareExportsProductsTo}</p>
  <p class="notice">${ui().pricesAndStockAppearFor15}</p>`}${body}</section>`;
}
