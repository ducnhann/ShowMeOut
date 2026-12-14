import {z} from 'zod';
import {cancelForm,ReviewSchema} from './switch-view.ts';
import {catalogSizes,onboardingSystems,ONBOARDING_PAGE,type OnboardingRequest} from '../api/onboarding.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
type System=typeof onboardingSystems[number];
export const systemNames:Record<System,string>={kiotviet:'KiotViet',sapo:'Sapo',haravan:'Haravan',shopify:'Shopify',
  export:'Phần mềm khác có xuất file',database:'Database riêng',excel:'Excel hoặc chưa có hệ thống'};
export const sizeNames:Record<typeof catalogSizes[number],string>={under_100:'Dưới 100 phân loại','100_1000':'100 đến 1.000 phân loại','1000_10000':'1.000 đến 10.000 phân loại',over_10000:'Trên 10.000 phân loại'};
const frequencies={often:'Nhiều lần mỗi ngày',daily:'Hằng ngày',weekly:'Hằng tuần hoặc ít hơn'} as const;
export const WizardQuery=z.object({system:z.enum(onboardingSystems),frequency:z.enum(['often','daily','weekly'])}).partial();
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
export function recommend(system:System,frequency:keyof typeof frequencies):{use:Method[];later:Method[];priceWarning:boolean}{
  const use:Method[]=system==='database'?['adapter','help']:['kiotviet','sapo','haravan','shopify'].includes(system)?['csv','help']:system==='export'?['feed','csv']:['csv'];
  return {use,later:system==='kiotviet'?['kiotviet']:[],priceWarning:use.includes('csv')&&frequency!=='weekly'};
}
const methods:Record<Method,{name:string;text:string;link?:[string,string]}>={
  csv:{name:'Tải file CSV',text:'Xuất sản phẩm ra file, tải lên, xem trước rồi xác nhận. Không cần lập trình.',link:['#catalog-file','Tải file lên']},
  kiotviet:{name:'KiotViet',text:'Sản phẩm, giá và tồn kho sẽ tự cập nhật từ KiotViet.'},
  feed:{name:'Đường dẫn file tự cập nhật',text:'ShowMeOut tự đọc file mà phần mềm của bạn xuất định kỳ ra một đường dẫn HTTPS.',link:['#feed','Nhập đường dẫn']},
  adapter:{name:'Kết nối database',text:'Một chương trình chỉ đọc chạy ở phía bạn và gửi dữ liệu sản phẩm cho ShowMeOut. Mật khẩu database không rời khỏi máy của bạn.',link:['#adapter','Nhập địa chỉ adapter']},
  help:{name:'ShowMeOut hỗ trợ kết nối',text:'Để lại thông tin, chúng tôi liên hệ và làm cùng bạn lần đầu.',link:['#onboarding','Gửi yêu cầu']},
  push:{name:'Push API',text:'Hệ thống của bạn tự gửi sản phẩm qua HTTPS.',link:['#push-api','Tạo khóa']}
};
const card=(method:Method)=>{const m=methods[method];return `<article class="method"><h3>${m.name}</h3><p>${m.text}</p>${m.link?`<a href="${m.link[0]}">${m.link[1]}</a>`:'<span class="badge">Sắp có</span>'}</article>`};
const options=(names:Record<string,string>,selected?:string)=>'<option value="">Chọn</option>'+Object.entries(names).map(([value,name])=>`<option value="${value}" ${value===selected?'selected':''}>${name}</option>`).join('');

export function connectView(answers:WizardAnswers,connected:boolean){
  const {system,frequency}=answers,advice=system&&frequency?recommend(system,frequency):undefined;
  const questions=`<form method="get" action="/catalog#connect"><div class="fields"><label>Bạn đang quản lý sản phẩm ở đâu?<select required name="system">${options(systemNames,system)}</select></label>
    <label>Giá và tồn kho thay đổi thường xuyên thế nào?<select required name="frequency">${options(frequencies,frequency)}</select></label></div><p><button>Xem cách kết nối phù hợp</button></p></form>`;
  const result=advice?`<div id="recommendation"><h3>Phù hợp với bạn</h3><div class="methods">${[...advice.use,...advice.later].map(card).join('')}</div>${
    advice.priceWarning?'<p class="notice" role="status">Giá lấy từ file chỉ hiện trong 15 phút sau khi xuất. Giá của bạn thay đổi thường xuyên, nên người mua thường sẽ thấy “Xem giá tại cửa hàng” thay cho giá.</p>':''}</div>`:'';
  const all=`<details><summary>Xem tất cả cách kết nối</summary><div class="methods">${(['csv','feed','adapter','help','kiotviet'] as const).map(card).join('')}</div><h3>Tích hợp cho lập trình viên</h3><div class="methods">${card('push')}</div></details>`;
  const style='<style>#connect>details:first-child{border-top:0;margin-top:0;padding-top:0}.methods{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;margin:12px 0}.method{border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin:0}</style>';
  const body=questions+result+all;
  return style+`<section class="card" id="connect" lang="vi" tabindex="-1">${connected?`<details ${advice?'open':''}><summary>Đổi cách kết nối</summary>${body}</details>`:`<h2>Kết nối catalog của bạn</h2><p>Shop chưa có nguồn sản phẩm. Trả lời hai câu hỏi để chọn cách phù hợp.</p>${body}`}</section>`;
}

const adapterErrors:Record<string,string>={
  unauthorized:'Adapter từ chối mã truy cập. Kiểm tra CATALOG_ADAPTER_TOKEN ở máy của bạn và nhập lại đúng mã đó.',
  unreachable:'Không kết nối được tới địa chỉ này. Kiểm tra tên miền, chứng chỉ HTTPS và adapter đang chạy. Địa chỉ phải truy cập được từ Internet.',
  timeout:'Adapter không trả lời trong 5 giây. Kiểm tra kết nối tới database và thử lại.',
  invalid_snapshot:'Địa chỉ này có trả lời nhưng dữ liệu không đúng định dạng catalog. Kiểm tra địa chỉ có trỏ tới adapter không, hoặc adapter đang bận vì có bốn lượt đọc dở dang.',
  missing_fields:'Dữ liệu thiếu cột bắt buộc. Kiểm tra CATALOG_COLUMNS và view sản phẩm.',
  invalid_input:'Địa chỉ phải có dạng https://catalog.shop-cua-ban.vn, không có đường dẫn phía sau. Không dùng địa chỉ nội bộ.',
  source_credentials_missing:'Hãy nhập mã truy cập của adapter.',source_in_use:'Shop đang dùng chính adapter này. Để đổi mã truy cập, liên hệ ShowMeOut.',
  source_superseded:'Cấu hình vừa được thay đổi ở nơi khác. Hãy tải lại trang.',source_not_configured:'Hãy lưu địa chỉ adapter trước.',rate_limited:'Bạn đã kiểm tra quá nhiều lần. Hãy thử lại sau một phút.',
  shop_busy:'Catalog của shop đang được nhập. Hãy thử lại sau ít phút.'};
export const AdapterSchema=z.object({replaces:z.boolean(),source:z.object({id:z.uuid(),origin:z.string(),hasSecret:z.boolean()}).nullable(),review:ReviewSchema.nullable()});
export type AdapterData=z.infer<typeof AdapterSchema>&{error?:string;switchError?:string};
export function adapterView({replaces,source,error}:AdapterData,connected:boolean,csrf:string){
  const alert=error?`<p class="notice" role="alert">${escape(adapterErrors[error]??'Không xử lý được yêu cầu ('+error+').')}</p>`:'';
  const status=alert||!source?alert:connected?`<p role="status">Đã đọc được dữ liệu từ adapter. Tiếp theo, chọn cột ở mục <a href="#source">Select source fields</a>, xem trước, xác nhận rồi ${replaces?'so sánh với catalog hiện tại':'nhập lần đầu'}.</p>`
    :'<p class="notice" role="status">Đã lưu địa chỉ nhưng hiện chưa đọc được dữ liệu. Bấm kiểm tra để xem lý do.</p>';
  const form=`<p>Adapter là chương trình chỉ đọc chạy ở máy chủ của bạn. Cài adapter theo tài liệu <span class="mono">docs/ADAPTER_SETUP.md</span>, rồi nhập địa chỉ và mã truy cập tại đây. Không nhập mật khẩu database.</p>
    <form method="post" action="/actions/adapter-connect">${csrf}<div class="fields"><label>Địa chỉ adapter<input required type="url" name="origin" maxlength="200" placeholder="https://catalog.shop-cua-ban.vn" value="${escape(source?.origin)}"></label>
    <label>Mã truy cập${source?.hasSecret?' (để trống nếu không đổi)':''}<input ${source?.hasSecret?'':'required'} type="password" name="token" maxlength="512" autocomplete="off"></label></div><p><button>Lưu và kiểm tra kết nối</button></p></form>`;
  return `<section class="card" id="adapter" lang="vi" tabindex="-1"><h2>Kết nối database qua adapter</h2>${replaces?`<p class="muted">Shop đang có nguồn sản phẩm. Nguồn đó vẫn chạy cho tới khi bạn so sánh và xác nhận đổi.</p>`:''}${status}${replaces&&!source&&!error?`<details><summary>Đổi sang adapter khác</summary>${form}</details>`:form}${replaces&&source?cancelForm(source.id,csrf):''}</section>`;
}

export function onboardingFormView(requests:OnboardingRequest[]|undefined,system:System|undefined,csrf:string){
  const open=requests?.find(r=>r.status!=='done');
  const status=open?`<p role="status">Yêu cầu của bạn ${open.status==='new'?'đã được gửi và đang chờ ShowMeOut tiếp nhận':'đang được ShowMeOut xử lý'}. Gửi lại biểu mẫu để sửa thông tin.</p>`:'';
  return `<section class="card" id="onboarding" lang="vi" tabindex="-1"><h2>ShowMeOut hỗ trợ kết nối</h2>${status}${requests?`<form method="post" action="/actions/onboarding-request">${csrf}<div class="fields">
    <label>Hệ thống đang dùng<select required name="system">${options(systemNames,open?.system??system)}</select></label><label>Số lượng sản phẩm<select required name="catalogSize">${options(sizeNames,open?.catalogSize)}</select></label></div>
    <label>Liên hệ (điện thoại hoặc email)<input required name="contact" minlength="3" maxlength="200" value="${escape(open?.contact)}"></label>
    <label>Ghi chú<textarea name="note" maxlength="1000" rows="3">${escape(open?.note)}</textarea></label><p class="muted">Không ghi mật khẩu hoặc khóa truy cập vào đây. ShowMeOut không gửi email tự động.</p><button>${open?'Cập nhật yêu cầu':'Gửi yêu cầu'}</button></form>`
    :'<p role="status">Chưa đọc được yêu cầu của bạn. Hãy tải lại trang.</p>'}</section>`;
}

export function onboardingListView(requests:OnboardingRequest[]|undefined,csrf:string){
  const names={new:'New',in_progress:'In progress',done:'Done'};
  const rows=requests?.map(r=>`<tr><td><strong>${escape(r.shopName)}</strong><br><span class="mono">${escape(r.sellerId)}</span></td><td lang="vi">${systemNames[r.system]}<br>${sizeNames[r.catalogSize]}</td>
    <td>${escape(r.contact)}${r.note?`<p class="muted">${escape(r.note)}</p>`:''}</td><td>${escape(r.createdAt.slice(0,16).replace('T',' '))} UTC</td><td class="row-actions stack"><span class="badge ${r.status==='done'?'ok':''}">${names[r.status]}</span>
    <form method="post" action="/actions/onboarding-state">${csrf}<input type="hidden" name="id" value="${r.id}">${(['new','in_progress','done'] as const).filter(s=>s!==r.status).map(s=>`<button name="status" value="${s}">${names[s]}</button>`).join('')}</form></td></tr>`).join('');
  return `<section class="card" id="onboarding-requests"><h2>Connection help requests</h2>${requests&&requests.length>=ONBOARDING_PAGE?`<p class="muted">Showing ${ONBOARDING_PAGE} requests, the oldest open ones first. Mark finished requests as done to see more.</p>`:''}${requests===undefined?'<p role="status">Requests are unavailable. Refresh this page.</p>':!rows?'<p role="status">No shop has asked for help.</p>':
    `<div class="table-scroll"><table class="wide"><thead><tr><th>Shop</th><th>System and size</th><th>Contact</th><th>Sent</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`}</section>`;
}
