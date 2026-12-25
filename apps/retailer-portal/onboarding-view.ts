import {messages,language} from './i18n/preferences.ts';
import type {Readiness} from '../../packages/contracts/readiness.ts';
import {industries,numberedCode,orderModes,restrictedIndustries,shopCodeFrom,shopSizes,shopTermsVersion} from '../../packages/contracts/shop-profile.ts';
import type {Shop} from '../api/shops.ts';
import type {AccessPageData} from './access-view.ts';
import {fill} from './i18n/vi.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
export const vnTime=(value:string)=>Number.isNaN(Date.parse(value))?value:new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',year:'numeric'});
// The sign-in provider's own id ("google-oauth2|123") means nothing to a person.
export const accountName=(account?:string)=>!account||account.includes('|')?messages().access.yourAccount:account;

// Where a shop stands in the seven steps. Worked out from what is true now, on every page. See docs/PORTAL_ONBOARDING.md.
export type StepState='done'|'todo'|'fix'|'later'|'unknown';
export function stepStates(access:'none'|'pending'|'rejected'|'revoked'|'approved',readiness?:Readiness,live=false,selling?:boolean):StepState[]{
  const state:(StepState|'open')[]=access==='none'?['done','open','open','open','open','open','open','open']:access==='pending'?['done','done','open','open','open','open','open','open']:
    access==='rejected'?['done','fix','open','open','open','open','open','open']:access==='revoked'?['done','done','fix','open','open','open','open','open']:
    !readiness?['done','done','done','unknown','unknown','unknown','unknown','unknown']:
    ['done','done',readiness.blockers.includes('not_approved')?'fix':'done',readiness.blockers.includes('no_source')?'open':'done',selling===undefined?'unknown':selling?'done':'open',
      readiness.unchecked.includes('policies')?'unknown':readiness.blockers.includes('policies_missing')?'open':'done',
      readiness.blockers.length?'open':readiness.unchecked.length?'unknown':'done',live?'done':readiness.unchecked.length?'later':'open'];
  // One step asks for attention. Work already done further on keeps its mark.
  let next=!state.includes('fix');
  return state.map(s=>{
    if(s!=='open')return s;
    if(!next)return 'later';
    next=false;
    return 'todo';
  });
}
const links=[undefined,undefined,undefined,'/catalog','/selling','/policies','/readiness','/readiness#visibility'];
const marks:Record<StepState,string>={done:'✓',todo:'●',fix:'!',later:'○',unknown:'?'};
export function stepsView(states:StepState[],approved=false){
  return `<ol class="steps" lang="${language()}" aria-label="${messages().stepsTitle}">${states.map((state,n)=>{
    const name=`${n+1} ${escape(messages().steps[n])}`,current=state==='todo'||state==='fix';
    return `<li class="${state==='done'?'done':current?'on':''}" ${current?'aria-current="step"':''}>${approved&&links[n]?`<a href="${links[n]}">${name}</a>`:name} <span aria-hidden="true">${marks[state]}</span><span class="sr"> (${messages().stepStates[state]})</span></li>`;
  }).join('')}</ol>`;
}

const t=()=>(messages().access);
type Field=keyof ReturnType<typeof t>['fields'];
const pick=(texts:Record<string,string>,key:string,otherwise='')=>Object.hasOwn(texts,key)?texts[key]!:otherwise;
// Requests older than the shop registry have only what the person wrote about themselves.
const valuesOf=(shop?:Shop,self?:AccessPageData['self']):Record<string,string>=>Object.fromEntries(Object.entries({shopName:shop?.name??self?.shopName,shopCode:shop?.sellerId,orderMode:shop?.orderMode,website:shop?.website,industry:shop?.industry,
  catalogSize:shop?.catalogSize,taxCode:shop?.taxCode,contactName:shop?.contactName??self?.contactName,email:shop?.email??self?.email,phone:shop?.phone??self?.phone}).filter((entry):entry is [string,string]=>!!entry[1]));

function registrationForm(data:AccessPageData,csrf:string,again:boolean,account?:string){
  const values=(data.joining?undefined:data.values)??{...(account&&/^[^\s@|]+@[^\s@|]+$/.test(account)?{email:account}:{}),...valuesOf(data.registration,data.self)};
  const problems=data.problems??[];
  const error=(name:string)=>!problems.includes(name)?'':`<span class="field-error" id="${name}-error">${
    name==='shopCode'&&data.error==='shop_code_taken'?escape(fill(t().codeTaken,{code:numberedCode(values.shopCode?.trim().toLowerCase()||shopCodeFrom(values.shopName??''),2)})):pick(t().problems,name,t().problems.other)}</span>`;
  const note=(name:string)=>(pick(t().help,name)?`<span class="help" id="${name}-help">${pick(t().help,name)}</span>`:'')+error(name);
  const attrs=(name:Field,required:boolean)=>`name="${name}" ${required?'required ':''}${problems.includes(name)?'aria-invalid="true" ':''}aria-describedby="${name}-help ${name}-error"`;
  const input=(name:Field,required:boolean,more:string)=>`<label>${t().fields[name]}${required?' *':''}<input ${attrs(name,required)} ${more} value="${escape(values[name])}">${note(name)}</label>`;
  const select=(name:Field,required:boolean,options:readonly string[],names:Record<string,string>)=>`<label>${t().fields[name]}${required?' *':''}<select ${attrs(name,required)}><option value="">${t().choose}</option>${
    options.map(value=>`<option value="${value}" ${values[name]===value?'selected':''}>${names[value]}</option>`).join('')}</select>${note(name)}</label>`;
  // A problem of the whole form stands on top, one of a field beside it.
  const general=problems.length?t().checkFields:data.error&&!data.joining?pick(t().errors,data.error,t().failed):undefined;
  return `<section class="card" id="register"><h2>${again?t().againTitle:t().formTitle}</h2><p class="muted">${t().signedInAs} <strong>${escape(accountName(account))}</strong></p>${
    general?`<p class="alert" role="alert" tabindex="-1" autofocus>${general}</p>`:''}
    <form method="post" action="/actions/access-request">${csrf}<div class="fields">${input('shopName',true,'minlength="2" maxlength="120"')}${input('shopCode',false,'minlength="3" maxlength="40" autocapitalize="none"')}${
    select('orderMode',true,orderModes,t().orderModes)}${input('website',false,'maxlength="500" inputmode="url" placeholder="shop.example"')}${select('industry',true,industries,t().industries)}${select('catalogSize',false,shopSizes,t().sizes)}${
    input('taxCode',false,'maxlength="14" inputmode="numeric"')}${input('contactName',true,'minlength="2" maxlength="100" autocomplete="name"')}${
    input('email',true,'type="email" maxlength="254" autocomplete="email"')}${input('phone',true,'type="tel" minlength="7" maxlength="20" autocomplete="tel"')}</div>
    ${acceptBox()}${error('acceptTerms')}<p><button>${again?t().sendAgain:t().send}</button></p></form></section>`;
}
const acceptBox=()=>(`<label class="toggle"><input type="checkbox" name="acceptTerms" required> <span>${t().accept} <a href="/terms" target="_blank">${t().termsTitle}</a> (${fill(t().version,{v:shopTermsVersion})})</span></label>`);

function joinForm(data:AccessPageData,csrf:string,open=data.joining){
  const values=data.joining?data.values??{}:{};
  const input=(name:string,label:string,more:string)=>`<label>${label} *<input name="${name}" required ${more} value="${escape(values[name])}"></label>`;
  return `<details class="card" id="join" ${open?'open':''}><summary>${t().joinTitle}</summary><p class="muted">${t().joinLead}</p>${
    data.joining&&data.error?`<p class="alert" role="alert" tabindex="-1" autofocus>${pick(t().errors,data.error,t().failed)}</p>`:''}<form method="post" action="/actions/access-request">${csrf}<div class="fields">${
    input('joinShop',t().fields.shopCode,'minlength="3" maxlength="40" autocapitalize="none"')}${input('contactName',t().yourName,'minlength="2" maxlength="100" autocomplete="name"')}${
    input('email',t().fields.email,'type="email" maxlength="254" autocomplete="email"')}</div><button class="secondary">${t().join}</button></form></details>`;
}

// The one page someone without an approved shop may open: register, wait for the answer, or fix what was refused.
export function pendingAccessView(data:AccessPageData,csrf:string,account?:string){
  const self=data.self,state=self?.state??'none',shop=data.registration;
  // Staff who asked to join a shop wait for its owner. The seven steps are the owner's.
  const staff=!!self?.sellerId&&!self.shopName&&!shop;
  const facts=([[t().fields.shopName,self?.shopName??shop?.name],[t().fields.shopCode,self?.sellerId],[t().fields.orderMode,shop&&t().orderModes[shop.orderMode]],[t().fields.website,shop?.website],[t().fields.industry,shop?.industry&&t().industries[shop.industry]],
    [t().fields.catalogSize,shop?.catalogSize&&t().sizes[shop.catalogSize]],[t().fields.taxCode,shop?.taxCode],[t().fields.contactName,self?.contactName],[t().fields.email,self?.email],[t().fields.phone,self?.phone]] as const)
    .filter(([,value])=>value).map(([name,value])=>`<div><dt>${name}</dt><dd>${escape(value)}</dd></div>`).join('');
  const notes=[shop?.industry&&restrictedIndustries.includes(shop.industry)?t().restrictedNote:'',shop?.catalogSize==='over_10000'?t().sizeNote:''].filter(Boolean).map(text=>`<p class="notice">${text}</p>`).join('');
  const sent=self?`<section class="card"><h2>${t().sentTitle}</h2><p class="muted">${fill(t().sentAt,{time:vnTime(self.requestedAt)})}</p>${facts?`<dl class="facts">${facts}</dl>`:''}${notes}</section>`:'';
  const reason=self?.reason&&(state==='rejected'||state==='revoked')?`<section class="card"><p role="status"><strong>${t().reason}</strong> ${escape(self.reason)}</p></section>`:'';
  const prepare=`<section class="card" id="prepare"><h2>${t().prepareTitle}</h2><ul>${t().prepare.map(text=>`<li>${text}</li>`).join('')}</ul><p><a href="/catalog/file/template.csv">${t().template}</a></p></section>`;
  const say=(text:string)=>`<section class="card"><p role="status">${text}</p></section>`;
  const body=staff&&state==='rejected'?reason+joinForm(data,csrf,true)+registrationForm(data,csrf,false,account):state==='none'||state==='rejected'?reason+registrationForm(data,csrf,state==='rejected',account)+joinForm(data,csrf):
    state==='pending'?say(staff?t().joinWaiting:t().waiting)+sent+(staff?'':prepare):
    state==='revoked'?reason+say(staff?t().joinRevoked:t().revoked):
    `<section class="card"><p role="status">${staff?t().joinApproved:t().approved}</p><a class="button" href="/catalog">${t().connect}</a></section>`+sent;
  return `<div lang="${language()}"><div class="heading"><div><p class="eyebrow">${t().eyebrow}</p><h1>${staff?t().joinTitles[state]:t().titles[state]}</h1><p class="muted">${t().lead}</p></div><a class="refresh" href="/access">${messages().readiness.refresh}</a></div>${
    staff?'':stepsView(stepStates(state))}${body}</div>`;
}
export const termsView=()=>`<section class="card terms" lang="${language()}"><h1>${t().termsTitle}</h1><p class="muted">${fill(t().version,{v:shopTermsVersion})}</p><ol>${
  messages().shopTerms.map(({title,text})=>`<li><strong>${title}.</strong> ${text}</li>`).join('')}</ol></section>`;
// A new version of the terms is accepted where the shop learns that it is missing.
export const acceptTermsView=(csrf:string,error?:string)=>(error?`<p class="alert" role="alert">${pick(t().errors,error,t().failed)}</p>`:'')+
  `<form method="post" action="/actions/accept-terms">${csrf}<input type="hidden" name="version" value="${shopTermsVersion}">${acceptBox()}<p><button>${t().acceptButton}</button></p></form>`;
