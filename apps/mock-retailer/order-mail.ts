import {buyerLanguage,formatMoney,inLanguage,tr,vietnamTime} from '../../packages/contracts/buyer-locale.ts';
import type {CodStage} from '../../packages/contracts/cod-orders.ts';
import type {Mail} from './mailer.ts';
import {escape} from './page.ts';

export type MailKind='requested'|'accepted'|'rejected'|'shipped'|'reminder'|'expired'|'undelivered'|'reply'|'link'|'shop_new'|'shop_agreed'|'shop_canceled'|'shop_complaint';
export const forShop=(kind:MailKind)=>kind.startsWith('shop_');
// An email that waited in the queue is dropped when the order has moved on: a price to agree to that was already refused, for example.
export const mailStages:Partial<Record<MailKind,CodStage>>={accepted:'awaiting_buyer',shipped:'shipped',reminder:'shipped',shop_new:'requested',shop_agreed:'agreed'};
export type MailOrder={code:string;sellerName:string;language:'vi'|'en';items:{title:string;quantity:number;unitPrice:number}[];goods:number;shippingFee:number|null;
  reason:string|null;endedBy:'buyer'|'shop'|'system'|null;shopMessage:string|null;dueAt:Date|null;recipient:{name:string;phone:string;address:string;deliveryNote?:string};reply?:string;complaint?:string};

const money=(amount:number)=>formatMoney(amount,'VND',buyerLanguage());
type Part=string|{note:string};
function compose(to:string,subject:string,parts:Part[],button?:{text:string;url:string},big?:string):Mail{
  const lines=parts.filter(part=>typeof part!=='string'||part);
  const text=[...lines.map(part=>typeof part==='string'?part:part.note),...(big?[big]:[]),...(button?[button.text+': '+button.url]:[]),'ShowMeOut'].join('\n\n');
  const html=`<!doctype html><html lang="${buyerLanguage()}"><head><meta charset="utf-8"><title>${escape(subject)}</title></head><body style="margin:0;background:#f6f7f9;color:#14213d;font:16px/1.55 'Segoe UI',Roboto,Arial,sans-serif"><div style="max-width:34rem;margin:0 auto;padding:24px 16px"><div style="background:#fff;border:1px solid #d5dae3;border-radius:12px;padding:24px"><h1 style="margin:0 0 14px;font-size:22px;line-height:1.3">${escape(subject)}</h1>`+
    lines.map(part=>typeof part==='string'?`<p style="margin:0 0 12px;white-space:pre-line">${escape(part)}</p>`:`<p style="margin:0 0 12px;color:#5b6678;font-size:14px;white-space:pre-line">${escape(part.note)}</p>`).join('')+
    (big?`<p style="margin:18px 0;font-size:34px;font-weight:700;letter-spacing:8px">${escape(big)}</p>`:'')+
    (button?`<p style="margin:20px 0 6px"><a href="${escape(button.url)}" style="display:inline-block;background:#1d3fa8;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">${escape(button.text)}</a></p>`:'')+
    `</div><p style="margin:14px 4px 0;color:#5b6678;font-size:13px">ShowMeOut</p></div></body></html>`;
  return {to,subject,text,html};
}
export const codeMail=(to:string,code:string,shop:string)=>compose(to,tr(`${code} is your ShowMeOut code`,`${code} là mã đặt hàng của bạn`),
  [tr(`Type this code on the order page to send your request to ${shop}.`,`Nhập mã này trên trang đặt hàng để gửi yêu cầu tới ${shop}.`),
    {note:tr('The code works for 10 minutes. If you are not ordering anything, ignore this email and give the code to nobody.','Mã có hiệu lực trong 10 phút. Nếu bạn không đặt hàng, hãy bỏ qua email này và đừng đưa mã cho ai.')}],undefined,code);

// link: the buyer's private page, or the shop's orders in the Portal.
export function orderMail(kind:MailKind,to:string,order:MailOrder,link?:string):Mail{
  return inLanguage(forShop(kind)?'vi':order.language,()=>{
    const {code,sellerName:shop}=order,items=order.items.map(line=>`${line.quantity} × ${line.title}`).join('\n');
    const price=order.shippingFee===null?tr(`Goods: ${money(order.goods)}. The shop adds its delivery fee.`,`Tiền hàng: ${money(order.goods)}. Shop sẽ báo thêm phí giao.`)
      :tr(`Goods: ${money(order.goods)}\nDelivery: ${money(order.shippingFee)}\nPay on delivery: ${money(order.goods+order.shippingFee)}`,`Tiền hàng: ${money(order.goods)}\nPhí giao: ${money(order.shippingFee)}\nTrả khi nhận hàng: ${money(order.goods+order.shippingFee)}`);
    const by=order.dueAt?vietnamTime(order.dueAt):'',said=order.shopMessage?tr(`The shop writes: ${order.shopMessage}`,`Shop nhắn: ${order.shopMessage}`):'';
    const why=order.reason?tr(`Reason: ${order.reason}`,`Lý do: ${order.reason}`):'';
    const keep={note:tr('This link opens your order without signing in. Do not share it.','Link này mở đơn của bạn mà không cần đăng nhập. Đừng chia sẻ cho người khác.')};
    const open=(text:string)=>link?{text,url:link}:undefined,view=open(tr('View the order','Xem đơn hàng')),portal=open('Mở đơn hàng trong Portal');
    switch(kind){
      case 'requested':return compose(to,tr(`Order request ${code} sent to ${shop}`,`Đã gửi yêu cầu đặt hàng ${code} tới ${shop}`),
        [items,price,tr('The shop checks its stock and answers by email with the delivery fee. Nothing is sent before you agree to the final price.','Shop kiểm tra hàng rồi báo phí giao qua email. Bạn đồng ý với giá cuối thì shop mới gửi hàng.'),keep],view);
      case 'accepted':return compose(to,tr(`${shop} confirmed order ${code}: check the final price`,`${shop} đã xác nhận đơn ${code}, mời bạn xem giá cuối`),
        [items,price,said,tr(`Open the order to agree or cancel before ${by}. Without an answer it is canceled by itself.`,`Mở đơn để đồng ý hoặc hủy trước ${by}. Nếu bạn không trả lời, đơn sẽ tự hủy.`),keep],open(tr('View the price and answer','Xem giá và trả lời')));
      case 'rejected':return compose(to,tr(`${shop} cannot take order ${code}`,`${shop} không nhận đơn ${code}`),[why,tr('The order is closed and you pay nothing.','Đơn đã đóng và bạn không phải trả tiền.')],view);
      case 'shipped':return compose(to,tr(`${shop} sent order ${code}`,`${shop} đã gửi đơn ${code}`),
        [price,said,tr('Pay the courier when the parcel arrives. Then open the order and press “I received it”.','Trả tiền cho người giao khi nhận hàng. Sau đó mở đơn và bấm “Đã nhận hàng”.'),keep],view);
      case 'reminder':return compose(to,tr(`Has order ${code} arrived?`,`Bạn đã nhận đơn ${code} chưa?`),
        [tr(`If it has, open the order and press “I received it”. If something is wrong, send the shop a complaint there. Otherwise the order is completed by itself at ${by}.`,`Nếu đã nhận, mở đơn và bấm “Đã nhận hàng”. Nếu có vấn đề, gửi khiếu nại cho shop ngay trong đơn. Nếu không, đơn tự hoàn tất lúc ${by}.`),keep],view);
      case 'expired':return compose(to,tr(`Order ${code} was canceled`,`Đơn ${code} đã tự hủy`),[order.shippingFee===null?tr(`${shop} did not answer in time.`,`${shop} chưa trả lời trong thời hạn.`):tr('The final price was not agreed to in time.','Giá cuối chưa được đồng ý trong thời hạn.'),
        tr('You pay nothing. You can order again in ShowMeOut.','Bạn không phải trả tiền. Bạn có thể đặt lại trên ShowMeOut.')],view);
      case 'undelivered':return compose(to,tr(`Order ${code} was not delivered`,`Đơn ${code} giao không thành công`),[why,tr('If this is wrong, send the shop a complaint from the order page.','Nếu không đúng, bạn có thể gửi khiếu nại cho shop trong trang đơn hàng.')],view);
      case 'reply':return compose(to,tr(`${shop} answered your complaint about order ${code}`,`${shop} trả lời khiếu nại về đơn ${code}`),[order.reply??''],view);
      case 'link':return compose(to,tr(`New link to order ${code}`,`Link mới của đơn ${code}`),[tr('Links from earlier emails about this order no longer work.','Các link trong những email trước của đơn này không còn dùng được.'),keep],view);
      case 'shop_new':return compose(to,`Đơn mới ${code} đang chờ shop xác nhận`,[items,price,`Người nhận: ${order.recipient.name}, ${order.recipient.address}`,`Kiểm tra hàng rồi nhập phí giao trước ${by}. Quá hạn, đơn sẽ tự hủy.`],portal);
      case 'shop_agreed':return compose(to,`Khách đã đồng ý đơn ${code}, shop có thể gửi hàng`,[items,price,`Người nhận: ${order.recipient.name}, ${order.recipient.phone}\n${order.recipient.address}`,order.recipient.deliveryNote?`Khách ghi chú: ${order.recipient.deliveryNote}`:'','Gửi hàng xong, bấm “Đã gửi hàng” trong Portal.'],portal);
      case 'shop_canceled':return compose(to,`Đơn ${code} đã hủy`,[order.endedBy==='buyer'?'Khách đã hủy đơn này. Shop không cần gửi hàng.':order.shippingFee===null?'Đơn tự hủy vì quá hạn mà shop chưa trả lời.':'Đơn tự hủy vì khách không trả lời giá cuối trong thời hạn. Shop không cần gửi hàng.'],portal);
      case 'shop_complaint':return compose(to,`Khách khiếu nại đơn ${code}`,[order.complaint??'','Trả lời khách trong Portal.'],portal);
    }
  });
}
