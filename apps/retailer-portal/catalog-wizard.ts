import {messages,ui} from './i18n/preferences.ts';
import {adapterView,connectView,onboardingFormView} from './connect-view.ts';
import {feedView,fileStep,fileView,type FileData} from './file-view.ts';
import {pushView} from './push-view.ts';
import {healthView} from './imports-view.ts';
import {cancelForm,switchView} from './switch-view.ts';
import type {PlatformPageData,PortalState,Status} from './view.ts';

type Connection=NonNullable<PlatformPageData['connect']>;
const pending=(data?:FileData)=>data&&fileStep(data)!=='setup';
const pushQueued=(health:PlatformPageData['health'],status?:Status)=>health?.kind==='push_api'&&health.state==='draft'&&status?.jobs.some(j=>j.state==='pending'||j.state==='running');

// The URL selects a method only. The shop's saved data decides which actions are available.
function currentPage(data:Connection,{health,push}:PlatformPageData,status?:Status){
  const {answers,file,feed,adapter}=data;
  if(answers.method)return answers.method;
  if(adapter?.switchError||adapter?.review)return 'switch';
  if(pending(feed)||feed?.source?.state==='draft')return 'feed';
  if(pending(file))return 'csv';
  if(push?.snapshots?.some(s=>s.origin==='push_api'))return 'push';
  if(pushQueued(health,status))return 'push';
  if(adapter?.source)return 'review';
  if(health?.state==='active'||health?.state==='paused')return 'result';
  if(data.requests?.some(r=>r.status!=='done'))return 'help';
  return 'choose';
}

export const wizardStyle=`
.catalog-flow{max-width:1000px;margin:0 auto}
.catalog-flow .heading a{font-size:14px}.catalog-flow .heading{margin-bottom:16px;align-items:center;flex-direction:row;flex-wrap:wrap;gap:8px}
.catalog-flow h1{margin:0}.catalog-flow h2{font-size:21px;letter-spacing:-.35px}
.flow-progress{display:flex;list-style:none;padding:0;margin:0 0 24px;gap:6px}
.flow-progress li{flex:1;min-width:0;font-size:13px;font-weight:600;color:var(--muted);padding-top:7px;border-top:4px solid var(--line)}
.flow-progress .reached{border-color:var(--brand);color:var(--brand)}
.flow-progress [aria-current]{font-weight:700}
.catalog-flow .methods{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:20px 0}
.catalog-flow .method{display:flex;align-items:start;gap:14px;padding:20px;color:var(--ink);text-decoration:none;border:1px solid var(--line);border-radius:10px;transition:background .15s,border-color .15s}
.catalog-flow .method svg{flex:none;box-sizing:content-box;padding:9px;color:var(--brand);background:var(--soft);border-radius:10px}
.method strong{font-size:16px}.method .muted{display:block;margin-top:5px;font-size:14px}.method>span{min-width:0;overflow-wrap:anywhere}
.method small{display:block;font-weight:600;color:var(--brand)}.method span[aria-hidden]{margin-left:auto;color:var(--brand);font-size:18px}
.catalog-flow .method:is(:hover,:focus-visible,.recommended){border-color:var(--brand);background:var(--soft)}
.catalog-flow .method:hover svg,.catalog-flow .recommended svg{background:var(--surface)}
.advisor .fields{grid-template-columns:repeat(2,minmax(0,1fr))}.support{font-size:14px;margin:12px 0 0}
.flow-links{display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin:18px 0 0}
.catalog-flow .fields{align-items:end}.catalog-flow fieldset{min-width:0;margin-top:12px}.catalog-flow .card>form>button{margin-top:12px}.catalog-flow input[type=file]{min-width:0}
@media(max-width:760px){.catalog-flow .methods,.advisor .fields{grid-template-columns:1fr}.catalog-flow .method{padding:14px;gap:10px}.method .muted{font-size:13px}.catalog-flow .method svg{padding:6px;width:20px;height:20px}.method strong{font-size:15px}.flow-progress li{font-size:12px}.catalog-flow h2{font-size:18px}.catalog-flow h1{font-size:24px}.catalog-flow .metric-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.catalog-flow .metric-grid>div{padding:6px 10px}.catalog-flow .metric{font-size:20px}}
`;

export function catalogWizard(data:Connection,platform:PlatformPageData,state:PortalState,status:Status|undefined,connected:boolean,csrf:string,
  mapping:(preview:boolean)=>string,accepted:string,actionError:string){
  const {adapter,file,feed,answers,requests}=data,{push,health,steps}=platform;
  const t=messages().wizard,page=currentPage(data,platform,status);
  const live=health?.state==='active'||health?.state==='paused';
  const back='/catalog?method=choose';
  const retry=`<a class="button" href="/catalog">${t.check}</a>`;
  const refresh=answers.method&&answers.method!=='result'?'/catalog?method='+answers.method:'/catalog';
  const unavailable=`<section class="card"><p role="alert">${t.unavailable}</p><a class="button" href="${refresh}">${t.check}</a></section>`;
  const frame=(step:number,body:string,labels=[t.choose,t.setup,t.review,t.result])=>{
    const progress=labels.map((label,i)=>`<li class="${i<=step?'reached':''}"${i===step?' aria-current="step"':''}>${i+1}. ${label}</li>`).join('');
    const link=page==='choose'?live?`<a href="/catalog?method=result">← ${t.current}</a>`:'':
      `<a href="${back}">${page==='result'?t.change:t.back}</a>`;
    return `<div class="catalog-flow"><div class="heading"><h1>${ui().catalogConnection}</h1>${link}</div><ol class="flow-progress" aria-label="${t.progress}">${progress}</ol>${body}</div>`;
  };
  const complete=()=>{
    if(!health?.kind||!live)return frame(3,unavailable);
    const method={file_upload:'csv',file_feed:'feed',retailer_rest:'fields',push_api:'push',kiotviet:undefined}[health.kind];
    const readiness=steps?.readiness;
    const policy=readiness?.blockers.includes('policies_missing');
    const next=health.state==='active'&&readiness&&!readiness.blockers.includes('no_source')&&
      (!steps?.live||readiness.blockers.length||readiness.unchecked.length)?
      `<a class="button" href="${policy?'/policies':'/readiness'}">${policy?t.policies:t.readiness}</a>`:'';
    const manage=method?`<a${next?'':' class="button"'} href="/catalog?method=${method}">${method==='csv'?t.update:t.manage}</a>`:'';
    return frame(3,`<section class="card" id="source-health"><h2>${t.current}</h2>${healthView(health)}
      ${health.kind==='file_upload'&&file.file?.state==='active'?`<p role="status">${ui().latestFileImportedNewProductsAwait}</p>`:''}
      <div class="flow-links">${next}${manage}${health.offers.commercialStale?`<a href="/imports#stale-offers">${health.offers.commercialStale} · ${ui().offersWithoutACurrentPrice}</a>`:''}<a href="/imports">${t.history}</a></div></section>${accepted}`);
  };
  if(!health&&page!=='help'&&page!=='choose'&&!actionError)return frame(1,actionError+unavailable);
  switch(page){
    case 'choose':return frame(0,(health?'':unavailable)+connectView(answers,live));
    case 'result':return complete();
    case 'help':{
      const sent=requests?.some(r=>r.status!=='done');
      return frame(sent?2:1,requests?onboardingFormView(requests,answers.system,csrf,data.contact):unavailable,[t.choose,t.sendHelp,t.helpStatus]);
    }
    case 'csv':
    case 'feed':{
      const data=page==='csv'?file:feed;
      if(!data||data.unavailable)return frame(1,unavailable);
      const step=fileStep(data);
      const body=page==='csv'?fileView(file,csrf,live&&health?.kind!=='file_upload'):feedView(feed!,csrf);
      return frame(step==='setup'?1:step==='waiting'||step==='blocked'?3:2,body+(step==='waiting'?retry:''),
        [t.choose,t.setup,step==='mapping'?t.mapping:t.review,t.result]);
    }
    case 'push':{
      const pending=push?.snapshots?.some(s=>s.origin==='push_api');
      const active=live&&health?.kind==='push_api';
      if(!pending&&pushQueued(health,status)){
        return frame(3,`<section class="card"><h2>${t.waiting}</h2><p role="status">${t.queued}</p>${retry}</section>`);
      }
      if(!push?.snapshots||(!pending&&!push.keys))return frame(1,unavailable);
      return frame(pending?3:push.keys?.some(k=>!k.revoked_at)?2:1,pushView(push,csrf,active),[t.choose,t.keys,t.sendData,t.review]);
    }
    case 'switch':{
      if(!adapter)return frame(2,unavailable);
      const {review,switchError:error}=adapter;
      const confirmed=error==='confirmed';
      return frame(confirmed?3:2,switchView({review:confirmed?null:review,error},csrf)+(confirmed?retry:
        (review?cancelForm(review.sourceId,csrf):`<a href="/catalog">${t.resume}</a>`)));
    }
    case 'adapter':return frame(1,adapter?adapterView(adapter,connected,csrf):unavailable);
    case 'fields':
    case 'review':{
      const editing=page==='fields';
      const job=status?.jobs.find(j=>j.id===state.jobId);
      if(!editing&&state.jobId&&!actionError){
        if(job?.state==='succeeded'&&live)return complete();
        if(!job||job.state==='succeeded')return frame(3,unavailable);
        const failed=job.state==='dead';
        return frame(3,`<section id="import" class="card"><h2>${failed?t.blocked:t.waiting}</h2><p role="status">${failed?t.retryImport:t.queued}</p>
          <div class="flow-links">${failed?`<a class="button" href="/catalog?method=fields">${t.editFields}</a>`:retry}<a href="/imports">${t.history}</a></div></section>`);
      }
      if(!adapter)return frame(1,actionError+unavailable);
      const current=live&&health?.kind==='retailer_rest'&&!adapter.source;
      if(!connected||(!adapter.source&&!current&&!actionError)){
        return frame(1,actionError+adapterView(adapter,false,csrf));
      }
      const preview=!!state.preview&&!editing;
      const hint=preview?'':`<p class="muted">${adapter.replaces&&adapter.source?ui().newCatalogSourceNotInUse+' · ':''}${ui().adapterDataReceivedChooseColumnsUnder} ${ui().selectSourceFields}${ui().previewConfirmAndThen} ${adapter.replaces&&adapter.source?ui().compareWithTheCurrentCatalog:ui().runYourFirstImport}.</p>`;
      const edit=preview?`<a href="/catalog?method=fields">← ${t.editFields}</a>`:
        current?`<a href="/catalog?method=result">← ${t.current}</a>`:`<a href="/catalog?method=adapter">← ${t.editAddress}</a>`;
      return frame(2,`<div id="adapter">${hint}${mapping(preview)}${edit}
        ${adapter.replaces&&adapter.source?cancelForm(adapter.source.id,csrf):''}</div>`,[t.choose,t.setup,preview?t.review:t.mapping,t.result]);
    }
  }
}
