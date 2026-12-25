import type {FastifyInstance,FastifyReply} from 'fastify';
import type {Pool} from 'pg';
import {z} from 'zod';
import {buyerLanguage,formatMoney,tr,vietnamTime} from '../../packages/contracts/buyer-locale.ts';
import {lostStages,type CodOrder} from '../../packages/contracts/cod-orders.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {complaintStages,maxComplaints,type CodOrders} from './cod-orders.ts';
import {escape,itemsSummary,page,policySummary,secure} from './page.ts';
import {sellerStorePolicies} from './store-policies.ts';

export const viaShowMeOut=()=>tr('Ordered through ShowMeOut · you pay on delivery','Đặt qua ShowMeOut · trả tiền khi nhận hàng');
const money=(amount:number)=>formatMoney(amount,'VND',buyerLanguage());
export const maskedEmail=(email:string)=>email.replace(/^(.)(.*)(@.*)$/,(_,first:string,rest:string,domain:string)=>first+'•'.repeat(Math.min(Math.max(rest.length,2),6))+domain);
// On a request the fee is still unknown. Once it is known, the amount to pay is the only large figure on the page.
// A lost order asks for no money, so its figure is only called a total.
export function amounts(goods:{subtotal:number;discount:number;total:number},shippingFee:number|null,lost=false){
  const line=(label:string,value:string)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`;
  return `<dl class="ledger">${line(tr('Goods','Tiền hàng'),money(goods.subtotal))}${goods.discount?line(tr('Discount','Giảm giá'),'−'+money(goods.discount)):''}`+
    `${line(tr('Delivery','Phí giao'),shippingFee===null?tr('the shop tells you by email','shop báo qua email'):money(shippingFee))}</dl>`+
    `<p class="total"><span>${shippingFee===null?tr('Goods total','Tổng tiền hàng'):lost?tr('Order total','Tổng đơn'):tr('Pay on delivery','Trả khi nhận hàng')}</span><strong>${money(goods.total+(shippingFee??0))}</strong></p>`;
}
const recipientFacts=(recipient:CodOrder['recipient'])=>`<dl class="ledger recipient-facts">${([[tr('Recipient','Người nhận'),recipient.name],[tr('Phone','Điện thoại'),recipient.phone],[tr('Address','Địa chỉ'),recipient.address],[tr('Note','Ghi chú'),recipient.deliveryNote]] as const)
  .map(([label,value])=>value?`<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`:'').join('')}</dl>`;

function headline(order:CodOrder):[string,string]{
  const by=order.dueAt?vietnamTime(order.dueAt):'',shop=escape(order.sellerName),pay=money(order.total+(order.shippingFee??0));
  switch(order.stage){
    case 'requested':return [tr('Waiting for the shop','Chờ shop xác nhận'),tr(`${shop} checks its stock and tells you the delivery fee by email before ${by}.`,`${shop} kiểm tra hàng và báo phí giao qua email trước ${by}.`)];
    case 'awaiting_buyer':return [tr('Do you agree to the final price?','Bạn đồng ý với giá cuối chứ?'),tr(`${shop} has the goods and added the delivery fee. Answer before ${by}, or the order is canceled by itself.`,`${shop} còn hàng và đã báo phí giao. Trả lời trước ${by}, nếu không đơn sẽ tự hủy.`)];
    case 'agreed':return [tr('The shop is preparing your order','Shop đang chuẩn bị hàng'),tr('You get an email when it is on its way.','Bạn sẽ nhận email khi hàng được gửi đi.')];
    case 'shipped':return [tr('Your order is on its way','Hàng đang trên đường giao'),tr(`Pay ${pay} when it arrives, then press “I received it”. Without an answer the order is completed by itself at ${by}.`,`Trả ${pay} khi nhận hàng, rồi bấm “Đã nhận hàng”. Nếu bạn không bấm, đơn tự hoàn tất lúc ${by}.`)];
    case 'received':return [tr('Order completed','Đơn đã hoàn tất'),order.endedBy==='system'?tr('It was completed by itself, 7 days after the shop sent it.','Đơn tự hoàn tất sau 7 ngày kể từ lúc shop gửi hàng.'):tr('You confirmed that it arrived. Thank you.','Bạn đã xác nhận nhận hàng. Cảm ơn bạn.')];
    case 'rejected':return [tr('The shop cannot take this order','Shop không nhận đơn này'),tr('You pay nothing.','Bạn không phải trả tiền.')];
    case 'canceled':return [tr('You canceled this order','Bạn đã hủy đơn này'),tr('You pay nothing.','Bạn không phải trả tiền.')];
    case 'expired':return [tr('The order was canceled by itself','Đơn đã tự hủy'),order.shippingFee===null?tr('The shop did not answer in time. You pay nothing.','Shop chưa trả lời trong thời hạn. Bạn không phải trả tiền.'):tr('The final price was not agreed to in time. You pay nothing.','Giá cuối chưa được đồng ý trong thời hạn. Bạn không phải trả tiền.')];
    case 'undelivered':return [tr('The parcel was not delivered','Giao hàng không thành công'),tr('The shop reported that the parcel came back. If this is wrong, send a complaint below.','Shop báo hàng đã quay về. Nếu không đúng, bạn gửi khiếu nại bên dưới.')];
  }
}
const track=['requested','awaiting_buyer','agreed','shipped','received'] as const;
function progress(order:CodOrder){
  if(lostStages.includes(order.stage))return '';
  const now=track.indexOf(order.stage as typeof track[number]);
  const names=[tr('Requested','Gửi yêu cầu'),tr('Shop confirmed','Shop báo giá'),tr('You agreed','Bạn đồng ý'),tr('Sent','Đã gửi'),tr('Received','Đã nhận')];
  return `<ol class="track">${names.map((name,index)=>`<li${index<=now?' class="done"':''}${index===now?' aria-current="step"':''}>${name}</li>`).join('')}</ol>`;
}
const style=`<style>.track{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;list-style:none;margin:18px 0 22px;padding:0}.track li{border-top:4px solid var(--line);padding-top:6px;font-size:12px;line-height:1.35;color:var(--muted)}.track li.done{border-color:var(--ok);color:var(--ink)}.track li[aria-current]{font-weight:700}
.shop-said{border-left:3px solid var(--blue);padding:2px 0 2px 12px;margin:14px 0;white-space:pre-line}.answers{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;margin:20px 0}.answers form{flex:1 1 12rem}.answers button{width:100%;min-width:0;margin:0}.more{margin:14px 0;border-top:1px solid var(--line);padding-top:14px}.more>summary{cursor:pointer;font-weight:600;color:var(--blue)}.more form{margin-top:12px}.more button{margin-top:12px}.danger{background:var(--tag)}.danger:hover{background:#a10d25}.complaint{border:1px solid var(--line);border-radius:10px;background:var(--surface);padding:12px 14px;margin:10px 0}.complaint p{margin:0;white-space:pre-line;overflow-wrap:anywhere}.complaint .muted{margin-top:6px}</style>`;

// link: the code of the page's own address. Without it (right after the request) the page only shows the order.
export function orderPage(order:CodOrder,policies:Parameters<typeof policySummary>[0],link?:string,changed=false){
  const [title,about]=headline(order),here='/orders/link/'+link;
  const send=(action:string,text:string,look='')=>`<form method="post" action="${here}/${action}"><input type="hidden" name="revision" value="${order.revision}"><button${look?` class="${look}"`:''}>${text}</button></form>`;
  const cancel=(text:string)=>`<details class="more"><summary>${text}</summary><p>${tr('A canceled order cannot be opened again.','Đơn đã hủy thì không mở lại được.')}</p>${send('cancel',tr('Yes, cancel this order','Xác nhận hủy đơn'),'danger')}</details>`;
  const answers=!link?`<p class="card">${tr('The link to follow, cancel and confirm this order is on its way to ','Link để theo dõi, hủy và xác nhận nhận hàng đang được gửi tới ')}<strong>${escape(maskedEmail(order.recipient.email))}</strong>. ${tr('You can close this tab.','Bạn có thể đóng tab này.')}</p>`:
    order.stage==='awaiting_buyer'?`<div class="answers">${send('agree',tr('Agree and order','Đồng ý đặt hàng'))}</div>`+cancel(tr('Cancel instead','Không đồng ý, hủy đơn')):
    order.stage==='requested'||order.stage==='agreed'?cancel(tr('Cancel the order','Hủy đơn')):
    order.stage==='shipped'?`<div class="answers">${send('received',tr('I received it','Đã nhận hàng'))}</div>`:'';
  const complaints=order.complaints.map(entry=>`<div class="complaint"><p>${escape(entry.message)}</p><p class="muted">${entry.reply?`${tr('The shop answered: ','Shop trả lời: ')}${escape(entry.reply)}`:tr('Waiting for the shop’s answer.','Đang chờ shop trả lời.')}</p></div>`).join('');
  const complain=link&&complaintStages.includes(order.stage)&&order.complaints.length<maxComplaints?`<details class="more"><summary>${tr('Something is wrong? Tell the shop','Có vấn đề? Khiếu nại với shop')}</summary><form method="post" action="${here}/complain"><label for="message">${tr('What happened','Vấn đề bạn gặp')}</label><textarea id="message" name="message" required minlength="5" maxlength="1000" rows="4"></textarea><button class="secondary">${tr('Send the complaint','Gửi khiếu nại')}</button></form></details>`:'';
  return page(title,style+(changed?`<p role="alert">${tr('This order changed since you opened it. Check it again below.','Đơn vừa thay đổi. Bạn xem lại bên dưới nhé.')}</p>`:'')+`<p role="status">${about}</p>${progress(order)}`+
    (order.reason?`<p class="shop-said"><strong>${tr('The shop’s reason: ','Lý do của shop: ')}</strong>${escape(order.reason)}</p>`:order.shopMessage?`<p class="shop-said"><strong>${tr('The shop writes: ','Shop nhắn: ')}</strong>${escape(order.shopMessage)}</p>`:'')+
    `${itemsSummary(order.items)}${amounts(order,order.shippingFee,lostStages.includes(order.stage))}${answers}${complaints||complain?`<h2>${tr('Complaints','Khiếu nại')}</h2>${complaints}${complain}`:''}`+
    `<h2>${tr('Delivery','Giao đến')}</h2>${recipientFacts(order.recipient)}<p class="muted">${tr('Order','Mã đơn')} <strong>${escape(order.code)}</strong> · ${vietnamTime(order.createdAt)}</p>${policySummary(policies,order.sellerName)}`,order.sellerName,viaShowMeOut());
}
const askPage=(sent:boolean)=>page(tr('Get a new order link','Nhận lại link đơn hàng'),sent?`<p role="status">${tr('If the order code and email match, a new link is on its way. Older links to that order then stop working.','Nếu mã đơn và email khớp nhau, link mới đang được gửi tới email đó. Các link cũ của đơn sẽ ngừng hoạt động.')}</p>`:
  `<p>${tr('Order links stop working 30 days after the order ended. Type the order code and the email you ordered with.','Link đơn hàng hết hạn sau 30 ngày kể từ khi đơn kết thúc. Nhập mã đơn và email bạn đã dùng để đặt.')}</p><form class="card" method="post" action="/orders/new-link"><div class="form-grid"><div class="field"><label for="code">${tr('Order code','Mã đơn')}</label><input id="code" name="code" required maxlength="20" placeholder="SMXXXXXX" autocomplete="off"></div><div class="field"><label for="email">Email</label><input id="email" name="email" type="email" required maxlength="254" autocomplete="email"></div></div><button>${tr('Send me a new link','Gửi link mới')}</button></form>`,'ShowMeOut',viaShowMeOut());
export const lostOrderPage=(code:string)=>page(tr('This order link does not work','Không mở được đơn hàng'),`<p role="alert">${code==='too_many_complaints'?tr('You already sent the most complaints this order can take.','Bạn đã gửi đủ số khiếu nại cho đơn này.'):code==='shopping_rate_limited'?tr('Too many requests. Try again in a minute.','Bạn thao tác quá nhanh. Thử lại sau một phút.'):tr('The link is wrong, was replaced by a newer one, or has expired.','Link sai, đã được thay bằng link mới hơn, hoặc đã hết hạn.')}</p><a class="back" href="/orders/new-link">${tr('Get a new link by email','Nhận lại link qua email')}</a>`,'ShowMeOut',viaShowMeOut());

export function registerOrderPages(app:FastifyInstance,pool:Pool,orders:CodOrders){
  const html=(reply:FastifyReply,body:string)=>{secure(reply);return reply.type('text/html').send(body)};
  const code=(params:unknown)=>{const parsed=z.object({code:z.string().regex(/^[-\w]{43}$/)}).safeParse(params);if(!parsed.success)throw new AppError('order_link_expired',404);return parsed.data.code};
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
    return html(reply,orderPage(order,(await sellerStorePolicies(pool,order.sellerId)).policies,link,(request.query as {changed?:string}).changed==='1'));
  });
  app.post('/orders/link/:code/:action',{bodyLimit:16384},async(request,reply)=>{
    const link=code(request.params),action=z.enum(['agree','cancel','received','complain']).parse((request.params as {action:string}).action);
    let changed=false;
    try{
      if(action==='complain')await orders.complain(link,z.strictObject({message:z.string().trim().min(5).max(1000)}).parse(request.body).message);
      else await orders.buyerStep(link,action,z.strictObject({revision:z.coerce.number().int().positive()}).parse(request.body).revision);
    }catch(error){if(!(error instanceof AppError&&error.code==='order_changed'))throw error;changed=true}
    void orders.run();secure(reply);
    return reply.code(303).header('location','/orders/link/'+link+(changed?'?changed=1':'')).send();
  });
}
