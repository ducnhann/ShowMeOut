import {z} from 'zod';
import {FileColumnsSchema,fileFields,templateColumns,type FileField} from '../../packages/contracts/catalog-file.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const errorSchema=z.object({row:z.number().int(),field:z.string().max(40).optional(),code:z.string().max(80)});
export const CatalogFileSchema=z.object({file:z.object({id:z.uuid(),state:z.string().max(20),outcomeCode:z.string().max(120).nullable(),mode:z.enum(['partial','full_snapshot']),
  exportedAt:z.iso.datetime().nullable(),uploadedAt:z.iso.datetime(),total:z.number().int(),headers:z.array(z.string().max(200)).max(100),columns:FileColumnsSchema.nullable(),
  errorCount:z.number().int(),errors:z.array(errorSchema).max(50),mappingApproved:z.boolean()}).nullable()});
const example=z.object({id:z.string(),title:z.string(),price:z.number().nullable(),url:z.string().max(4096).optional(),was:z.number().nullable().optional()});
const groups=['new','updated','unchanged','removed'] as const;
export const FilePreviewSchema=z.object({previewId:z.uuid(),counts:z.object({rows:z.number(),valid:z.number(),existing:z.number(),new:z.number(),updated:z.number(),unchanged:z.number(),removed:z.number(),invalid:z.number()}),
  examples:z.object({new:z.array(example),updated:z.array(example),unchanged:z.array(example),removed:z.array(example)}),errors:z.array(errorSchema).max(50),errorCount:z.number().int(),
  blockers:z.array(z.string().max(80)).max(20),repeated:z.object({observedAt:z.string().nullable()}).nullable(),replaces:z.boolean()});
export const FileRowsSchema=z.object({previewId:z.uuid(),rows:z.array(z.union([z.string(),errorSchema]))});
export type FileData={file?:NonNullable<z.infer<typeof CatalogFileSchema>['file']>;preview?:z.infer<typeof FilePreviewSchema>;error?:string;unavailable?:true};

export const fieldNames:Record<FileField,string>={ma_san_pham:'Mã sản phẩm',ma_bien_the:'Mã phân loại',ten:'Tên',gia_ban:'Giá bán (VND)',ton_kho:'Tồn kho',url:'Link sản phẩm',anh:'Link ảnh',
  ten_san_pham:'Tên chung của sản phẩm',danh_muc:'Danh mục',kich_co:'Kích cỡ',mau:'Màu'};
const optionalFields:FileField[]=['ten_san_pham','danh_muc','kich_co','mau'];
// Row errors, refusals of the whole file, and outcomes.
export const fileErrors:Record<string,string>={
  invalid_price:'Giá phải là số đồng nguyên, ví dụ 150000 hoặc 150.000',unknown_stock_label:'Giá trị tồn kho không khớp hai nhãn đã chọn',missing_value:'Thiếu giá trị',invalid_value:'Giá trị không hợp lệ',
  https_required:'Link phải bắt đầu bằng https://',duplicate_variant:'Mã phân loại bị lặp trong file',deleted_identifier:'Mã này đã bị gỡ và không thể dùng lại',product_changed:'Mã phân loại này đang thuộc sản phẩm khác',
  row_too_long:'Dòng dài quá 8 KB',wrong_column_count:'Số cột không khớp dòng tiêu đề',
  file_required:'Hãy chọn một file CSV.',file_too_large:'File lớn hơn 10 MB.',file_encoding:'File không phải UTF-8. Trong Excel, chọn Lưu thành “CSV UTF-8”.',header_required:'Dòng đầu tiên phải là tên các cột.',
  invalid_header:'Tên cột bị trùng hoặc quá dài.',too_many_columns:'File có hơn 100 cột.',too_many_rows:'File có hơn 10.000 dòng.',file_empty:'File không có dòng dữ liệu nào.',malformed_quotes:'Dấu nháy kép trong file không đóng đúng chỗ.',
  export_time_required:'Hãy nhập thời điểm xuất file, hoặc chọn “Tôi không biết thời điểm xuất file”.',export_time_ambiguous:'Bạn vừa nhập thời điểm xuất file vừa chọn không biết. Hãy chọn một.',export_time_in_future:'Thời điểm xuất file nằm trong tương lai.',
  import_in_progress:'File trước đang được nhập. Hãy đợi xong rồi tải file mới.',file_already_decided:'File này đã được xử lý. Hãy tải file mới.',missing_columns:'Một cột đã chọn không có trong file.',columns_required:'Hãy chọn cột cho từng thông tin.',
  upload_expired:'File đã quá 24 giờ. Hãy tải lại.',source_superseded:'Cấu hình nguồn đã thay đổi. Hãy tải lại file.',preview_required:'Hãy xem trước rồi xác nhận.',
  preview_outdated:'Catalog đã thay đổi sau lần xem trước. Không có gì được nhập. Hãy kiểm tra lại bản xem trước, hoặc tải lại file.',mapping_not_approved:'Hãy xác nhận các cột đã chọn.',
  acknowledge_removals_required:'Hãy xác nhận số sản phẩm bị gỡ.',attestation_required:'Hãy xác nhận đây là lần xuất file mới.',
  no_valid_rows:'Không có dòng nào hợp lệ.',unidentified_rows:'Có dòng không đọc được mã phân loại, nên không thể biết sản phẩm nào sẽ bị gỡ. Hãy sửa các dòng lỗi.',catalog_too_large:'Catalog sẽ vượt 10.000 phân loại.',
  older_observation:'Catalog đã có dữ liệu bằng hoặc mới hơn thời điểm xuất file này. Nếu shop đang dùng nguồn tự cập nhật, hãy nhờ ShowMeOut tạm dừng nguồn đó trước.',undated_replay:'Nội dung này đã được nhập rồi.',full_baseline_required:'Sau khi bỏ qua một file, lần kế tiếp phải chọn “Thay toàn bộ catalog”.',
  full_file_required_to_replace:'Shop đang dùng một nguồn khác. Để chuyển sang file, hãy chọn “Thay toàn bộ catalog”.',invalid_replacement:'Khi thay nguồn khác, mọi dòng phải hợp lệ.',
  shop_busy:'Catalog của shop đang được nhập. Hãy thử lại sau ít phút.',rate_limited:'Hệ thống đang nhận quá nhiều yêu cầu. Hãy thử lại sau một phút.',
  replaced_by_upload:'Đã được thay bằng file mới hơn.',invalid_input:'Thông tin gửi lên không hợp lệ. Hãy kiểm tra lại.'};
const message=(code:string)=>escape(fileErrors[code]??'Không xử lý được yêu cầu ('+code+').');
const time=(at:string)=>new Date(Date.parse(at)+7*3600000).toISOString().slice(0,16).replace('T',' ');
const money=(value:number|null|undefined)=>value==null?'Xem giá tại cửa hàng':value.toLocaleString('vi-VN')+' ₫';
const modes={partial:'Cập nhật sản phẩm có trong file và thêm sản phẩm mới. Sản phẩm không có trong file giữ nguyên.',
  full_snapshot:'Thay toàn bộ catalog. Sản phẩm không có trong file sẽ bị gỡ và không thể dùng lại mã đó.'};

// The form's time is Vietnam time. Never guessed: the shop states it or says it does not know.
export function exportTime(value:string|undefined,unknown:boolean){
  if(unknown)return 'unknown';
  return value&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)?(value.length===16?value+':00':value)+'+07:00':undefined;
}

export function fileView({file,preview,error,unavailable}:FileData,csrf:string){
  const id=file?`<input type="hidden" name="id" value="${file.id}">`:'';
  const check=(name:string,text:string,value='on')=>`<label class="confirm"><input required type="checkbox" name="${name}" value="${value}"> <span>${text}</span></label>`;
  const upload=`<form method="post" action="/actions/file-upload" enctype="multipart/form-data">${csrf}<label>File CSV (tối đa 10 MB, 10.000 dòng)<input required type="file" name="file" accept=".csv,text/csv"></label>
    <fieldset><legend>Cách áp dụng</legend><label class="confirm"><input type="radio" name="mode" value="partial" checked> <span>${modes.partial}</span></label><label class="confirm"><input type="radio" name="mode" value="full_snapshot"> <span>${modes.full_snapshot}</span></label></fieldset>
    <label>Thời điểm xuất file (giờ Việt Nam)<input type="datetime-local" name="exportedAt"></label><label class="confirm"><input type="checkbox" name="unknown" value="on"> <span>Tôi không biết thời điểm xuất file</span></label>
    <p class="muted">Giá và tồn kho chỉ hiện trong 15 phút kể từ thời điểm này, sau đó người mua thấy “Xem giá tại cửa hàng”. Nếu không biết, file không thay đổi giá và tồn kho đang có, còn sản phẩm mới chưa hiện giá.</p><button>Tải lên và kiểm tra</button></form>`;
  const errorTable=(errors:z.infer<typeof errorSchema>[],count:number,link='')=>!count?'':`<details open><summary>${count} lỗi trong file</summary><div class="table-scroll"><table><thead><tr><th>Dòng</th><th>Cột</th><th>Lỗi</th></tr></thead><tbody>${errors.map(e=>
    `<tr><td>${e.row}</td><td>${escape(fieldNames[e.field as FileField]??'')}</td><td>${message(e.code)}</td></tr>`).join('')}</tbody></table></div>${link}</details>`;

  function decided(f:NonNullable<FileData['file']>,facts:string){
    const status=({queued:'File đã được xác nhận và đang chờ nhập. Tải lại trang để xem kết quả.',active:'File gần nhất đã được nhập. Sản phẩm mới còn chờ ShowMeOut duyệt trước khi người mua nhìn thấy.',
      confirmed:'Bạn đã xác nhận file. Shop đang có nguồn khác, nên super admin của ShowMeOut sẽ so sánh và xác nhận việc thay thế. Catalog hiện tại vẫn hoạt động.',
      rejected:'File gần nhất không được nhập. Catalog giữ nguyên.',skipped:'File gần nhất đã bị bỏ qua.',expired:'File gần nhất đã hết hạn.',blocked:'Đã thử nhập ba lần nhưng không thành công.'} as Record<string,string>)[f.state];
    const recover=f.state!=='blocked'?'':`<form method="post" action="/actions/file-retry">${csrf}${id}<button>Thử lại</button></form><details><summary>Bỏ qua file này</summary><p class="muted">File kế tiếp phải thay toàn bộ catalog.</p>
      <form method="post" action="/actions/file-skip">${csrf}${id}<label>Lý do<input required name="reason" maxlength="200"></label>${check('confirm','Tôi hiểu thao tác này không hoàn tác được')}<button>Bỏ qua</button></form></details>`;
    return `<article id="file-status"><h3>File gần nhất</h3>${facts}<p role="status">${status??escape(f.state)}${f.outcomeCode&&['rejected','blocked'].includes(f.state)?' '+message(f.outcomeCode):''}</p>${recover}</article>`;
  }
  function waiting(f:NonNullable<FileData['file']>,facts:string){
    const saved=f.columns??{columns:Object.fromEntries(fileFields.filter(x=>f.headers.includes(x)).map(x=>[x,x])) as Partial<Record<FileField,string>>,inStock:templateColumns.inStock,outOfStock:templateColumns.outOfStock};
    const select=(field:FileField)=>{const extra=optionalFields.includes(field);
      return `<label>${fieldNames[field]}${extra?' (không bắt buộc)':''}<select ${extra?'':'required '}name="${field}"><option value="">${extra?'Không có':'Chọn cột'}</option>${f.headers.filter(Boolean).map(h=>`<option value="${escape(h)}" ${saved.columns[field]===h?'selected':''}>${escape(h)}</option>`).join('')}</select></label>`};
    const columns=`<form method="post" action="/actions/file-columns">${csrf}${id}<div class="fields">${fileFields.map(select).join('')}
      <label>Chữ ghi “còn hàng” trong file<input required name="inStock" maxlength="80" value="${escape(saved.inStock)}"></label><label>Chữ ghi “hết hàng” trong file<input required name="outOfStock" maxlength="80" value="${escape(saved.outOfStock)}"></label></div><p><button>Lưu cột và xem trước</button></p></form>`;
    const start=`<article id="file-preview" tabindex="-1"><h3>File đang chờ xác nhận</h3>${facts}`;
    if(!f.columns||!preview)return start+(f.columns?'':'<p>Chọn cột trong file tương ứng với từng thông tin.</p>')+errorTable(f.errors,f.errorCount)+columns+'</article>';
    const c=preview.counts,names={new:'Sản phẩm mới',updated:'Thay đổi',unchanged:'Giữ nguyên',removed:'Bị gỡ'};
    const download=(list:string,text:string)=>`<p><a href="/catalog/file/${f.id}/${list}.csv">${text}</a></p>`;
    const numbers=`<div class="metric-grid">${([...groups,'invalid'] as const).map(g=>`<div><p class="muted">${g==='invalid'?'Dòng lỗi':names[g]}</p><p class="metric">${c[g]}</p></div>`).join('')}</div>`;
    const lists=groups.filter(g=>c[g]).map(g=>`<details ${g==='removed'?'open':''}><summary>${names[g]}: ${c[g]}</summary><div class="table-scroll"><table><caption>${preview.examples[g].length} phân loại đầu</caption><thead><tr><th>Mã phân loại</th><th>Tên</th><th>Giá</th></tr></thead><tbody>${preview.examples[g].map(e=>
      `<tr><td class="mono">${escape(e.id)}</td><td>${escape(e.title)}</td><td>${e.was!=null&&e.was!==e.price?`<s>${money(e.was)}</s> `:''}${e.price===null&&e.url?.startsWith('https://')?`<a href="${escape(e.url)}" rel="noopener noreferrer" target="_blank">${money(null)}</a>`:money(e.price)}</td></tr>`).join('')}</tbody></table></div>${g==='removed'?download('removals','Tải danh sách đầy đủ'):''}</details>`).join('');
    const problems=errorTable(preview.errors,preview.errorCount,download('errors','Tải danh sách lỗi'))+(c.invalid?'<p class="muted">Dòng lỗi không được nhập. Sản phẩm đã có giữ thông tin cũ.</p>':'');
    const confirm=preview.blockers.length?`<div class="alert" role="status">${preview.blockers.map(b=>`<p>${message(b)}</p>`).join('')}</div>`:
      `<form method="post" action="/actions/file-confirm">${csrf}${id}<input type="hidden" name="previewId" value="${preview.previewId}">`+
      (f.mappingApproved?'':check('approve','Các cột đã chọn đúng với dữ liệu của shop'))+
      (f.mode==='full_snapshot'?check('removals',c.removed?`Tôi đồng ý gỡ ${c.removed} phân loại và hiểu rằng các mã đó không dùng lại được`:'Tôi hiểu file này thay toàn bộ catalog. Không có phân loại nào bị gỡ',String(c.removed)):'')+
      (preview.repeated?check('attest',`Nội dung giống hệt file đã nhập${preview.repeated.observedAt?' (xuất lúc '+time(preview.repeated.observedAt)+')':''}. Tôi xác nhận đây là lần xuất mới. ShowMeOut không tự kiểm tra được điều này`):'')+
      `<button>${preview.replaces?'Xác nhận và gửi super admin duyệt':'Xác nhận nhập'}</button></form>`;
    return start+numbers+lists+problems+confirm+`<details><summary>Sửa cột</summary>${columns}</details></article>`;
  }
  const open=!!file&&['staged','previewed'].includes(file.state),busy=!!file&&['queued','blocked'].includes(file.state);
  const facts=file?`<p>${file.total} dòng · ${file.mode==='partial'?'Cập nhật theo file':'Thay toàn bộ catalog'} · ${file.exportedAt?'Xuất lúc '+time(file.exportedAt):'Không rõ thời điểm xuất'}</p>`:'';
  const body=unavailable?'<p role="status">Chưa đọc được trạng thái file. Hãy tải lại trang.</p>':
    (file?open?waiting(file,facts):decided(file,facts):'')+(busy?'':open?`<details><summary>Tải file khác thay file này</summary>${upload}</details>`:upload);
  return `<style>#catalog-file .confirm{display:flex;gap:8px;align-items:flex-start;margin:12px 0;font-weight:400;font-size:15px}#catalog-file .confirm input{flex:none;width:auto;min-height:0;margin:5px 0 0;padding:0}#catalog-file th{white-space:nowrap}#catalog-file legend{font-weight:600;font-size:13px;margin-top:14px}#catalog-file form>label:not(.confirm){margin-top:12px}</style>
  <section class="card" id="catalog-file" lang="vi" tabindex="-1"><h2>Tải file CSV</h2>${error?`<p class="alert" role="alert">${message(error)}</p>`:''}<p>Lưu file từ Excel ở dạng “CSV UTF-8”, hoặc bắt đầu từ <a href="/catalog/file/template.csv">file mẫu</a>. Không có gì được nhập trước khi bạn xác nhận.</p>${body}</section>`;
}
