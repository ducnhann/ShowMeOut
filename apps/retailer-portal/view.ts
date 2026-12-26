import {portalTime,vnd,sourceState,common,ui,messages,language,theme,languages} from './i18n/preferences.ts';
import {readinessView,reviewView,shopReadinessView,type ReadinessData,type ReviewData} from './readiness-view.ts';
import {fill} from './i18n/vi.ts';
import type {Sales} from '../../packages/contracts/retailer-settings.ts';
import {channelsView,type ChannelsPageData} from './channels-view.ts';
import type { Mapping } from '../../packages/contracts/catalog.ts';
import type { ClientSession } from '../demo-client/auth.ts';
import {recipientFields,type CheckoutPolicy} from '../../packages/contracts/retailer-policy.ts';
import {alertBanner,importsView} from './imports-view.ts';
import type {SyncHealth,SyncRuns} from '../api/sync-runs.ts';
import {catalogWizard,wizardStyle} from './catalog-wizard.ts';
import {type AdapterData,onboardingListView,type WizardAnswers} from './connect-view.ts';
import {type FeedData,type FileData} from './file-view.ts';
import type {OnboardingRequest} from '../api/onboarding.ts';
import {issuedKeyView,type PushData} from './push-view.ts';
import {ordersView} from './orders-view.ts';
import {codOrdersView,type CodPageData} from './cod-orders-view.ts';
import {overviewView} from './overview-view.ts';
import {operationsView,type OperationsData} from './operations-view.ts';
import type {Orders} from './commerce-pages.ts';
import {policiesView} from './policies-view.ts';
import {accessView,type AccessPageData} from './access-view.ts';
import type {Readiness} from '../../packages/contracts/readiness.ts';
import {accountName,pendingAccessView,stepStates,stepsView,termsView,vnTime} from './onboarding-view.ts';
import type {ShopList} from './platform-view.ts';
import {auditView,moderationView,sellersView,type Audit,type ModerationData,type PlatformSellers} from './platform-view.ts';
import {landingPage} from './landing-view.ts';
import type {StorePolicies} from '../../packages/contracts/store-policies.ts';

// Who reads the page decides its tabs: a retailer operator works on their own shop, the ShowMeOut super admin on the platform.
// A registered shop's workspace: only what is that shop's own.
// Until a shop has its own catalog source, its Overview says so. Catalog connection then helps it choose one.
const shopCatalogPending=(shop:string)=>`<section class="card" id="shop-catalog" lang="${language()}"><h2>${messages().overview.pendingTitle}</h2><p role="status">${fill(messages().overview.pending,{shop:`<span class="mono">${escape(shop)}</span>`})}</p><a class="button" href="/catalog">${messages().overview.connect}</a></section>`;
export const shopNav=()=>([['/',ui().overview],['/catalog',ui().catalogConnection],['/imports',ui().importHistory],['/orders',ui().orders],['/selling',ui().selling],['/policies',ui().storePolicies],['/readiness',ui().checkPreview],['/access',ui().staff],['/notices',ui().notices]] as const);
export const retailerNav=()=>([['/',ui().overview],['/catalog',ui().catalogConnection],['/imports',ui().importHistory],['/orders',ui().orders],['/checkout',ui().checkout],['/channels',ui().aiChannels],['/policies',ui().storePolicies],['/access',ui().portalAccess],['/notices',ui().notices]] as const);
// Until a shop is approved the API refuses every page but this one, so no other tab is offered.
export const pendingNav=()=>([['/access',ui().portalAccess]] as const);
export const platformNav=()=>([['/platform',ui().retailers],['/platform/catalog',ui().catalogModeration],['/platform/orders',ui().allOrders],['/platform/complaints',ui().complaints],['/platform/health',ui().connectionHealth],['/access',ui().portalAccess],['/platform/audit',ui().auditLog],['/notices',ui().notices]] as const);
// page: a page that a file of its own has written. unread: notices the reader has not seen.
export type PlatformPageData={page?:{title:string;html:string};unread?:number;cod?:CodPageData;lock?:{id:string;name:string;reason:string};saved?:boolean;policyFailure?:{status:number;issues:string[]};recovery?:{back:string;status:number;write:boolean};steps?:{readiness?:Readiness;live?:boolean;selling?:boolean};readiness?:ReadinessData;review?:ReviewData;shopReadiness?:Parameters<typeof shopReadinessView>[0];sync?:SyncRuns;syncHealth?:{status:string;list?:SyncHealth};connect?:{contact?:string;answers:WizardAnswers;adapter?:AdapterData;requests?:OnboardingRequest[];file:FileData;feed?:FeedData};onboarding?:OnboardingRequest[];push?:PushData;issuedKey?:string;health?:import('../api/catalog-sources.ts').SourceHealth;role?:'operator'|'super_admin';shop?:string;next?:string;sellers?:PlatformSellers;shops?:ShopList;error?:string;moderation?:ModerationData;audit?:Audit;connection?:string};
export type PortalState={mapping?:Mapping;preview?:{rows:{item:{title:string;variantId:string;priceMinor:number;currency:'VND';availability:string}|null;issue:string|null}[];total:number;revision:number;sampled:number};approvedId?:string;jobId?:string};
type Source={state:string;fields:string[];origin?:string;total?:number;revision?:number;checkedAt?:string};
export type Status={catalog:{generation:number;source_revision:string|number;activated_at:string|null}|null;imports:{id:string;received:number;accepted:number;quarantined:number;created_at:string;generation:number}[];jobs:{id:string;mapping_id:string;state:string;attempts:number;error_code:string|null;available_at?:string}[];quarantine:{import_id:string;source_id:string;reason:string}[];quarantineReasons?:{reason:string;count:number}[]};
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
export const PREVIEW_DISPLAY_LIMIT=20;
// Why a first import was refused as a whole. Any other bad row is quarantined and listed after the import.
const importErrors=():Record<string,string>=>({duplicate_variant:ui().twoRowsHaveTheSameVariant,unidentifiable_record:ui().aRowHasNoUsableVariant,
  inconsistent_revision:ui().aRowHasANewerRevision,no_valid_rows:ui().theSourceHasNoRowThat,
  deleted_identifier:ui().aRowUsesAVariantID,product_changed:ui().aRowMovesAKnownVariant});
const themeIcon=(mode:'light'|'dark')=>{
  const path={
    light:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
    dark:'<path d="M20.8 14a9 9 0 0 1-10.9-11A9.25 9.25 0 1 0 20.8 14Z"/>'
  };
  return `<svg class="icon-${mode}" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">${path[mode]}</svg>`;
};
function preferenceControls(route:string,csrf:string,next?:string){
  const t=ui(),lang=language(),mode=theme();
  const label=`${t.language} · ${lang.toUpperCase()}`;
  const fields=csrf+`<input type="hidden" name="returnTo" value="${escape(route)}">`+
    (route==='/signed-out'&&next?`<input type="hidden" name="next" value="${escape(next)}">`:'');
  const switchTo=(value:'light'|'dark')=>{
    const action=value==='light'?t.switchLight:t.switchDark;
    return `<button name="theme" value="${value}" aria-label="${action}" title="${action}">${themeIcon(value)}</button>`;
  };
  // In auto mode the browser knows the device theme, so CSS exposes only the opposite action.
  return `<div class="preferences">
    <button type="button" popovertarget="language-options" aria-label="${label}" title="${t.language}">${lang.toUpperCase()}<svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" fill="none"/></svg></button>
    <form id="language-options" popover method="post" action="/preferences" aria-label="${t.language}">${fields}
      ${languages.map(value=>`<button name="language" value="${value}" lang="${value}" aria-pressed="${lang===value}">${value==='vi'?'Tiếng Việt':'English'}</button>`).join('')}
    </form>
    <form class="theme-action ${mode}" method="post" action="/preferences" aria-label="${t.theme}">${fields}
      ${mode==='auto'?switchTo('dark')+switchTo('light'):switchTo(mode==='light'?'dark':'light')}
    </form>
  </div>`;
}

export function portalPage(route:string,session:ClientSession|undefined,state:PortalState,source:Source,status?:Status,_mappings:{id:string;definition:Mapping;approved_at:string}[]=[],error?:string,checkoutPolicy?:{state:'connected';policy:CheckoutPolicy}|{state:'not_configured'},channels?:ChannelsPageData,sales?:Sales,failedAction?:'preview'|'approve'|'import',orders?:Orders,storePolicies?:{state:'connected';policies:StorePolicies}|{state:'not_configured'},operations?:OperationsData,access?:AccessPageData,platform:PlatformPageData={}){
  const active=platform.page?platform.page.title:route==='/terms'?messages().access.termsTitle:route==='/platform'?ui().retailers:route==='/platform/catalog'?ui().catalogModeration:route==='/platform/orders'?ui().allOrders:route==='/platform/health'?ui().connectionHealth:route==='/platform/audit'?ui().auditLog:route==='/access'?ui().portalAccess:route==='/catalog'?ui().catalogConnection:route==='/imports'?ui().importHistory:route==='/orders'?ui().orders:route==='/checkout'?ui().checkout:route==='/channels'?ui().aiChannels:route==='/policies'?messages().policies.title:route==='/readiness'?messages().readiness.title:route==='/operations'?ui().operations:messages().overview.title;
  const csrf=`<input type="hidden" name="csrf" value="${escape(session?.csrf)}">`;
  const preferences=preferenceControls(platform.connect?.answers.method?'/catalog?method='+platform.connect.answers.method:route,csrf,platform.next);
  // Without a session there is no workspace to frame: the visitor sees the public page.
  if(route==='/signed-out')return landingPage(preferences,platform.next);
  const latest=status?.imports[0];
  const o=messages().overview;
  const accepted=`<section class="card" id="accepted" lang="${language()}"><h2>${o.acceptedTitle}</h2>${!status?`<p role="status">${language()==='vi'?'Chưa tải được lịch sử nhập':'Import history unavailable'} · <a href="/imports">${ui().refreshHistory}</a></p>`:status.catalog?.activated_at?`<p class="metric">${escape(fill(o.generation,{n:status.catalog.generation}))}</p><p>${escape(fill(o.source,{revision:String(status.catalog.source_revision),time:vnTime(status.catalog.activated_at)}))}</p><p>${latest?fill(o.counts,{n:latest.accepted,m:latest.quarantined}):ui().statusUnavailable}</p>`:`<p>${o.none}</p>`}<p class="muted">${o.kept}</p></section>`;
  // A drawer lies over the page: nothing behind it can be reached meanwhile.
  const covered=!!(platform.cod?.order||platform.cod?.missing);
  let content='';
  // A failed action re-renders at its own form: preview errors after the field form, approval and import errors beside their buttons.
  const errorAtSource=failedAction==='preview'||!state.preview;
  const actionError=failedAction&&error?`<section class="card" id="action-error"><p tabindex="-1" autofocus role="alert"><strong>${failedAction==='preview'?ui().preview:failedAction==='approve'?ui().approval:ui().importRequest} ${ui().couldNotFinish}</strong> ${escape(error&&importErrors()[error]?importErrors()[error]+' ('+error+')':error)}</p><p>${ui().yourSelectionsBelowAreUnchangedRefresh}</p></section>`:'';
  const candidate=!!platform.connect?.adapter?.replaces&&!!platform.connect.adapter.source;
  function mapping(part:'all'|'fields'|'preview'){
      const keys=[['productId',ui().productID],['variantId',ui().variantID],['title',ui().title],['price',ui().priceWholeVND],['currency',ui().currency],['availability',ui().availability],['url',ui().productURL],['imageUrl',ui().imageURL],['sourceRevision',ui().rowRevision]] as const;
      const extras=[['productTitle',ui().sharedProductName],['category',ui().category],['size',ui().size],['color',ui().colour],
        ['rating',language()==='vi'?'Điểm đánh giá':'Rating'],['reviewCount',language()==='vi'?'Số đánh giá':'Review count'],
        ['ratingUpdatedAt',language()==='vi'?'Thời điểm cập nhật đánh giá':'Rating updated at']] as const;
      const defaults={productId:'ma_san_pham',variantId:'ma_bien_the',title:'ten',price:'gia_ban',currency:'tien_te',availability:'ton_kho',url:'url',imageUrl:'anh',sourceRevision:'revision',productTitle:'ten_san_pham',category:'danh_muc',size:'kich_co',color:'mau',rating:'rating',reviewCount:'review_count',ratingUpdatedAt:'rating_updated_at'};
      const choices=(key:keyof typeof defaults)=>source.fields.map(field=>`<option value="${escape(field)}" ${field===(state.mapping?.fields as Record<string,string>|undefined)?.[key]||!state.mapping&&field===defaults[key]?'selected':''}>${escape(field)}</option>`).join('');
      let html=part==='all'?`<ol class="steps" aria-label="${ui().onboardingSteps}"><li>${ui().step1Preview}</li><li>${ui().step2Approve}</li><li>${ui().step3Import}</li><li>${ui().step4Status}</li></ol>`:'';
      if(part!=='preview')html+=`<section class="card" id="source" tabindex="-1"><h2>${part==='all'?ui().step1SelectSourceFields:ui().selectSourceFields}</h2><p>${ui().chooseOneFlatSourceColumnFor} ${language()==='vi'?'Cột phiên bản dạng số, ví dụ revision = 12. Dùng hai nhãn tồn kho khác nhau, ví dụ con_hang và tam_het.':'Choose a numeric revision, e.g. revision = 12. Use different stock values such as in_stock and out_of_stock.'}</p><form method="post" action="/actions/preview">${csrf}<fieldset ${source.state!=='connected'?'disabled':''}><div class="fields">${keys.map(([key,label])=>`<label>${label}<select required name="${key}"><option value="">${ui().selectAField}</option>${choices(key)}</select></label>`).join('')}${extras.map(([key,label])=>`<label>${label} ${ui().optional}<select name="${key}"><option value="">${ui().notProvided}</option>${choices(key)}</select></label>`).join('')}<label>${ui().inStockValue}<input required name="inStock" maxlength="80" value="${escape(state.mapping?.version===2?state.mapping.availabilityValues.inStock:'con_hang')}"></label><label>${ui().outOfStockValue}<input required name="outOfStock" maxlength="80" value="${escape(state.mapping?.version===2?state.mapping.availabilityValues.outOfStock:'tam_het')}"></label></div><button>${ui().previewMapping}</button></fieldset></form></section>${errorAtSource?actionError:''}`;
      if(part!=='fields'&&state.preview)html+=`<section class="card" id="preview" tabindex="-1"><h2>${part==='all'?ui().step2ReviewPreview:messages().wizard.confirm}</h2><p role="status">${state.preview.sampled} ${common().of} ${state.preview.total} ${ui().rowsPreviewedSourceRevision} ${state.preview.revision} · ${state.preview.rows.filter(row=>row.issue).length} ${ui().invalidPreviewRows}</p><p class="muted">${ui().previewIsASampleTheWorker}</p>${state.preview.rows.length>PREVIEW_DISPLAY_LIMIT?`<p role="status">${ui().showingFirst} ${PREVIEW_DISPLAY_LIMIT} ${common().of} ${state.preview.rows.length} ${ui().previewedRowsTheRemaining} ${state.preview.rows.length-PREVIEW_DISPLAY_LIMIT} ${ui().areValidatedAndIncludedInApproval}</p>`:''}<div class="table-scroll"><table><caption>${ui().validatedCatalogPreview}</caption><thead><tr><th>${ui().variantIssue}</th><th>${ui().title}</th><th>${ui().price}</th><th>${ui().stock}</th></tr></thead><tbody>${state.preview.rows.slice(0,PREVIEW_DISPLAY_LIMIT).map(row=>row.item?`<tr><td>${escape(row.item.variantId)}</td><td>${escape(row.item.title)}</td><td>${vnd(row.item.priceMinor)}</td><td>${escape(row.item.availability)}</td></tr>`:`<tr><td colspan="4">${ui().invalidSourceItemReviewFieldChoices}</td></tr>`).join('')}</tbody></table></div><div id="approval" tabindex="-1">${errorAtSource?'':actionError}${state.approvedId&&part!=='all'?'':`<form method="post" action="/actions/approve">${csrf}<p>${ui().approvalSavesThisExactMappingAs}</p><button ${state.preview.total>0&&!state.preview.rows.some(row=>row.item)?'disabled':''}>${ui().approveMapping}</button></form>`}${state.approvedId?`<p role="status">${ui().approvedMapping} <span class="mono">${escape(state.approvedId)}</span></p>${candidate?`<form method="post" action="/actions/switch-compare">${csrf}<input type="hidden" name="mappingId" value="${escape(state.approvedId)}"><p>${ui().yourCurrentSourceKeepsRunningComparing}</p><button>${ui().compareCatalog}</button></form>`:`<form method="post" action="/actions/import">${csrf}<button>${ui().startImport}</button></form>`}`:''}</div></section>`;
      return html;
  }
  // Portal access is the one page an unapproved operator may open, so it is rendered before any error about not being bound.
  const superAdmin=platform.role==='super_admin',unapproved=route==='/access'&&access?.self?.state!=='approved';
  const neutral=platform.recovery&&!platform.role;
  if(platform.recovery){
    const {back,status,write}=platform.recovery,vi=language()==='vi';
    const message=error==='action_in_progress'?(vi?'Đang xử lý yêu cầu trước':'Previous request in progress'):
      status===429?(vi?'Bạn thao tác nhanh quá. Đợi một phút rồi tải lại.':'Too many requests. Wait a minute, then reload.'):
      status===400?(vi?'Cần sửa dữ liệu':'Check the submitted fields'):
      write&&status>=500?(vi?'Chưa xác nhận được kết quả. Kiểm tra trạng thái trước khi gửi lại.':'Outcome unknown. Check the status before submitting again.'):ui().requestCouldNotFinish;
    content=`<section class="card"><h1 tabindex="-1" autofocus role="alert">${message}</h1>
      <a href="${escape(back)}">${ui().refreshStatus}</a>
      <details><summary>${vi?'Mã hỗ trợ':'Support code'}</summary>${escape(error)}</details></section>`;
  }
  else if(platform.page)content=platform.page.html;
  else if(route==='/terms')content=termsView();
  else if(platform.lock){
    const {id,name,reason}=platform.lock;
    content=`<section class="card"><h1>${ui().lock} · ${escape(name)}</h1><p class="mono">${escape(id)}</p>
      <p>${ui().reason} · ${escape(reason)}</p><p>${ui().suspendLockOrReactivateAShop}</p>
      <form method="post" action="/actions/seller-state">${csrf}<input type="hidden" name="sellerId" value="${escape(id)}">
      <input type="hidden" name="state" value="locked"><input type="hidden" name="reason" value="${escape(reason)}">
      <button name="confirm" value="locked">${language()==='vi'?'Xác nhận khóa shop':'Confirm lock'}</button>
      <a href="/platform#retailers">${language()==='vi'?'Hủy':'Cancel'}</a></form></section>`;
  }
  else if(route==='/platform')content=sellersView(platform.sellers,csrf,platform.shops,platform.error,platform.syncHealth)+shopReadinessView(platform.shopReadiness)+onboardingListView(platform.onboarding,csrf);
  else if(route==='/platform/catalog')content=moderationView(platform.moderation??{query:{}},csrf,reviewView(platform.review??{},csrf));
  else if(route==='/platform/orders')content=ordersView(orders,{path:'/platform/orders',eyebrow:ui().showmeoutPlatform,title:ui().allOrders,lead:ui().ordersOfEveryShopOnThe},false,platform.cod?codOrdersView(platform.cod,csrf,true):'',covered);
  else if(route==='/platform/health')content=operationsView(operations,{eyebrow:ui().showmeoutPlatform,title:ui().connectionHealth,refresh:'/platform/health'})+(platform.connection??'');
  else if(route==='/platform/audit')content=auditView(platform.audit);
  else if(route==='/access')content=access?(access.operators?accessView(access,csrf,platform.shop):pendingAccessView(access,csrf,session?.account)):`<section class="card"><h1>${ui().portalAccess}</h1><p role="status">${ui().accessStatusIsUnavailable}</p></section>`;
  else if(route==='/policies')content=policiesView(storePolicies,csrf,failedAction?undefined:error,platform.policyFailure,platform.saved);
  else if(error&&!failedAction)content=`<section class="card"><h1 tabindex="-1" autofocus role="alert">${ui().requestCouldNotFinish}</h1><p>${escape(error)}</p><p>${route==='/channels'?ui().reloadChannelSettingsBeforeSavingAgain:route==='/checkout'?ui().reloadCheckoutRequirementsBeforeSavingAgain:ui().refreshImportStatusBeforeRetryingA}</p><a href="${route==='/channels'?'/channels':route==='/checkout'?'/checkout':'/catalog'}">${route==='/channels'?ui().reloadChannelSettingsBeforeSavingAgain:route==='/checkout'?ui().reloadCheckoutRequirements:ui().returnToCatalogConnection}</a> · <a href="/login?next=${encodeURIComponent(route==='/channels'?'/channels':route==='/checkout'?'/checkout':'/catalog')}">${ui().signIn}</a></section>`;
  else if(route==='/readiness')content=readinessView(platform.readiness??{},csrf);
  else if(route==='/channels')content=channelsView(channels,csrf);
  else if(platform.issuedKey)content=issuedKeyView(platform.issuedKey);
  else if(route==='/catalog'&&platform.connect)content=catalogWizard(platform.connect,platform,state,status,source.state==='connected',csrf,
    preview=>mapping(preview?'preview':'fields'),accepted,actionError);
  else if(route==='/imports')content=importsView(status,platform.health,platform.sync,!!platform.shop);
  else if(route==='/orders')content=ordersView(orders,undefined,!!platform.shop,platform.cod?codOrdersView(platform.cod,csrf,!platform.shop):'',covered);
  else if(route==='/operations')content=operationsView(operations);
  else if(route==='/checkout'){
    content=`<div class="heading"><div><p class="eyebrow">${ui().retailerCheckout}</p><h1>${ui().checkoutRequirements}</h1><p class="muted">${ui().chooseWhatBuyersProvideAtYour}</p></div><a class="refresh" href="/checkout">${ui().refreshPolicy}</a></div>`;
    if(checkoutPolicy?.state==='connected'){
      const policy=checkoutPolicy.policy;
      content+=`<section class="card" id="checkout-settings" tabindex="-1"><div class="split"><h2>${ui().buyerInformationAndIdentity}</h2><span class="badge ok">${ui().revision} ${policy.revision}</span></div><p>${ui().recipientInformationStaysWithTheRetailer}</p><form method="post" action="/actions/checkout-policy">${csrf}<input type="hidden" name="expectedRevision" value="${policy.revision}"><label>${ui().checkoutIdentity}<select name="mode"><option value="guest_allowed" ${policy.mode==='guest_allowed'?'selected':''}>${ui().allowGuestCheckout}</option><option value="storefront_login_required" ${policy.mode==='storefront_login_required'?'selected':''}>${ui().requireExistingStorefrontLogin}</option></select></label><div class="fields">${recipientFields.map(field=>`<label>${({name:ui().recipientName,phone:ui().phone,address:ui().shippingAddress,email:'Email',deliveryNote:ui().deliveryNote})[field]}<select name="${field}">${['off','optional','required'].map(mode=>`<option value="${mode}" ${policy.fields[field]===mode?'selected':''}>${({off:ui().notCollected,optional:ui().optionalField,required:ui().required})[mode as 'off'|'optional'|'required']}</option>`).join('')}</select></label>`).join('')}</div><p class="muted">${ui().savingChangesInvalidatesOldCheckoutReviews}</p><button>${ui().saveCheckoutRequirements}</button></form></section><section class="card"><h2>${ui().supportedFieldLimits}</h2><p>${ui().name2100CharactersPhone7}</p><p>${ui().syntheticOrderPlacementOnlyNoPayment}</p></section>`;
    }else content+=`<section class="card"><h2>${ui().retailerCheckoutNotConfigured}</h2><p role="status">${ui().askTheDeploymentAdministratorToConfigure}</p></section>`;
  }
  else{
    content=route==='/'?`<div class="heading" lang="${language()}"><div><p class="eyebrow">${o.eyebrow}</p><h1>${o.title}</h1><p class="muted">${o.lead}</p></div><a class="refresh" href="/">${o.refresh}</a></div>`:
      `<div class="heading"><div><p class="eyebrow">${ui().retailerWorkspace}</p><h1>${active}</h1><p class="muted">${ui().connectYourCatalogReviewTheData}</p></div><a class="refresh" href="${route}">${ui().refreshStatus}</a></div>`;
    if(route!=='/')content+=`<section class="card"><div class="split"><h2>${candidate?ui().newCatalogSourceNotInUse:ui().catalogSource}</h2><span class="badge ${source.state==='connected'?'ok':''}">${escape(sourceState(source.state).replaceAll('_',' '))}</span></div>${source.origin?`<p class="mono">${escape(source.origin)}</p>`:''}${source.state==='connected'?`<p>${escape(source.total)} ${ui().sourceRowsRevision} ${escape(source.revision)}</p><p class="muted">${ui().checked} ${source.checkedAt?escape(portalTime(source.checkedAt)):'—'}${ui().statusMayBeCachedForOne}</p>`:`<p role="status">${ui().theProvisionedSourceIsNotReady}</p>`}<details><summary>${ui().retailerSideSetupInstructions}</summary><ol><li>${ui().haveYourRetailerAdministratorProvisionA}</li><li>${ui().configureAndStartTheRetailerAdapter}</li><li>${ui().haveTheDeploymentAdministratorProvisionThe}</li><li>${ui().refreshThisPageToVerifyA}</li></ol><p>${ui().onlyFieldNamesAndValidatedProduct}</p></details></section>`;
    // A push or file source has no origin to read, so /admin/source says not_configured. Its own state comes from source health.
    const noSource=platform.health?.state==='not_configured'&&source.state==='not_configured';
    if(route==='/'&&platform.shop)content+=salesView(sales)+(noSource?shopCatalogPending(platform.shop):accepted);
    else if(route==='/')content+=overviewView(source,status,channels?.policy,sales)+salesView(sales)+accepted;
    else{
      content+=mapping('all');
      if(state.jobId)content+=`<section class="card" id="import" tabindex="-1"><h2>${ui().step3ImportRequest}</h2><p class="mono">${escape(state.jobId)}</p><p role="status">${escape(sourceState(status?.jobs.find(job=>job.id===state.jobId)?.state??ui().statusUnavailable))} — ${status?.jobs.find(job=>job.id===state.jobId)?.state==='succeeded'?ui().workerConfirmedImport:ui().enqueueDoesNotMeanCompleted}</p><a href="/catalog#import">${ui().refreshWorkerStatus}</a></section>`;
      content+=accepted;
      if(status)content+=`<section class="card" id="status" tabindex="-1"><h2>${ui().step4ImportAndQuarantineStatus}</h2><p class="muted">${ui().pendingQueuedOrRetryingRunningWorker}</p>${status?.jobs.length?status.jobs.map(job=>`<article><div class="split"><span class="mono">${escape(job.id)}</span><strong>${escape(sourceState(job.state))}</strong></div><p>${ui().attempts} ${escape(job.attempts)}${job.error_code?` · ${escape(job.error_code)}`:''}</p></article>`).join(''):`<p>${ui().noImportJobsYet}</p>`}${status?.quarantine.length?`<h3>${ui().quarantinedRecords}</h3><ul>${status.quarantine.map(row=>`<li>${escape(row.source_id)} · ${escape(row.reason)} ${ui().import} ${escape(row.import_id)}</li>`).join('')}</ul>`:`<p>${ui().noRetainedQuarantineEntries}</p>`}</section>`;
    }

  }
  if(platform.steps){
    // Once everything is done the bar has nothing more to say.
    const states=stepStates('approved',platform.steps.readiness,platform.steps.live,platform.steps.selling);
    if(states.some(state=>state!=='done')){
      const progress=stepsView(states,true);
      const next=states.findIndex(state=>state==='todo'||state==='fix');
      if(route==='/'&&next>=3){
        const href=['/catalog','/selling','/policies','/readiness','/readiness#visibility'][next-3];
        content=`<p class="notice">${language()==='vi'?'Việc tiếp theo':'Next step'} · <a href="${href}">${messages().steps[next]}</a></p>`+content;
      }
      content=(route==='/catalog'?`<details><summary>${language()==='vi'?'Bước':'Step'} 4/8 · ${messages().steps[3]} — ${messages().stepsTitle}</summary>${progress}</details>`:progress)+content;
    }
  }
  return `<!doctype html><html lang="${language()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(active)} · ShowMeOut</title><style>
.row-actions form{display:inline;margin:0}.row-actions.stack form{display:flex;gap:6px;margin:0;align-items:center}.row-actions.stack input{flex:1;min-width:140px;min-height:34px;margin:0;padding:6px 8px;font-size:13px}.row-actions button{white-space:nowrap}table.wide{min-width:720px}.row-actions button{padding:6px 10px;font-size:13px}.row-actions .danger{background:var(--surface);color:var(--warn);border:1px solid var(--warn)}
.onboarding-steps{list-style:none;margin:12px 0 0;padding:0;display:flex;flex-direction:column;gap:2px}.onboarding-steps li{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-top:1px solid var(--line)}.onboarding-steps li:first-child{border-top:0}.onboarding-steps p{margin:0}.step-mark{flex:none;display:grid;place-items:center;width:26px;height:26px;border-radius:50%;border:1px solid var(--line);font-size:13px;color:var(--muted)}.step-done .step-mark{background:var(--soft);border-color:var(--brand);color:var(--brand)}.step-now .step-mark{background:var(--brand);border-color:var(--brand);color:var(--on-action)}.step-title{font-weight:600}.step-later .step-title,.step-unknown .step-title{color:var(--muted)}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
*{box-sizing:border-box}section[id]{scroll-margin-top:16px}section[id]:target{outline:3px solid #cc8617;outline-offset:3px}
:root{color-scheme:${theme()==='auto'?'light dark':theme()};--surface:light-dark(#fff,#19251f);--on-action:light-dark(#fff,#10291c);--ink:light-dark(#1c2520,#e7f2eb);--muted:light-dark(#57665d,#b6c9be);--line:light-dark(#e1e6e2,#384d42);--field:light-dark(#79887f,#859e91);--brand:light-dark(#176441,#87dbac);--brand-dark:light-dark(#10492f,#aaefc7);--soft:light-dark(#eef5f0,#283e31);--warn:light-dark(#b3261e,#ffa9a2)}
body{margin:0;background:light-dark(#f4f5f3,#101913);color:var(--ink);font:15px/1.55 'Segoe UI',sans-serif}a{color:var(--brand);text-underline-offset:4px}
[hidden]{display:none!important}
button,input,select,textarea{font:inherit}
input[type=checkbox],input[type=radio]{accent-color:var(--brand)}
button,.button{display:inline-block;background:var(--brand);color:var(--on-action);border:0;border-radius:8px;padding:10px 20px;font-weight:600;text-decoration:none;cursor:pointer;transition:background .15s}button:hover,.button:hover{background:var(--brand-dark)}.steps a{color:inherit}.help,.field-error{display:block;font-weight:400;font-size:12.5px;color:var(--muted);margin-top:4px}.field-error{color:var(--warn)}[aria-invalid]{border-color:var(--warn)!important}details.card{border-top:1px solid light-dark(#dce2dd,#394d40);padding:18px 24px}.terms li{margin:10px 0}.looks{margin:0;padding-left:16px}.readiness h3{margin:18px 0 8px}button.secondary{background:var(--surface);color:var(--brand);box-shadow:inset 0 0 0 1.5px var(--field)}button.secondary:hover{background:var(--soft)}button:disabled,fieldset:disabled{opacity:.5;cursor:default}
label{display:block;font-weight:600;font-size:13px;color:light-dark(#2f3a34,#dce9e0)}
input:not([type=checkbox]):not([type=radio]):not([type=hidden]),select,textarea{display:block;width:100%;min-height:42px;padding:9px 12px;margin-top:6px;background:var(--surface);color:var(--ink);border:1.5px solid var(--field);border-radius:8px;font-weight:400;transition:border-color .15s,box-shadow .15s}
select{padding-right:12px}
input:hover:not(:disabled),select:hover:not(:disabled){border-color:#8fa196}input:focus,select:focus,textarea:focus{outline:0;border-color:var(--brand);box-shadow:0 0 0 3px #17644126}input::placeholder{color:light-dark(#637268,#a4b9ab)}input[autocomplete=one-time-code]:not([type=hidden]){max-width:17rem;min-height:60px;padding:9px 0 9px .3em;text-align:center;font:700 28px/1.2 Consolas,Menlo,monospace;letter-spacing:.3em}
fieldset{border:0;padding:0;margin:0}h1{font-size:30px;line-height:1.2;margin:6px 0 10px;letter-spacing:-.7px}h2{font-size:18px;margin:0 0 12px}h3{font-size:16px;margin:0}p{margin:10px 0}
.toggle{display:flex;align-items:center;gap:12px;font-size:16px;font-weight:500;color:var(--ink);cursor:pointer}.toggle input{appearance:none;flex:none;width:44px;height:26px;margin:0;border-radius:13px;background:light-dark(#707d75,#9ba99f);position:relative;cursor:pointer;transition:background .15s}.toggle input:before{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:var(--on-action);box-shadow:0 1px 2px #0003;transition:transform .15s}.toggle input:checked{background:var(--brand)}.toggle input:checked:before{transform:translateX(18px)}.toggle input:disabled{opacity:.5;cursor:default}
.metric-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:16px}.metric-grid>div{background:light-dark(#f7f9f7,#223328);border:1px solid var(--line);border-radius:10px;padding:14px 16px}.metric-grid>div p{margin:4px 0}
.skip{position:absolute;left:12px;top:-60px;background:var(--surface);padding:10px;z-index:4}.skip:focus{top:12px}:focus-visible{outline:3px solid #cc8617;outline-offset:3px}
.shell{display:grid;grid-template-columns:232px 1fr;min-height:100vh}aside{background:#1f2a25;color:#e9efeb;padding:30px 16px}.brand{font-size:22px;font-weight:700;letter-spacing:-.5px;margin-bottom:4px;padding-left:12px}.subtitle{color:#9fb1a6;font-size:11px;letter-spacing:1.5px;margin-bottom:30px;padding-left:12px}
nav{display:grid;gap:4px}nav a{color:#c8d3cc;text-decoration:none;padding:10px 12px;border-radius:8px}nav a:hover{background:#2b3a32;color:#fff}nav a[aria-current]{background:#3a4e43;color:#fff;font-weight:600}
main{padding:38px 40px;width:100%;min-width:0}.account{font-size:12px;border-top:1px solid #405047;margin-top:36px;padding:18px 12px 0;overflow-wrap:anywhere}
.heading,.split{display:flex;align-items:center;justify-content:space-between;gap:15px}.heading{margin-bottom:24px}.eyebrow{text-transform:uppercase;letter-spacing:1.7px;font-size:11px;font-weight:700;color:light-dark(#486450,#a9c7b5);margin:0}.muted{color:var(--muted);font-size:13px}
.card{background:var(--surface);border:1px solid light-dark(#dce2dd,#394d40);border-radius:12px;padding:24px;margin-bottom:18px;box-shadow:0 1px 3px #2027230a}
.badge{border-radius:20px;padding:4px 12px;font-size:12px;font-weight:600;background:light-dark(#f6ecd5,#45381e);color:light-dark(#7a5b16,#ffdd92);white-space:nowrap}.badge.ok{background:light-dark(#e2f2e8,#21422e);color:var(--brand)}
.metric{font-size:26px;font-weight:600}.mono{font-family:Consolas,monospace;font-size:12px;overflow-wrap:anywhere}.steps{display:flex;gap:12px;list-style:none;padding:0;color:light-dark(#52675b,#bfd1c6);font-size:13px;font-weight:600;margin:0 0 20px;flex-wrap:wrap}.steps li{background:var(--surface);border:1px solid var(--line);border-radius:20px;padding:5px 14px}.steps li.on{border-color:var(--brand);color:var(--brand)}.steps li.done{background:light-dark(#e2f2e8,#21422e)}.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px 16px;margin:12px 0}.facts dt{font-size:12px;color:light-dark(#52675b,#bfd1c6)}.facts dd{margin:2px 0 0;overflow-wrap:anywhere}.alert{margin:0 0 12px;padding:10px 12px;border-radius:10px;background:light-dark(#fbeaea,#492323);color:light-dark(#8a1c1c,#ffbdbd)}form.reject{display:flex;gap:6px;margin-top:6px}form.reject input{min-width:0;flex:1}
.fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px 18px;margin:18px 0}
details{border-top:1px solid var(--line);padding-top:14px;margin-top:16px}summary{cursor:pointer;font-weight:600;color:light-dark(#2f3a34,#dce9e0)}details>summary:hover{color:var(--brand)}
.channel{border:1px solid var(--line);border-radius:10px;padding:16px 18px;margin:0 0 14px;background:light-dark(#fcfdfc,#1c2c22)}.channel>.muted{margin:8px 0 0 56px}.channel details{margin:12px 0 0 56px;padding-top:10px;border-top:1px dashed var(--line)}.channel .checklist{margin:10px 0 0;padding:0;list-style:none}.channel .checklist li{padding:5px 0}.channel .checklist .fail strong{color:var(--warn)}.channel .checklist .pass strong{color:var(--brand)}
.window-form{display:flex;align-items:flex-end;gap:10px;margin:0}.window-form label{min-width:150px}.window-form button{min-height:42px}.notice{background:light-dark(#fbf6e8,#362e20);border:1px solid light-dark(#efe1b6,#706039);border-radius:8px;padding:10px 14px;font-size:13px;color:light-dark(#5f4b14,#ffe3a4)}#channel-history details{border:0;margin:0;padding:0}
.plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}.plan{border:1px solid var(--line);border-radius:10px;padding:16px 18px;background:light-dark(#fcfdfc,#1c2c22)}.plan.current{border-color:var(--brand)}.plan ul{padding-left:18px;font-size:13px}.plan form{margin-top:8px}
table{border-collapse:collapse;width:100%;font-size:13px}caption{text-align:left;font-weight:600;padding:10px 0}th,td{padding:10px;text-align:left;border-bottom:1px solid var(--line);overflow-wrap:anywhere}th{background:light-dark(#f4f7f4,#26372d);font-size:12px;text-transform:uppercase;letter-spacing:.4px;color:light-dark(#47574d,#d1dfd5)}.table-scroll{overflow-x:auto}
article{border-top:1px solid var(--line);padding:12px 0}.channel{border-top:1px solid var(--line)}.refresh{font-size:13px;white-space:nowrap}form{margin-top:16px}li{overflow-wrap:anywhere}
@media(max-width:900px){main{padding:28px 22px}.shell{grid-template-columns:190px 1fr}.fields{grid-template-columns:repeat(2,minmax(0,1fr))}aside{padding:25px 10px}.heading{align-items:flex-start;flex-direction:column}}
@media(max-width:600px){.shell{display:block}aside{padding:16px}.brand{font-size:20px;padding-left:0}.subtitle{margin-bottom:12px;padding-left:0}nav{grid-template-columns:1fr 1fr;gap:4px}nav a{font-size:13px;padding:8px}.account{margin-top:12px;padding:10px 0 0;}main{padding:24px 14px}h1{font-size:26px}.card{padding:18px}.fields{grid-template-columns:1fr}.steps{gap:8px;font-size:11px}.split{flex-wrap:wrap}.table-scroll table:not(.compare){min-width:560px}.channel .muted,.channel details{margin-left:0}th,td{padding:7px}button{min-height:44px}}
.subtitle{overflow-wrap:anywhere}nav .count{display:inline-block;min-width:20px;padding:0 6px;border-radius:10px;background:#f2c14e;color:#1f2a25;font-size:12px;font-weight:700;text-align:center}
.account{display:flex;align-items:center;flex-wrap:wrap;gap:12px 6px;padding-inline:4px}
.account>span{flex-basis:100%;min-width:0}.account form{margin:0}.account>form{margin-left:auto}
.account button{font-size:12px;background:#33443b;color:#edf5ef;padding:0 12px;min-height:36px}
.account button:hover,.account button[popovertarget]:has(+ :popover-open){background:#465d50}
.preferences{display:flex;align-items:center;gap:6px}
.preferences button{display:flex;align-items:center;justify-content:center;gap:5px;min-width:36px;padding:0 8px;background:transparent;border:1px solid #53665b}
.theme-action.auto [value=light]{display:none}
@media(prefers-color-scheme:dark){.theme-action.auto [value=light]{display:flex}.theme-action.auto [value=dark]{display:none}}
#language-options{margin:auto;padding:4px;background:#19251f;color:#fff;border:1px solid #50645a;border-radius:12px;box-shadow:0 8px 24px #0003}
@supports(position-area:top){#language-options{inset:auto;position-area:top span-right;justify-self:start;position-try-fallbacks:flip-block,flip-inline;margin:6px 0}}
#language-options button{width:100%;justify-content:flex-start;min-width:128px;padding:0 12px;border:none;font-size:14px}
#language-options button[aria-pressed=true]{color:#b9edcf;background:#33483c}
#language-options button[aria-pressed=true]::after{content:"✓";margin-left:auto}
@media(max-width:900px){.brand{font-size:19px;padding-left:0}.subtitle{padding-left:0}.account>form button{padding-inline:6px}}
@media(max-width:600px){#language-options{position-area:top;justify-self:center}.account>span{flex:1 1 90px}.account button{min-height:44px;min-width:44px}.badge{white-space:normal}}
${platform.connect?wizardStyle:''}
</style></head><body><a class="skip" href="#content">${ui().skipToContent}</a><div class="shell"><aside${covered?' inert':''}><div class="brand">ShowMeOut<span style="color:#8ac6a0">.</span></div><div class="subtitle">${neutral||route==='/terms'?'PORTAL':superAdmin?ui().superADMIN:platform.shop?`${ui().shopADMIN} `+escape(platform.shop):ui().retailerADMIN}</div>${neutral||route==='/terms'?'':`<nav aria-label="${ui().workspace}">${(superAdmin?platformNav():unapproved?pendingNav():platform.shop?shopNav():retailerNav()).map(([url,label])=>`<a href="${url}" ${url===route?'aria-current="page"':''}>${label}${url==='/notices'&&platform.unread?` <span class="count">${platform.unread>99?'99+':platform.unread}</span>`:''}</a>`).join('')}</nav>`}<div class="account">${session?`<span>${escape(accountName(session.account))}</span>`:''}${platform.recovery?'':preferences}${session?`<form method="post" action="/logout">${csrf}<button>${ui().signOut}</button></form>`:''}</div></aside><main id="content" tabindex="-1">${alertBanner(platform.health)}${content}</main></div>${session?'<script src="/assets/fields.js" defer></script>':''}</body></html>`;
}

function salesView(sales?:Sales){
  if(!sales)return `<p role="status">${language()==='vi'?'Chưa tải được báo cáo đơn hàng':'Sales report unavailable'} · <a href="/">${ui().refresh}</a></p>`;
  const t=messages().overview.sales,max=Math.max(1,...sales.byDay.map(day=>day.orderCount));
  const amount=(value:number)=>vnd(value);
  const metric=(label:string,value:string|number)=>`<div><p>${label}</p><p class="metric">${value}</p></div>`;
  const table=(caption:string,first:string,rows:string)=>`<div class="table-scroll"><table><caption>${caption}</caption><thead><tr><th>${first}</th><th>${t.count}</th><th>${t.amount}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  const row=(name:string,entry:{orderCount:number;orderAmountMinor:number})=>`<tr><td>${escape(name)}</td><td>${entry.orderCount}</td><td>${amount(entry.orderAmountMinor)}</td></tr>`;
  return `<section class="card" id="sales" lang="${language()}"><div class="split"><div><p class="eyebrow">${t.eyebrow}</p><h2>${t.title}</h2></div><form class="window-form" method="get" action="/"><label>${t.window}<select name="days">${
    [7,30,90].map(days=>`<option value="${days}" ${sales.days===days?'selected':''}>${fill(t.days,{n:days})}</option>`).join('')}</select></label><button>${t.apply}</button></form></div><p class="muted">${t.about}</p><div class="metric-grid">${
    metric(t.orders,sales.orderCount)}${metric(t.amount,amount(sales.orderAmountMinor))}${metric(t.uncertain,sales.pendingCount)}</div><p class="muted">${t.uncertainAbout}</p>${
    table(t.byChannel,t.channel,sales.byChannel.map(entry=>row(messages().overview.channels[entry.channel],entry)).join(''))}${
    sales.bySeller.length<=1?'':table(t.byShop,t.shop,sales.bySeller.map(entry=>row(entry.sellerName||t.unknownShop,entry)).join('')||`<tr><td colspan="3">${t.none}</td></tr>`)}<figure style="margin:24px 0"><figcaption>${t.byDay}</figcaption><div style="height:100px;display:flex;gap:2px;align-items:end;border-bottom:1px solid #aab6af" role="img" aria-label="${t.chart}">${
    sales.byDay.map(day=>`<span title="${escape(fill(t.bar,{day:day.day,n:day.orderCount}))}" style="flex:1;min-width:0;height:${day.orderCount/max*100}%;background:light-dark(#176441,#87dbac)"></span>`).join('')}</div><p class="muted">${
    escape(sales.byDay[0]?.day)} → ${escape(sales.byDay.at(-1)?.day)}</p></figure><details><summary>${t.details}</summary>${
    table(`${t.byDay} · ${escape(sales.from.slice(0,10))} → ${escape(sales.to.slice(0,10))}`,t.day,sales.byDay.map(entry=>row(entry.day,entry)).join(''))}</details></section>`;
}
