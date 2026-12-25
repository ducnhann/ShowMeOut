import {caseMoves,caseReasonText,caseStateText,caseWishes,caseWishText,openCaseStates,type Case} from '../../packages/contracts/cod-orders.ts';
import {fill} from './i18n/vi.ts';
import {language,messages,portalTime} from './i18n/preferences.ts';

export const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
export const said=(text:readonly [string,string])=>text[language()==='vi'?1:0];
// A code from the address bar may be any word, "constructor" too.
export const pick=(texts:Record<string,string>,code:string,otherwise:string)=>Object.hasOwn(texts,code)?texts[code]!:otherwise;
export const option=(value:string,text:string,chosen?:string)=>`<option value="${escape(value)}"${value===chosen?' selected':''}>${escape(text)}</option>`;
const t=()=>messages().cases;

export const caseStyle=`.nowrap,.compare thead th,.sum dd,.log .split>span:last-child{white-space:nowrap}.log .split{flex-wrap:nowrap}.case{border:1px solid var(--line);border-radius:10px;padding:14px;margin:12px 0}.case h3,.case h4{margin:0}.case .thread{list-style:none;margin:12px 0;padding:0}.case .thread li{border-left:3px solid var(--line);padding:2px 0 2px 12px;margin:0 0 12px}.case .thread li.shop{border-color:var(--brand)}.case .thread li.admin{border-color:#cc8617}.case .thread p{margin:2px 0;white-space:pre-line;overflow-wrap:anywhere}.case .photos{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 0}.case .photos img{display:block;width:104px;height:104px;object-fit:cover;border-radius:8px;border:1px solid var(--line)}.badge.bad{background:light-dark(#fbeaea,#492323);color:light-dark(#8a1c1c,#ffbdbd)}form.stack{display:grid;gap:12px;max-width:36rem}form.stack>button,form.stack .row button{justify-self:start}form.stack textarea{min-height:76px}form.stack .row,.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}form.stack fieldset{border:0;margin:0;padding:0;min-width:0}form.stack legend{font-weight:600;font-size:13px;padding:0;margin-bottom:6px}.pick{display:flex;gap:10px;align-items:flex-start;font-weight:400;font-size:14px;padding:6px 0}.pick input{flex:none;width:18px;height:18px;margin:2px 0 0}`;
export const caseBadges=(entry:Pick<Case,'state'|'overdue'|'serious'>)=>`<span class="badge ${openCaseStates.includes(entry.state)?'':'ok'}">${said(caseStateText[entry.state])}</span>${entry.overdue&&openCaseStates.includes(entry.state)?` <span class="badge bad">${t().overdue}</span>`:''}${entry.serious&&openCaseStates.includes(entry.state)?` <span class="badge bad">${t().serious}</span>`:''}`;
export function caseThread(entry:Case){
  const line=(message:Case['messages'][number])=>`<li class="${message.by}"><p><strong>${messages().codOrders.by[message.by]}</strong> · ${t().kinds[message.kind]} <span class="muted">${portalTime(message.at)}</span></p>${message.offer?`<p>${escape(said(caseWishText[message.offer]))}</p>`:''}${message.text?`<p>${escape(message.text)}</p>`:''}${
    message.photos.length?`<div class="photos">${message.photos.map(photo=>`<a href="/case-photos/${photo.id}" target="_blank" rel="noopener"><img src="/case-photos/${photo.id}" alt="${t().photo}" loading="lazy"></a>`).join('')}</div>`:''}</li>`;
  const {decision}=entry;
  return `<p>${escape(said(caseReasonText[entry.reason]))} · ${t().wish}: ${escape(said(caseWishText[entry.wish]))}</p>${entry.dueAt?`<p class="notice">${fill(t().due,{time:portalTime(entry.dueAt)})}</p>`:''}<ol class="thread" aria-label="${t().thread}">${entry.messages.map(line).join('')}</ol>${
    decision?`<p class="notice"><strong>${t().decided}: ${t().outcomes[decision.outcome]}</strong><br>${escape(decision.reason)}${decision.remedy?`<br>${t().kinds.remedied}: ${escape(decision.remedy)}`:''}${decision.sanction==='none'?'':`<br>${t().sanction}: ${escape(pick(t().sanctions,decision.sanction,decision.sanction))}`}</p>`:''}`;
}
type Typed=Record<string,string>|undefined;
// What the shop may answer. It never closes a complaint.
export function shopCase(entry:Case,csrf:string,back:string,typed:Typed,error?:string){
  const moves=caseMoves[entry.state],mine=typed?.caseId===entry.id?typed:undefined;
  const form=(action:string,body:string,button:string)=>`<form class="stack" method="post" action="/actions/case">${csrf}<input type="hidden" name="back" value="${escape(back)}"><input type="hidden" name="order" value="${entry.orderId}"><input type="hidden" name="caseId" value="${entry.id}"><input type="hidden" name="revision" value="${entry.revision}"><input type="hidden" name="action" value="${action}">${body}<button>${button}</button></form>`;
  const text=(label:string,action:string)=>`<label>${label}<textarea name="text" required minlength="2" maxlength="1000">${escape(mine?.action===action?mine.text:'')}</textarea></label>`;
  return `<section class="case" id="case-${entry.id}"><div class="split"><h4>${t().title} ${escape(entry.code)}</h4><span>${caseBadges(entry)}</span></div>${mine&&error?`<p class="alert" role="alert">${escape(error)}</p>`:''}${caseThread(entry)}${
    moves.includes('reply')?`<details${mine?.action==='reply'||entry.state==='waiting_shop'?' open':''}><summary>${t().replyTitle}</summary>${form('reply',`<label>${t().replyKind}<select name="kind">${Object.entries(t().replyKinds).map(([value,name])=>option(value,name,mine?.kind)).join('')}</select></label>
      <label>${t().offer}<select name="offer">${option('',t().noOffer,mine?.offer)}${caseWishes.map(value=>option(value,said(caseWishText[value]),mine?.offer)).join('')}</select><span class="help">${t().offerHint}</span></label>${text(t().text,'reply')}`,t().send)}</details>`:''}${
    moves.includes('remedied')?`<details open><summary>${t().remedied}</summary>${form('remedied',text(t().remediedText,'remedied'),t().remedied)}</details>`:''}<p class="muted">${t().shopAbout}</p></section>`;
}
