import {messages,language} from './i18n/preferences.ts';
import {storePolicyLimits,type StorePolicies} from '../../packages/contracts/store-policies.ts';
import {fill} from './i18n/vi.ts';

const t=()=>(messages().policies);
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
// Store policies the retailer publishes for shoppers' questions. The retailer stores them; this page only edits its plain text.
export function policiesView(policies:{state:'connected';policies:StorePolicies;own?:boolean}|{state:'not_configured'}|undefined,csrf:string,error?:string,failure?:{status:number;issues:string[]},saved=false){
  const heading=`<div class="heading" lang="${language()}"><div><p class="eyebrow">${t().eyebrow}</p><h1>${t().title}</h1><p class="muted">${t().lead}</p></div><a class="refresh" href="/policies">${t().refresh}</a></div>`;
  if(error&&!failure)return heading+`<section class="card" lang="${language()}"><h2 tabindex="-1" autofocus role="alert">${t().failed}</h2><p>${escape(error)}</p><p>${t().failedAbout}</p><a href="/policies">${t().reload}</a> · <a href="/login">${t().signIn}</a></section>`;
  if(policies?.state!=='connected')return heading+`<section class="card" lang="${language()}"><h2>${t().missingTitle}</h2><p role="status">${t().missing}</p></section>`;
  const current=policies.policies,limit=storePolicyLimits;
  // A shop that has saved nothing yet is shown the marketplace text; its first save makes its own.
  const fallback=policies.own===false?`<p class="notice" role="status" lang="${language()}">${t().fallback}</p>`:'';
  const rows=Array.from({length:limit.faq},(_,index)=>current.faq[index]??{question:'',answer:''});
  const vi=language()==='vi';
  const field=(name:string)=>`id="policy-${name}" name="${name}"${failure?.issues.includes(name)?' aria-invalid="true"':''}`;
  // The newline after <textarea> keeps a value that itself starts with a line break: HTML drops only the first one.
  const area=(name:string,label:string,value:string,max:number,rows=5)=>`<label>${label}<textarea ${field(name)} rows="${rows}" maxlength="${max}">\n${escape(value)}</textarea></label>`;

  const labels:Record<string,string>={shipping:t().shipping,returns:t().returns,contact:t().contact};
  const blank=rows.findIndex(row=>!row.question&&!row.answer);
  const faq=rows.map((entry,index)=>{
    labels['question'+index]=t().question+' '+(index+1);
    labels['answer'+index]=t().answer+' '+(index+1);
    return `<fieldset class="faq"><legend>${t().question} ${index+1}</legend><label>${t().question}<input ${field('question'+index)} maxlength="${limit.question}" value="${escape(entry.question)}"></label>${area('answer'+index,t().answer,entry.answer,limit.answer,3)}</fieldset>`;
  });
  const visible=rows.map((row,i)=>!!(row.question||row.answer)||i===blank);
  const extra=faq.filter((_,i)=>!visible[i]).join('');
  const questions=faq.filter((_,i)=>visible[i]).join('')+(extra?`<details><summary>${vi?'Thêm câu hỏi':'Add questions'}</summary>${extra}</details>`:'');
  const reason=failure?.status===400?(vi?'Cần sửa dữ liệu':'Check these fields'):failure?.status===409?
    (vi?'Bản đã lưu có thể đã thay đổi. Đối chiếu trước khi sửa bản mới nhất.':'Compare your draft with the latest version before editing it.'):
    (vi?'Chưa xác nhận được kết quả. Kiểm tra bản đã lưu trước khi gửi lại.':'Outcome unknown. Check the saved version before retrying.');
  const notice=failure?`<section class="card"><h2 role="alert" tabindex="-1" autofocus>${reason}</h2>
    <p>${failure.issues.map(key=>`<a href="#policy-${escape(key)}">${escape(labels[key])}</a>`).join(', ')}</p>
    ${failure.status===409?`<p>${t().failedAbout}</p>`:''}
    <a href="/policies" target="_blank" rel="noopener">${t().reload} ↗</a>
    <details><summary>${vi?'Mã hỗ trợ':'Support code'}</summary>${escape(error)}</details></section>`:
    saved?`<p class="notice" role="status">${vi?'Đã lưu bản':'Saved version'} ${current.revision}</p>`:'';

  const style='<style>#store-policies textarea{margin:6px 0 18px;resize:vertical;line-height:1.5}#store-policies .faq{border:1px solid #e1e6e2;border-radius:10px;background:var(--surface);padding:12px 16px 2px;margin:0 0 12px}#store-policies legend{font-weight:600;font-size:12px;letter-spacing:.4px;text-transform:uppercase;color:var(--muted);padding:0 6px}#store-policies .faq input{margin-bottom:12px}#store-policies .faq textarea{margin-bottom:12px}</style>';
  return heading+style+notice+fallback+`<section class="card" id="store-policies" tabindex="-1" lang="${language()}"><div class="split"><h2>${t().formTitle}</h2><span class="badge ok">${escape(fill(t().revision,{n:current.revision}))}</span></div><p>${t().about}</p><p><strong>${t().required}</strong></p><form method="post" action="/actions/store-policies">${csrf}<input type="hidden" name="expectedRevision" value="${escape(current.revision)}">${area('shipping',t().shipping+' *',current.shipping,limit.shipping)}${area('returns',t().returns+' *',current.returns,limit.returns)}${area('contact',t().contact,current.contact,limit.contact,3)}<h3>${t().faq}</h3><p class="muted">${fill(t().faqLead,{n:limit.faq})}</p>${questions}<p class="muted">${t().saveAbout}</p><button>${t().save}</button></form></section><section class="card" lang="${language()}"><h2>${t().limitsTitle}</h2><p>${fill(t().limits,limit)}</p><p>${t().facts}</p></section>`;
}
