import {z} from 'zod';
import {fileErrors} from './file-view.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
export const ReviewSchema=z.object({sourceId:z.uuid(),kind:z.string().max(40),previewId:z.uuid(),mappingId:z.uuid(),current:z.boolean(),removed:z.number().int(),
  counts:z.object({total:z.number().int(),matched:z.number().int(),added:z.number().int()}),examples:z.array(z.object({id:z.string(),title:z.string()})).max(50)});
export type SwitchData={review?:z.infer<typeof ReviewSchema>|null;error?:string};

// The file page's words for these speak of uploading a file again.
const switchErrors:Record<string,string>={preview_outdated:'Catalog đã thay đổi sau lần so sánh. Chưa có gì được đổi. Hãy so sánh lại.',
  no_valid_rows:'Nguồn mới không có dòng nào nhập được. Catalog đang dùng được giữ nguyên.',
  deleted_identifier:'Nguồn mới có mã phân loại đã từng bị gỡ khỏi ShowMeOut. Mã đã gỡ không dùng lại được. Hãy đổi mã đó trong nguồn mới rồi so sánh lại.',
  product_changed:'Nguồn mới có mã phân loại đang thuộc một sản phẩm khác. Hãy giữ nguyên mã sản phẩm của phân loại đó rồi so sánh lại.'};

export const cancelForm=(sourceId:string,csrf:string)=>`<details><summary>Không đổi nguồn nữa</summary><form method="post" action="/actions/switch-cancel">${csrf}<input type="hidden" name="sourceId" value="${escape(sourceId)}"><p class="muted">Bỏ nguồn mới đang chuẩn bị. Nguồn đang dùng không bị ảnh hưởng.</p><button>Bỏ nguồn mới</button></form></details>`;
// What replacing the source in use would do, and the only button that does it.
export function switchView({review,error}:SwitchData,csrf:string){
  if(!review&&!error)return '';
  const notice=error==='confirmed'?'<p class="notice" role="status">Bạn đã xác nhận đổi nguồn. ShowMeOut đang nhập catalog mới. <a href="/imports#sync-runs">Xem kết quả ở lịch sử đồng bộ</a>. Nếu catalog vừa thay đổi trong lúc đó, nguồn cũ vẫn được giữ và bạn cần so sánh lại.</p>':
    error?`<p class="alert" role="alert">${escape(switchErrors[error]??fileErrors[error]??'Không xử lý được yêu cầu ('+error+').')}</p>`:'';
  let body='';
  if(review){
    const {counts:c,removed}=review,push=review.kind==='push_api';
    const again=`<form method="post" action="/actions/${push?'push-compare':'switch-compare'}">${csrf}<input type="hidden" name="${push?'id':'mappingId'}" value="${push?review.previewId:review.mappingId}"><button>So sánh lại</button></form>`;
    const numbers=`<div class="metric-grid">${([['Trong nguồn mới',c.total],['Khớp mã đang có',c.matched],['Sản phẩm mới',c.added],['Bị gỡ',removed]] as const).map(([name,n])=>`<div><p class="muted">${name}</p><p class="metric">${n}</p></div>`).join('')}</div>`;
    const list=removed?`<details${review.examples.length<=10?' open':''}><summary>Bị gỡ: ${removed}</summary><div class="table-scroll"><table><caption>${review.examples.length} phân loại đầu</caption><thead><tr><th>Mã phân loại</th><th>Tên</th></tr></thead><tbody>${review.examples.map(e=>
      `<tr><td class="mono">${escape(e.id)}</td><td>${escape(e.title)}</td></tr>`).join('')}</tbody></table></div><p><a href="/catalog/switch/removals.csv">Tải danh sách đầy đủ</a></p></details>`:'';
    body=numbers+list+'<p class="muted">Sản phẩm được so theo đúng mã phân loại, không theo tên. Nguồn đang dùng vẫn chạy cho tới khi bạn xác nhận.</p>'+
      (review.current?`<form method="post" action="/actions/switch-confirm">${csrf}<input type="hidden" name="sourceId" value="${review.sourceId}"><input type="hidden" name="previewId" value="${review.previewId}">
      <label class="confirm"><input required type="checkbox" name="removals" value="${removed}"> <span>${removed?`Tôi đồng ý gỡ ${removed} phân loại và hiểu rằng các mã đó không dùng lại được`:'Tôi hiểu nguồn mới thay toàn bộ catalog. Không có phân loại nào bị gỡ'}</span></label><button>Xác nhận đổi nguồn</button></form><details><summary>So sánh lại</summary>${again}</details>`
      :`<p class="notice" role="status">Catalog đã thay đổi sau lần so sánh này. Hãy so sánh lại trước khi xác nhận.</p>${again}`);
  }
  return `<style>#switch .confirm{display:flex;gap:8px;align-items:flex-start;margin:12px 0;font-weight:400;font-size:15px}#switch .confirm input{flex:none;width:auto;min-height:0;margin:5px 0 0;padding:0}</style><section class="card" id="switch" lang="vi" tabindex="-1"><h2>Đổi nguồn sản phẩm</h2>${notice}${body}</section>`;
}
