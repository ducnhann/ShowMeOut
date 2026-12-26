import type {FastifyInstance,FastifyReply} from 'fastify';
import type {Pool} from 'pg';
import {z} from 'zod';
import {buyerLanguage,formatMoney,tr,vietnamTime} from '../../packages/contracts/buyer-locale.ts';
import {BuyerActionSchema,buyerReasons,caseReasons,caseReasonText,caseStateText,caseWishes,caseWishText,lostStages,openCaseStates,reasonText,saidReason,type Case,type CodOrder,type EventKind} from '../../packages/contracts/cod-orders.ts';
import {policyTopics} from '../../packages/contracts/shop-checkout.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {maxPhotos,readPhotos} from './cod-cases.ts';
import type {CodOrders} from './cod-orders.ts';
import {buyerScript,escape,page,secure} from './page.ts';

export const viaShowMeOut=()=>tr('Ordered through ShowMeOut · you pay on delivery','Đặt qua ShowMeOut · trả tiền khi nhận hàng');
const money=(amount:number)=>formatMoney(amount,'VND',buyerLanguage());
export const maskedEmail=(email:string)=>email.replace(/^(.)(.*)(@.*)$/,(_,first:string,rest:string,domain:string)=>first+'•'.repeat(Math.min(Math.max(rest.length,2),6))+domain);
const line=(label:string,value:string)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`;
// A lost order asks for no money, so its figure is only called a total.
const amounts=(order:CodOrder)=>`<dl class="ledger">${line(tr('Goods','Tiền hàng'),money(order.subtotal))}${order.discount?line(tr('Discount','Giảm giá'),'−'+money(order.discount)):''}${line(tr('Delivery','Phí giao'),order.shippingFee?money(order.shippingFee):tr('Free','Miễn phí'))}</dl>`+
  `<p class="total"><span>${lostStages.includes(order.stage)?tr('Order total','Tổng đơn'):tr('Pay on delivery','Trả khi nhận hàng')}</span><strong>${money(order.cod)}</strong></p>`;
const topicText=():Record<string,string>=>({confirm:tr('Confirming','Xác nhận đơn'),delivery:tr('Delivery time','Thời gian giao'),inspection:tr('Checking the parcel','Kiểm hàng'),cancel:tr('Canceling','Hủy đơn'),returns:tr('Returns','Đổi trả'),refund:tr('Refunds','Hoàn tiền'),complaint:tr('Complaints','Khiếu nại')});
// The shop's own terms, folded away so that they never push the order button down the page.
export const policyList=(policies:Record<string,string>,shop:{name:string;support:string;phone:string;email:string},brief?:string)=>`<details class="shop-policies"><summary${brief?` aria-label="${tr('','Chính sách của ')}${escape(shop.name)}${tr('’s terms','')}">${brief}`:`>${tr('','Chính sách của ')}${escape(shop.name)}${tr('’s terms','')}`}</summary>`+
  policyTopics.filter(topic=>policies[topic]).map(topic=>`<div class="policy-fact"><h3>${topicText()[topic]}</h3><p>${escape(policies[topic])}</p></div>`).join('')+
  `<div class="policy-fact"><h3>${tr('Contact','Liên hệ')}</h3><p>${escape([shop.support,shop.phone,shop.email].filter(Boolean).join('\n'))}</p></div><p class="muted">${tr('Written by the shop.','Nội dung do shop cung cấp.')}</p></details>`;
const itemsOf=(items:CodOrder['items'])=>`<ul class="items">${items.map(entry=>`<li><span>${entry.quantity} × ${escape(entry.title)}</span><span>${money(entry.quantity*entry.unitPrice)}</span></li>`).join('')}</ul>`;
// Before and after, line by line. A line that is missing afterwards was dropped.
export function comparison(before:{items:CodOrder['items'];subtotal:number;discount:number;cod:number},after:typeof before,fee:number){
  const left=[...after.items],match=(entry:CodOrder['items'][number])=>{const at=left.findIndex(other=>entry.variantId?other.variantId===entry.variantId:other.title===entry.title);return at<0?undefined:left.splice(at,1)[0]};
  const cell=(entry?:CodOrder['items'][number])=>entry?`${entry.quantity} × <span>${money(entry.unitPrice)}</span>`:`<strong>${tr('removed','bỏ món')}</strong>`;
  const rows=before.items.map(entry=>{const now=match(entry),changed=!now||now.quantity!==entry.quantity||now.unitPrice!==entry.unitPrice;return `<tr${changed?' class="changed"':''}><th scope="row">${escape(entry.title)}</th><td>${cell(entry)}</td><td>${cell(now)}</td></tr>`}).join('');
  const sum=(label:string,a:string,b:string,strong=false)=>`<tr${strong?' class="sum"':''}><th scope="row">${label}</th><td><span>${a}</span></td><td><span>${b}</span></td></tr>`;
  return `<div class="compare"><table><caption>${tr('What changes','Nội dung thay đổi')}</caption><thead><tr><th scope="col">${tr('Item','Sản phẩm')}</th><th scope="col">${tr('Before','Trước')}</th><th scope="col">${tr('After','Sau')}</th></tr></thead><tbody>${rows}`+
    `${before.discount||after.discount?sum(tr('Discount','Giảm giá'),'−'+money(before.discount),'−'+money(after.discount)):''}${sum(tr('Delivery','Phí giao'),fee?money(fee):tr('free','miễn phí'),fee?money(fee):tr('free','miễn phí'))}${sum(tr('Pay on delivery','Trả khi nhận hàng'),money(before.cod),money(after.cod),true)}</tbody></table></div>`;
}

function headline(order:CodOrder):[string,string]{
  const by=order.dueAt?vietnamTime(order.dueAt):'',shop=escape(order.sellerName),nothing=tr('You pay nothing.','Bạn không phải trả tiền.');
  switch(order.stage){
    case 'requested':return [tr('Waiting for the shop','Chờ shop xác nhận'),tr(`${shop} checks its stock and answers by email before ${by}.`,`${shop} kiểm tra hàng và trả lời qua email trước ${by}.`)];
    case 'awaiting_buyer':return [tr('The shop asks to change your order','Shop xin điều chỉnh đơn'),tr(`Compare below and answer before ${by}. Without an answer the order is canceled.`,`Xem so sánh bên dưới và trả lời trước ${by}. Quá hạn, đơn sẽ hủy.`)];
    case 'preparing':return [tr('The shop is preparing your order','Shop đang chuẩn bị hàng'),tr('You get an email when it is on its way.','Bạn sẽ nhận email khi hàng được gửi đi.')];
    case 'shipped':return [tr('Your order is on its way','Hàng đang trên đường giao'),tr(`Pay ${money(order.cod)} when it arrives, then press “I received it”.`,`Trả ${money(order.cod)} khi nhận hàng, rồi bấm “Đã nhận hàng”.`)];
    case 'delivered':return [tr('Did it arrive?','Bạn đã nhận hàng chưa?'),tr(`The shop says it was delivered. Without an answer or a complaint the order completes by itself, not before ${by}.`,`Shop báo đã giao. Nếu bạn không trả lời và không khiếu nại, đơn tự hoàn tất, sớm nhất lúc ${by}.`)];
    case 'delivery_failed':return [tr('Delivery did not succeed','Giao hàng chưa thành công'),tr('The shop will try again or cancel the order.','Shop sẽ giao lại hoặc hủy đơn.')];
    case 'completed':return [tr('Order completed','Đơn đã hoàn tất'),order.endedBy==='system'?tr('It was completed by itself because no problem was reported in time.','Đơn tự hoàn tất vì không có vấn đề nào được báo trong thời hạn.'):tr('You confirmed that it arrived. Thank you.','Bạn đã xác nhận nhận hàng. Cảm ơn bạn.')];
    case 'rejected':return [tr('The shop cannot take this order','Shop không nhận đơn này'),nothing];
    case 'canceled':return [tr('This order was canceled','Đơn đã hủy'),(order.endedBy==='buyer'?tr('You canceled it. ','Bạn đã hủy đơn này. '):order.endedBy==='shop'?tr('The shop canceled it. ','Shop đã hủy đơn này. '):tr('It was canceled because an answer did not come in time. ','Đơn tự hủy vì quá thời hạn trả lời. '))+nothing];
  }
}
function progress(order:CodOrder){
  if(lostStages.includes(order.stage))return '';
  const now={requested:0,awaiting_buyer:0,preparing:1,shipped:2,delivery_failed:2,delivered:3,completed:4}[order.stage as 'requested'];
  return `<ol class="track">${[tr('Ordered','Đã đặt'),tr('Preparing','Chuẩn bị'),tr('Sent','Đang giao'),tr('Delivered','Đã giao'),tr('Completed','Hoàn tất')].map((name,index)=>`<li${index<=now?' class="done"':''}${index===now?' aria-current="step"':''}>${index<=now?'<i aria-hidden="true"></i>':''}${name}</li>`).join('')}</ol>`;
}
const eventText=():Record<EventKind,string>=>({placed:tr('You placed the order','Bạn đặt đơn'),confirmed:tr('The shop confirmed','Shop xác nhận đơn'),rejected:tr('The shop refused','Shop từ chối'),proposed:tr('The shop asked for a change','Shop xin điều chỉnh'),price_lowered:tr('The shop lowered the price and confirmed','Shop giảm giá và xác nhận đơn'),
  withdrawn:tr('The shop took the change back','Shop thu hồi điều chỉnh'),agreed:tr('You agreed to the change','Bạn đồng ý thay đổi'),declined:tr('You did not agree to the change','Bạn không đồng ý thay đổi'),canceled:tr('Canceled','Đơn bị hủy'),shipped:tr('The shop sent it','Shop gửi hàng'),delivered:tr('The shop says it was delivered','Shop báo đã giao'),
  failed:tr('Delivery failed','Giao không thành công'),completed:tr('Completed','Hoàn tất'),nudged:tr('The shop sent a reminder','Shop gửi lời nhắc'),upgraded:tr('Moved to the new order steps','Chuyển sang quy trình mới')});
const said=(reason:CodOrder['reason'])=>escape(saidReason(reason,buyerLanguage()==='vi'));
const whoText=()=>({buyer:tr('you','bạn'),shop:'shop',admin:'ShowMeOut',system:tr('automatic','tự động')});
const history=(order:CodOrder)=>`<details class="more"><summary>${tr('History','Lịch sử đơn')}</summary><ol class="history">${order.events.map(event=>`<li><span>${vietnamTime(event.at)}</span> ${eventText()[event.kind]} (${whoText()[event.by]})${said(event.reason)?`: ${said(event.reason)}`:''}</li>`).join('')}</ol></details>`;

const style=`<style>.track{display:grid;grid-template-columns:repeat(5,1fr);list-style:none;margin:20px 0 26px;padding:0;text-align:center}.track li{position:relative;padding-top:38px;font-size:13.5px;line-height:1.35;font-weight:600;color:var(--muted)}.track li::before{content:"";position:absolute;z-index:1;left:50%;top:0;width:28px;height:28px;margin-left:-14px;border-radius:50%;background:#fff;box-shadow:inset 0 0 0 3px var(--line)}.track li+li::after{content:"";position:absolute;left:-50%;top:12px;width:100%;height:4px;background:var(--line)}
.track li.done{color:var(--ink)}.track li.done::before{background:var(--ok);box-shadow:none}.track li.done i{position:absolute;z-index:2;left:50%;top:7px;width:7px;height:12px;margin-left:-4px;border:solid #fff;border-width:0 3px 3px 0;transform:rotate(45deg)}.track li.done::after{background:var(--ok)}.track li[aria-current]{font-weight:800}.track li[aria-current]::before{box-shadow:0 0 0 5px #ffbe3d80}
.order{display:grid;gap:18px;align-items:start}.order>*{min-width:0;margin:0}.order .side{background:linear-gradient(170deg,#fff3cf,#fff 45%)}.order .recipient-facts{background:none;padding:0;margin:0 0 14px}.order .side>h2{margin:0 0 8px}@media(min-width:960px){.order{grid-template-columns:minmax(0,1fr) 25rem;gap:22px}}
.shop-said{border-radius:12px;background:var(--soft);padding:12px 16px;margin:14px 0;white-space:pre-line;overflow-wrap:anywhere}.answers{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;margin:22px 0}.answers form{flex:1 1 12rem}.answers button{width:100%;min-width:0;margin:0}.more{margin:0;border-top:1px solid var(--line)}.more>summary{cursor:pointer;font-weight:600;color:var(--blue);min-height:52px;display:flex;align-items:center;justify-content:space-between;gap:12px;list-style:none}.more>summary::-webkit-details-marker{display:none}.more>summary::after{content:'+';font-size:22px;font-weight:400;line-height:1}.more[open]>summary::after{content:'−'}.more[open]{padding-bottom:20px}.more form{margin-top:6px;display:grid;gap:16px}.more button,.case form button{margin-top:0;justify-self:start}.danger{background:var(--tag)}.more .wrong{margin:6px 0 0}@media(hover:hover) and (pointer:fine){.danger:hover{background:#8c1c16}}
.history{padding-left:20px;margin:4px 0}.history li{margin:8px 0;overflow-wrap:anywhere}.history span{color:var(--muted);font-size:14px;margin-right:6px}.compare{overflow-x:auto;margin:16px 0}.compare td span,.compare thead th{white-space:nowrap}.compare table{width:100%;border-collapse:separate;border-spacing:0;background:#f3faf6;border-radius:18px;overflow:hidden}.compare caption{text-align:left;font-weight:700;padding:0 0 8px}.compare th,.compare td{padding:11px 12px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top;font-weight:400;overflow-wrap:anywhere}.compare td{white-space:nowrap}.compare thead th{font-size:14px;color:var(--muted)}.compare .changed{background:var(--yellow-soft)}.compare .sum>*{font-weight:700}
.case{border-radius:20px;background:#e8f3fd;padding:18px;margin:12px 0}.case h3{margin:0;font-size:17px;overflow-wrap:anywhere}.case ol{list-style:none;padding:0;margin:14px 0}.case li{border-top:1px solid var(--line);padding:12px 0}.case li p{margin:4px 0 0;white-space:pre-line;overflow-wrap:anywhere}.photos{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.photos img{width:96px;height:96px;object-fit:cover;border-radius:10px;border:1px solid var(--line)}.case form{display:grid;gap:12px;margin-top:14px}input[type=file]{padding:11px}@media(max-width:480px){.track li{font-size:12px}.compare th,.compare td{padding:8px;font-size:14px}.compare td{white-space:normal}}</style>`;
const messageText=():Record<string,string>=>({opened:tr('opened the complaint','mở khiếu nại'),message:tr('wrote','nhắn'),evidence:tr('asked for proof','yêu cầu bằng chứng'),offer:tr('offered','đề xuất'),explain:tr('explained','giải trình'),agreed:tr('agreed to the solution','đồng ý cách giải quyết'),escalated:tr('asked ShowMeOut to step in','yêu cầu ShowMeOut can thiệp'),
  overdue:tr('The shop did not answer in time. ShowMeOut takes over','Shop quá hạn trả lời, chuyển ShowMeOut xử lý'),taken:tr('took the case','tiếp nhận vụ việc'),ask:tr('asked','yêu cầu thông tin'),decision:tr('decided','kết luận'),remedied:tr('says it was put right','báo đã khắc phục'),verified:tr('confirmed that it was put right','xác nhận đã khắc phục'),closed:tr('closed the case','đóng vụ việc')});
const photoField=(id:string)=>`<div><label for="${id}">${tr(`Photos (optional, up to ${maxPhotos}, 5 MB each)`,`Ảnh (không bắt buộc, tối đa ${maxPhotos} ảnh, mỗi ảnh 5 MB)`)}</label><input id="${id}" name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple></div>`;
function caseCard(entry:Case,here:string){
  const act=(body:string,upload=false)=>`<form method="post" action="${here}/cases/${entry.id}"${upload?' enctype="multipart/form-data"':''}><input type="hidden" name="revision" value="${entry.revision}">${body}</form>`,open=openCaseStates.includes(entry.state);
  return `<section class="case" id="case-${entry.id}" aria-label="${escape(entry.code)}"><h3>${escape(entry.code)} · ${tr(...caseReasonText[entry.reason])}</h3><p class="muted">${tr(...caseStateText[entry.state])}${entry.dueAt?` · ${tr('the shop has until ','shop có đến ')}${vietnamTime(entry.dueAt)}`:''} · ${tr('You asked for: ','Bạn muốn: ')}${tr(...caseWishText[entry.wish])}</p>`+
    `<ol>${entry.messages.map(message=>`<li><span class="muted">${vietnamTime(message.at)} · ${message.by==='system'?'':escape(message.by==='buyer'?tr('You','Bạn'):message.by==='shop'?entry.sellerName:'ShowMeOut')+' '}${messageText()[message.kind]}${message.offer?`: ${tr(...caseWishText[message.offer])}`:''}</span>${message.text?`<p>${escape(message.text)}</p>`:''}${message.photos.length?`<div class="photos">${message.photos.map((photo,index)=>`<a href="${here}/photos/${photo.id}"><img src="${here}/photos/${photo.id}" alt="${tr('Photo','Ảnh')} ${index+1}" loading="lazy"></a>`).join('')}</div>`:''}</li>`).join('')}</ol>`+
    (entry.decision&&entry.decision.outcome!=='both_agree'?`<p class="shop-said"><strong>${tr('ShowMeOut’s decision: ','Kết luận của ShowMeOut: ')}</strong>${escape(entry.decision.reason)}${entry.decision.remedy?`\n${tr('The shop has to: ','Shop phải: ')}${escape(entry.decision.remedy)}`:''}</p>`:'')+
    (open?(['waiting_buyer','remedy_required'].includes(entry.state)&&!(entry.state==='waiting_buyer'&&entry.handler)?act(`<button name="action" value="agree">${tr('This solves it','Đồng ý, đã giải quyết xong')}</button>`):'')+
      act(`<div><label for="text-${entry.id}">${tr('Your message','Tin nhắn của bạn')}</label><textarea id="text-${entry.id}" name="text" rows="3" required minlength="2" maxlength="1000"></textarea></div>${photoField('photos-'+entry.id)}<button class="secondary" name="action" value="reply">${tr('Send','Gửi')}</button>`,true)+
      (!entry.handler&&['waiting_shop','waiting_buyer'].includes(entry.state)?act(`<p class="muted">${tr('Not getting anywhere with the shop?','Không thống nhất được với shop?')}</p><button class="secondary" name="action" value="escalate">${tr('Ask ShowMeOut to step in','Yêu cầu ShowMeOut can thiệp')}</button>`):''):'')+'</section>';
}

// link: the code of the page's own address. Without it (right after ordering) the page only shows the order.
export function orderPage(order:CodOrder,link?:string,notice?:string){
  const [title,about]=headline(order),here='/orders/link/'+link;
  const send=(action:string,text:string,look='',body='')=>`<form method="post" action="${here}/${action}"><input type="hidden" name="revision" value="${order.revision}">${body}<button${look?` class="${look}"`:''}>${text}</button></form>`;
  const choose=(id:string,name:string,label:string,rows:[string,string][])=>`<div><label for="${id}">${label}</label><select id="${id}" name="${name}" required><option value="">${tr('Choose','Chọn')}</option>${rows.map(([value,text])=>`<option value="${value}">${escape(text)}</option>`).join('')}</select></div>`;
  const cancel=`<details class="more"><summary>${tr('Cancel the order','Hủy đơn')}</summary>${send('cancel',tr('Yes, cancel this order','Xác nhận hủy đơn'),'danger',`<p>${tr('A canceled order cannot be opened again.','Đơn đã hủy thì không mở lại được.')}</p>${choose('cancel-reason','reason',tr('Reason','Lý do'),buyerReasons.map(code=>[code,tr(...reasonText[code])]))}<div><label for="cancel-text">${tr('Tell the shop more (needed for “Another reason”)','Nói thêm với shop (bắt buộc nếu chọn “Lý do khác”)')}</label><textarea id="cancel-text" name="text" rows="2" maxlength="300"></textarea></div>`)}</details>`;
  const answers=!link?`<p class="card">${tr('The link to follow, cancel and confirm this order is on its way to ','Link để theo dõi, hủy và xác nhận nhận hàng đang được gửi tới ')}<strong>${escape(maskedEmail(order.recipient.email))}</strong>. ${tr('You can close this tab.','Bạn có thể đóng tab này.')}</p>`:
    order.stage==='awaiting_buyer'?`<div class="answers">${send('agree',tr('Agree to the change','Đồng ý thay đổi'))}${send('decline',tr('Cancel the order','Hủy đơn'),'secondary')}</div>`:
    order.stage==='requested'||order.stage==='preparing'?cancel:
    order.stage==='shipped'||order.stage==='delivered'?`<div class="answers">${send('received',tr('I received it','Đã nhận hàng'))}</div>`:'';
  const complain=link&&order.canComplain?`<details class="more"${notice==='case'?' open':''}><summary>${tr('Something is wrong? Send a complaint','Có vấn đề? Gửi khiếu nại')}</summary><form method="post" action="${here}/cases" enctype="multipart/form-data"><p class="muted">${tr('The shop and ShowMeOut both get it right away.','Shop và ShowMeOut nhận được ngay.')}</p>${choose('case-reason','reason',tr('What happened','Vấn đề'),caseReasons.map(code=>[code,tr(...caseReasonText[code])]))}`+
    `${choose('case-wish','wish',tr('What do you want','Bạn muốn'),caseWishes.map(code=>[code,tr(...caseWishText[code])]))}<div><label for="case-text">${tr('Describe it','Mô tả')}</label><textarea id="case-text" name="text" required minlength="5" maxlength="1000" rows="4"></textarea></div>${photoField('case-photos')}<button class="secondary">${tr('Send the complaint','Gửi khiếu nại')}</button></form></details>`:'';
  const {recipient,proposal}=order,notices={changed:tr('This order changed since you opened it. Check it again below.','Đơn vừa thay đổi. Bạn xem lại bên dưới nhé.'),reason:tr('Choose a reason. “Another reason” needs a few words.','Chọn lý do. “Lý do khác” cần ghi thêm vài chữ.'),
    photo_unreadable:tr('A photo could not be read. Use JPG, PNG or WebP.','Có ảnh không đọc được. Dùng ảnh JPG, PNG hoặc WebP.'),photo_too_large:tr('A photo is larger than 5 MB.','Có ảnh lớn hơn 5 MB.'),photo_limit:tr(`Send at most ${maxPhotos} photos at a time.`,`Mỗi lần gửi tối đa ${maxPhotos} ảnh.`),case_full:tr('This complaint cannot take more messages or photos.','Khiếu nại này đã đủ số tin nhắn hoặc ảnh.')} as Record<string,string>;
  return page(title,style+`<div class="order"><section class="lone">`+(notice&&notices[notice]?`<p role="alert">${notices[notice]}</p>`:'')+progress(order)+
    (said(order.reason)&&order.stage!=='awaiting_buyer'?`<p class="shop-said"><strong>${tr('Reason: ','Lý do: ')}</strong>${said(order.reason)}</p>`:'')+(order.shopMessage?`<p class="shop-said"><strong>${tr('The shop writes: ','Shop nhắn: ')}</strong>${escape(order.shopMessage)}</p>`:'')+
    (proposal?`${said(proposal.reason)?`<p class="shop-said"><strong>${tr('Reason: ','Lý do: ')}</strong>${said(proposal.reason)}</p>`:''}${comparison(order,proposal,order.shippingFee)}`:`<h2>${tr('Items','Sản phẩm')}</h2>${itemsOf(order.items)}${amounts(order)}`)+answers+
    (order.original?`<details class="more"><summary>${tr('How it was changed','Đơn đã được điều chỉnh')}</summary>${comparison(order.original,order,order.shippingFee)}</details>`:'')+
    (link&&(order.cases.length||complain)?`<h2>${tr('Complaints','Khiếu nại')}</h2>${order.cases.map(entry=>caseCard(entry,here)).join('')}${complain}`:'')+
    `</section><aside class="lone side"><h2>${tr('Deliver to','Giao đến')}</h2><dl class="ledger recipient-facts">${([[tr('Recipient','Người nhận'),recipient.name],[tr('Phone','Điện thoại'),recipient.phone],[tr('Address','Địa chỉ'),recipient.address],[tr('Note','Ghi chú'),recipient.deliveryNote]] as const).map(([label,value])=>value?line(label,escape(value)):'').join('')}</dl>`+
    `<p class="muted">${tr('Order','Mã đơn')} <strong>${escape(order.code)}</strong> · ${vietnamTime(order.createdAt)}</p>${history(order)}${order.terms?policyList(order.terms.policies,{name:order.sellerName,...order.terms}):''}</aside></div>${link?buyerScript:''}`,order.sellerName,viaShowMeOut(),{wide:true,card:false,lead:`<span role="status">${about}</span>`});
}
const askPage=(sent:boolean)=>page(tr('Get a new order link','Nhận lại link đơn hàng'),sent?`<p role="status">${tr('If the order code and email match, a new link is on its way. Older links to that order then stop working.','Nếu mã đơn và email khớp nhau, link mới đang được gửi tới email đó. Các link cũ của đơn sẽ ngừng hoạt động.')}</p>`:
  `<p>${tr('Order links stop working 30 days after the order ended. Type the order code and the email you ordered with.','Link đơn hàng hết hạn sau 30 ngày kể từ khi đơn kết thúc. Nhập mã đơn và email bạn đã dùng để đặt.')}</p><form class="card" method="post" action="/orders/new-link"><div class="form-grid"><div class="field"><label for="code">${tr('Order code','Mã đơn')}</label><input id="code" name="code" required maxlength="20" placeholder="SMXXXXXX" autocomplete="off"></div><div class="field"><label for="email">Email</label><input id="email" name="email" type="email" required maxlength="254" autocomplete="email"></div></div><button>${tr('Send me a new link','Gửi link mới')}</button></form>${buyerScript}`,'ShowMeOut',viaShowMeOut());
export const lostOrderPage=(code:string)=>page(tr('This order link does not work','Không mở được đơn hàng'),`<p role="alert">${code==='shopping_rate_limited'?tr('Too many requests. Try again in a minute.','Bạn thao tác quá nhanh. Thử lại sau một phút.'):tr('The link is wrong, was replaced by a newer one, or has expired.','Link sai, đã được thay bằng link mới hơn, hoặc đã hết hạn.')}</p><a class="back" href="/orders/new-link">${tr('Get a new link by email','Nhận lại link qua email')}</a>`,'ShowMeOut',viaShowMeOut());

// A form with pictures, or an ordinary one: its texts by name, and the pictures that were chosen.
async function formOf(body:unknown,type=''){
  if(!Buffer.isBuffer(body))return {fields:z.record(z.string(),z.string()).parse(body??{}),files:[] as Buffer[]};
  const data=await new Response(new Uint8Array(body),{headers:{'content-type':type}}).formData().catch(()=>{throw new AppError('invalid_request',400)}),fields:Record<string,string>={},files:Buffer[]=[];
  for(const [name,value] of data.entries()){
    if(typeof value==='string'){if(name in fields)throw new AppError('invalid_request',400);fields[name]=value}
    else if(value.size)files.push(Buffer.from(await value.arrayBuffer()));
  }
  return {fields,files};
}
export function registerOrderPages(app:FastifyInstance,_pool:Pool,orders:CodOrders){
  const html=(reply:FastifyReply,body:string)=>{secure(reply,true);return reply.type('text/html').send(body)};
  const code=(params:unknown)=>{const parsed=z.object({code:z.string().regex(/^[-\w]{43}$/)}).safeParse(params);if(!parsed.success)throw new AppError('order_link_expired',404);return parsed.data.code};
  app.addContentTypeParser('multipart/form-data',{parseAs:'buffer'},(_request,body,done)=>done(null,body));
  app.get('/orders/new-link',async(_request,reply)=>html(reply,askPage(false)));
  app.post('/orders/new-link',{bodyLimit:2048},async(request,reply)=>{
    const form=z.strictObject({code:z.string().max(20),email:z.string().max(254)}).parse(request.body);
    await orders.askForLink(form.code,form.email);void orders.run();
    return html(reply,askPage(true));
  });
  // Opening the link changes nothing: mail programs open links by themselves.
  app.get('/orders/link/:code',async(request,reply)=>{
    const link=code(request.params),order=await orders.open(link);
    if(!order)throw new AppError('order_link_expired',404);
    return html(reply,orderPage(order,link,String((request.query as {notice?:string}).notice??'')));
  });
  app.get('/orders/link/:code/photos/:photo',async(request,reply)=>{
    const image=await orders.cases.photo(z.uuid().parse((request.params as {photo:string}).photo),{link:code(request.params)});
    secure(reply);return reply.type('image/webp').header('x-content-type-options','nosniff').send(image);
  });
  const back=(reply:FastifyReply,link:string,notice?:string)=>{void orders.run();secure(reply);return reply.code(303).header('location','/orders/link/'+link+(notice?'?notice='+notice:'')).send()};
  // Refusals the page explains itself. Anything else is a broken request.
  const refused=(error:unknown)=>{
    if(error instanceof AppError&&['order_changed','case_changed','case_already_open','case_not_possible'].includes(error.code))return 'changed';
    if(error instanceof AppError&&['photo_unreadable','photo_too_large','photo_limit','case_full'].includes(error.code))return error.code;
    throw error;
  };
  const text=(max:number)=>z.string().transform(value=>value.replace(/\r\n?/g,'\n').trim()).pipe(z.string().max(max)),revision=z.coerce.number().int().positive();
  app.post('/orders/link/:code/cases',{bodyLimit:(maxPhotos*5+1)*1024*1024},async(request,reply)=>{
    const link=code(request.params),{fields,files}=await formOf(request.body,request.headers['content-type']);
    const input=z.strictObject({reason:z.enum(caseReasons),wish:z.enum(caseWishes),text:text(1000).pipe(z.string().min(5))}).parse(fields);
    let notice:string|undefined;
    try{await orders.cases.openCase(link,input,await readPhotos(files))}catch(error){notice=refused(error)}
    return back(reply,link,notice);
  });
  app.post('/orders/link/:code/cases/:id',{bodyLimit:(maxPhotos*5+1)*1024*1024},async(request,reply)=>{
    const link=code(request.params),id=z.uuid().parse((request.params as {id:string}).id),{fields,files}=await formOf(request.body,request.headers['content-type']);
    const input=z.strictObject({action:z.enum(['reply','agree','escalate']),revision,text:text(1000).optional()}).parse(fields);
    let notice:string|undefined;
    try{await orders.cases.buyer(link,id,input,await readPhotos(files))}catch(error){notice=refused(error)}
    return back(reply,link,notice);
  });
  app.post('/orders/link/:code/:action',{bodyLimit:16384},async(request,reply)=>{
    const link=code(request.params),action=z.enum(['agree','decline','cancel','received']).parse((request.params as {action:string}).action);
    const form=z.strictObject({revision,reason:z.string().max(40).optional(),text:text(300).optional()}).parse(request.body);
    const input=BuyerActionSchema.safeParse({action,revision:form.revision,...(action==='cancel'?{reason:{code:form.reason,...(form.text?{text:form.text}:{})}}:{})});
    if(!input.success)return back(reply,link,'reason');
    let notice:string|undefined;
    try{await orders.buyerStep(link,input.data)}catch(error){notice=refused(error)}
    return back(reply,link,notice);
  });
}
