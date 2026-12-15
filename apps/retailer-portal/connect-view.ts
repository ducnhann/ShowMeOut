import {portalTime,ui,messages,language} from './i18n/preferences.ts';
import {z} from 'zod';
import {cancelForm,ReviewSchema} from './switch-view.ts';
import {catalogSizes,onboardingSystems,ONBOARDING_PAGE,type OnboardingRequest} from '../api/onboarding.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
type System=typeof onboardingSystems[number];
export const systemNames=():Record<System,string>=>({kiotviet:'KiotViet',sapo:'Sapo',haravan:'Haravan',shopify:'Shopify',
  export:ui().otherSoftwareWithFileExport,database:ui().ownDatabase,excel:ui().excelOrNoSystemYet});
export const sizeNames=():Record<typeof catalogSizes[number],string>=>({under_100:ui().under100Variants,'100_1000':ui().step100To1000Variants,'1000_10000':ui().step1000To10000Variants,over_10000:ui().over10000Variants});
const frequencies=()=>({often:ui().severalTimesADay,daily:ui().daily,weekly:ui().weeklyOrLess} as const);
export const WizardMethod=z.enum(['choose','csv','feed','push','adapter','help','fields','review','result']);
export const WizardQuery=z.object({method:WizardMethod,system:z.enum(onboardingSystems),frequency:z.enum(['often','daily','weekly'])}).partial();
export type WizardAnswers=z.infer<typeof WizardQuery>;

type Method='csv'|'kiotviet'|'feed'|'adapter'|'help'|'push';
// What to offer first. `use` works today, `later` is announced and not available yet.
//   KiotViet                 CSV now with our help; its own connection comes later (P3-06).
//   Sapo, Haravan, Shopify   CSV now with our help.
//   Own database             the read-only adapter (docs/ADAPTER_SETUP.md), with our help if needed.
//   Software with exports    the address of its export file, or the file itself.
//   Excel or nothing         CSV.
// Prices from a file are shown for 15 minutes after the export, so a shop whose prices change daily or more often is told that
// shoppers will usually read "Xem giá tại cửa hàng".
export function recommend(system:System,frequency:keyof ReturnType<typeof frequencies>):{use:Method[];later:Method[];priceWarning:boolean}{
  const use:Method[]=system==='database'?['adapter','help']:['kiotviet','sapo','haravan','shopify'].includes(system)?['csv','help']:system==='export'?['feed','csv']:['csv'];
  return {use,later:system==='kiotviet'?['kiotviet']:[],priceWarning:use.includes('csv')&&frequency!=='weekly'};
}
const icons={
  csv:'<path d="M14 2H5v20h14V7zM14 2v5h5M8 11h8M8 15h8M12 11v7"/>',
  feed:'<path d="M10 13a4.5 4.5 0 0 0 6.4 0l4-4A4.5 4.5 0 0 0 14 2.6L11 6M14 11a4.5 4.5 0 0 0-6.4 0l-4 4A4.5 4.5 0 0 0 10 21.4l3-3"/>',
  adapter:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
  push:'<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>'
};
const options=(names:Record<string,string>,selected?:string)=>`<option value="">${ui().choose}</option>`+Object.entries(names).map(([value,name])=>`<option value="${value}" ${value===selected?'selected':''}>${name}</option>`).join('');

export function connectView({system,frequency}:WizardAnswers,connected:boolean){
  const t=messages().wizard,advice=system&&frequency?recommend(system,frequency):undefined;
  const questions=`<details class="advisor"><summary>${t.unsure}</summary><p>${t.suggest}</p>
    <form method="get" action="/catalog"><div class="fields"><label>${ui().whereDoYouManageYourProducts}<select required name="system">${options(systemNames(),system)}</select></label>
    <label>${ui().howOftenDoPricesAndStock}<select required name="frequency">${options(frequencies(),frequency)}</select></label></div><button>${ui().findAConnectionMethod}</button></form></details>`;
  const methods=['csv','feed','adapter','push'] as const;
  const cards=methods.map(method=>{
    const recommended=advice?.use.includes(method);
    return `<a class="method${recommended?' recommended':''}" href="/catalog?method=${method}">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${icons[method]}</svg>
      <span><strong>${t[method]}</strong>${recommended?`<small>${ui().recommendedForYou}</small>`:''}
      <span class="muted">${t[(method+'Hint') as `${typeof method}Hint`]}</span></span><span aria-hidden="true">→</span></a>`;
  });
  const technical=`<details ${advice?.use.includes('adapter')?'open':''}><summary>${language()==='vi'?'Kết nối cho đội kỹ thuật':'For technical teams'}</summary><div class="methods">${cards.slice(2).join('')}</div></details>`;
  return `<section class="card" id="connect" ><h2>${t.pick}</h2><p class="muted">${connected?t.activeHint:t.intro}</p>
    <div class="methods"${advice?' id="recommendation"':''}>${cards.slice(0,2).join('')}</div>${technical}
    ${advice?.later.length?`<p>${t.notYet}</p>`:''}
    ${advice?.priceWarning?`<p class="notice" role="status">${ui().filePricesAreShownForOnly}</p>`:''}
    ${questions}<p class="support">${t.helpHint} <a href="/catalog?method=help${system?'&amp;system='+system:''}">${t.help} →</a></p></section>`;
}

const adapterErrors=():Record<string,string>=>({
  unauthorized:ui().theAdapterRejectedTheTokenCheck,
  unreachable:ui().couldNotConnectCheckTheDomain,
  timeout:ui().theAdapterDidNotRespondWithin,
  invalid_snapshot:ui().theResponseIsNotAValid,
  missing_fields:ui().requiredColumnsAreMissingCheckCATALOG,
  invalid_input:ui().useAnAddressLikeHttpsCatalog,
  source_credentials_missing:ui().enterTheAdapterToken,source_in_use:ui().thisAdapterIsAlreadyInUse,
  source_superseded:ui().settingsChangedElsewhereReloadThePage,source_not_configured:ui().saveTheAdapterAddressFirst,rate_limited:ui().tooManyChecksTryAgainIn,
  shop_busy:ui().aCatalogImportIsRunningTry});
export const AdapterSchema=z.object({replaces:z.boolean(),source:z.object({id:z.uuid(),origin:z.string(),hasSecret:z.boolean()}).nullable(),review:ReviewSchema.nullable()});
export type AdapterData=z.infer<typeof AdapterSchema>&{error?:string;switchError?:string};
export function adapterView({replaces,source,error}:AdapterData,connected:boolean,csrf:string){
  const alert=error?`<p class="notice" role="alert">${escape(adapterErrors()[error]??ui().requestFailed+error+').')}</p>`:'';
  const status=alert||!source?alert:connected?`<p role="status">${ui().adapterDataReceivedChooseColumnsUnder} <a href="/catalog?method=fields">${ui().selectSourceFields}</a>${ui().previewConfirmAndThen} ${replaces?ui().compareWithTheCurrentCatalog:ui().runYourFirstImport}.</p>`
    :`<p class="notice" role="status">${ui().addressSavedButDataIsUnavailable}</p>`;
  const form=`<p>${ui().theAdapterIsAReadOnly} <span class="mono">docs/ADAPTER_SETUP.md</span>${ui().thenEnterItsAddressAndToken}</p>
    <form method="post" action="/actions/adapter-connect">${csrf}<div class="fields"><label>${ui().adapterAddress}<input required type="url" name="origin" maxlength="200" placeholder="https://catalog.shop-cua-ban.vn" value="${escape(source?.origin)}"></label>
    <label>${ui().accessToken}${source?.hasSecret?` ${ui().leaveBlankToKeepCurrentToken}`:''}<input ${source?.hasSecret?'':'required'} type="password" name="token" maxlength="512" autocomplete="off"></label></div><p><button>${ui().saveAndTestConnection}</button></p></form>`;
  return `<section class="card" id="adapter" lang="${language()}" tabindex="-1"><h2>${ui().connectADatabaseViaAdapter}</h2>${replaces?`<p class="muted">${ui().yourCurrentSourceStaysActiveUntil}</p>`:''}${status}${form}${replaces&&source?cancelForm(source.id,csrf):''}</section>`;
}

export function onboardingFormView(requests:OnboardingRequest[],system:System|undefined,csrf:string,contact?:string){
  const open=requests.find(r=>r.status!=='done');
  const status=open?`<p role="status">${ui().yourRequest} ${open.status==='new'?ui().hasBeenSubmittedAndIsAwaiting:ui().isBeingHandledByShowMeOut}${ui().resubmitTheFormToChangeYour}</p>`:'';
  return `<section class="card" id="onboarding" lang="${language()}" tabindex="-1"><h2>${ui().assistedSetup}</h2>${status}${open?`<details><summary>${ui().updateRequest}</summary>`:''}<form method="post" action="/actions/onboarding-request">${csrf}<div class="fields">
    <label>${ui().currentSystem}<select required name="system">${options(systemNames(),open?.system??system)}</select></label><label>${ui().productCount}<select required name="catalogSize">${options(sizeNames(),open?.catalogSize)}</select></label></div>
    <label>${ui().contactPhoneOrEmail}<input required name="contact" minlength="3" maxlength="200" value="${escape(open?.contact??contact)}"></label>
    <label>${ui().notes}<textarea name="note" maxlength="1000" rows="3">${escape(open?.note)}</textarea></label><p class="muted">${ui().doNotEnterPasswordsOrAccess}</p><button>${open?ui().updateRequest:ui().sendRequest}</button></form>${open?'</details>':''}</section>`;
}

export function onboardingListView(requests:OnboardingRequest[]|undefined,csrf:string){
  const names={new:ui().new,in_progress:ui().inProgress,done:ui().done};
  const rows=requests?.map(r=>`<tr><td><strong>${escape(r.shopName)}</strong><br><span class="mono">${escape(r.sellerId)}</span></td><td lang="${language()}">${systemNames()[r.system]}<br>${sizeNames()[r.catalogSize]}</td>
    <td>${escape(r.contact)}${r.note?`<p class="muted">${escape(r.note)}</p>`:''}</td><td>${escape(portalTime(r.createdAt))}</td><td class="row-actions stack"><span class="badge ${r.status==='done'?'ok':''}">${names[r.status]}</span>
    <form method="post" action="/actions/onboarding-state">${csrf}<input type="hidden" name="id" value="${r.id}">${(['new','in_progress','done'] as const).filter(s=>s!==r.status).map(s=>`<button name="status" value="${s}">${names[s]}</button>`).join('')}</form></td></tr>`).join('');
  return `<section class="card" id="onboarding-requests"><h2>${ui().connectionHelpRequests}</h2>${requests&&requests.length>=ONBOARDING_PAGE?`<p class="muted">${ui().showing} ${ONBOARDING_PAGE} ${ui().requestsTheOldestOpenOnesFirst}</p>`:''}${requests===undefined?`<p role="status">${ui().requestsAreUnavailableRefreshThisPage}</p>`:!rows?`<p role="status">${ui().noShopHasAskedForHelp}</p>`:
    `<div class="table-scroll"><table class="wide"><thead><tr><th>Shop</th><th>${ui().systemAndSize}</th><th>${ui().contact}</th><th>${ui().sent}</th><th>${ui().status}</th></tr></thead><tbody>${rows}</tbody></table></div>`}</section>`;
}
