import {buyerLanguage,formatMoney,inLanguage,tr,vietnamTime} from '../../packages/contracts/buyer-locale.ts';
import {saidReason,caseReasonText,caseWishText,type Case,type CodOrder,type CodStage} from '../../packages/contracts/cod-orders.ts';
import type {Mail} from './mailer.ts';
import {escape} from './page.ts';

export const mailKinds=['placed','confirmed','rejected','price_lowered','proposal','withdrawn','canceled','shipped','delivered','failed','reminder','link','case_received','case_reply','case_taken','case_asked','case_decided','case_closed',
  'shop_new','shop_due_soon','shop_agreed','shop_canceled','shop_case','shop_case_message','shop_case_agreed','shop_case_asked','shop_case_decided','shop_case_overdue','admin_case','admin_case_escalated','admin_case_overdue','admin_case_remedied'] as const;
export type MailKind=typeof mailKinds[number];
export const audienceOf=(kind:MailKind)=>kind.startsWith('shop_')?'shop' as const:kind.startsWith('admin_')?'admin' as const:'buyer' as const;
// An email that waited in the queue is dropped when the order has moved on: a change to agree to that was taken back, for example.
export const mailStages:Partial<Record<MailKind,CodStage>>={proposal:'awaiting_buyer',shipped:'shipped',delivered:'delivered',failed:'delivery_failed',reminder:'delivered',shop_new:'requested',shop_due_soon:'requested'};

const money=(amount:number)=>formatMoney(amount,'VND',buyerLanguage());
// html: how a part looks when plain lines are not enough. The text version of the email always says the same.
type Shown={text:string;html:string};
type Part=string|{note:string}|Shown;
const ink='#0f3431',muted='#4a6762',line='#d5e8de',pine='#0a4a44',mango='#ffbe3d',coral='#f4623f',cta='#cf3a1a',paper='#e6f5ed';
const lined=(value:string)=>escape(value).replaceAll('\n','<br>');
const table=(rows:string,style='')=>`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;${style}">${rows}</table>`;
const paragraph=(value:string,style='')=>`<p style="margin:0 0 14px;${style}">${lined(value)}</p>`;
// Mail programs know tables and inline styles, and little else.
function compose(to:string,subject:string,parts:Part[],button?:{text:string;url:string},big?:string):Mail{
  const lines=parts.filter(part=>typeof part!=='string'||part),textOf=(part:Part)=>typeof part==='string'?part:'note' in part?part.note:part.text;
  const text=[...lines.map(textOf),...(big?[big]:[]),...(button?[button.text+': '+button.url]:[]),'ShowMeOut'].join('\n\n');
  const main=lines.map(part=>typeof part==='string'?paragraph(part):'html' in part?part.html:'').join(''),notes=lines.map(part=>typeof part!=='string'&&'note' in part?paragraph(part.note,`color:${muted};font-size:14px;line-height:1.5`):'').join('');
  // What an inbox shows next to the subject. The filler keeps the rest out of it, above all a code, which would then be on a locked screen.
  const preview=`<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${paper}">${escape(lines.length?textOf(lines[0]!).replaceAll('\n',', '):subject)}${'&#847;&zwnj;&nbsp;'.repeat(120)}</div>`;
  const html=`<!doctype html><html lang="${buyerLanguage()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="format-detection" content="telephone=no,date=no,address=no"><title>${escape(subject)}</title></head><body style="margin:0;padding:0;background:${paper};color:${ink}">${preview}`+
    table(`<tr><td align="center" style="padding:28px 12px 36px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:${ink}"><!--[if mso]><table role="presentation" width="560" align="center"><tr><td><![endif]--><div style="max-width:560px;margin:0 auto;text-align:left">`+
      // The awning of the order page, in plain table cells.
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;table-layout:fixed"><tr>${Array.from({length:14},(_,index)=>`<td height="14" bgcolor="${index%2?'#fff3dc':coral}" style="height:14px;font-size:0;line-height:0;background:${index%2?'#fff3dc':coral};border-radius:0 0 9px 9px">&nbsp;</td>`).join('')}</tr></table>`+
      table(`<tr><td bgcolor="${pine}" style="padding:20px 24px;background:${pine};border-radius:20px 20px 0 0;color:#ffffff;font-size:19px;line-height:1.2;font-weight:800;letter-spacing:-.3px"><span style="display:inline-block;width:12px;height:12px;margin-right:10px;border-radius:4px;background:${mango}"></span>ShowMeOut</td></tr><tr><td bgcolor="#ffffff" style="padding:28px 24px 16px;background:#ffffff;border-radius:0 0 20px 20px"><h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;font-weight:700;letter-spacing:-.3px;color:${ink}">${escape(subject)}</h1>${main}`+
        (big?table(`<tr><td align="center" bgcolor="${mango}" style="padding:24px 8px;background:${mango};border-radius:18px"><span style="font-family:Consolas,Menlo,'Courier New',monospace;font-size:38px;line-height:1.2;font-weight:700;letter-spacing:9px;padding-left:9px;white-space:nowrap;color:${ink}">${escape(big)}</span></td></tr>`,'margin:20px 0'):'')+
        (button?`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 20px"><tr><td bgcolor="${cta}" style="background:${cta};border-radius:99px"><a href="${escape(button.url)}" style="display:inline-block;padding:15px 30px;color:#ffffff;font-size:16px;line-height:1.4;font-weight:700;text-decoration:none">${escape(button.text)}</a></td></tr></table>`:'')+notes+'</td></tr>')+
      `</div><!--[if mso]></td></tr></table><![endif]--></td></tr>`)+'</body></html>';
  return {to,subject,text,html};
}
// The code stays out of the subject: phones show subjects on a locked screen, and programs write them to logs.
const codeText=(to:string,code:string,line:string)=>compose(to,tr('Your ShowMeOut code','Mã xác thực ShowMeOut của bạn'),
  [line,{note:tr('The code works for 5 minutes. If you did not ask for it, ignore this email and give the code to nobody.','Mã có hiệu lực trong 5 phút. Nếu bạn không yêu cầu mã, hãy bỏ qua email này và đừng đưa mã cho ai.')}],undefined,code);
export const codeMail=(to:string,code:string)=>codeText(to,code,tr('Type this code on the order page to confirm that this email is yours.','Nhập mã này trên trang đặt hàng để xác nhận email này là của bạn.'));
export const shopCodeMail=(to:string,code:string,shop:string)=>codeText(to,code,`Nhập mã này trong Portal để ${shop} nhận đơn hàng qua email này.`);

type Line=[label:string,value:string];
const listed=(rows:Line[],text:string,last=false):Shown=>({text,html:table(rows.map(([label,value],index)=>{
  const sum=last&&index===rows.length-1,look=sum?`padding:12px 0 0;border-top:2px solid ${ink};font-weight:700;`:last?`padding:4px 0 ${index===rows.length-2?12:4}px;`:`padding:10px 0;border-bottom:1px solid ${line};`;
  return `<tr><td valign="${sum?'middle':'top'}" style="${look}${last&&!sum?`color:${muted};`:''}">${escape(label)}</td><td align="right" valign="${sum?'middle':'top'}" style="${look}padding-left:16px;white-space:nowrap;${sum?'font-size:23px;letter-spacing:-.3px;color:${cta};':''}">${escape(value)}</td></tr>`;
}).join(''),'margin:0 0 18px')});
const itemList=(items:CodOrder['items']):Shown=>{const rows=items.map((line):Line=>[`${line.quantity} × ${line.title}`,money(line.quantity*line.unitPrice)]);return listed(rows,rows.map(row=>row.join(': ')).join('\n'))};
const priceList=(order:{subtotal:number;discount:number;cod:number},fee:number):Shown=>{
  const rows:Line[]=[[tr('Goods','Tiền hàng'),money(order.subtotal)],...(order.discount?[[tr('Discount','Giảm giá'),'−'+money(order.discount)] as Line]:[]),
    [tr('Delivery','Phí giao'),fee?money(fee):tr('free','miễn phí')],[tr('Pay on delivery','Trả khi nhận hàng'),money(order.cod)]];
  return listed(rows,rows.map(row=>row.join(': ')).join('\n'),true);
};
const label=(text:string):Shown=>({text,html:table(`<tr><td style="padding:14px 16px;background:#fff3cf;border-radius:16px;border-left:6px solid ${mango}">${lined(text)}</td></tr>`,'margin:0 0 18px')});
// link: the buyer's private page, or the place in the Portal.
export function orderMail(kind:MailKind,to:string,order:CodOrder,language:'vi'|'en',link?:string,entry?:Case):Mail{
  return inLanguage(audienceOf(kind)==='buyer'?language:'vi',()=>{
    const {code,sellerName:shop}=order,items=itemList(order.items),price=priceList(order,order.shippingFee);
    const by=order.dueAt?vietnamTime(order.dueAt):'',said=order.shopMessage?tr(`The shop writes: ${order.shopMessage}`,`Shop nhắn: ${order.shopMessage}`):'';
    const reasoned=(reason:CodOrder['reason'])=>{const said=saidReason(reason,buyerLanguage()==='vi');return said?tr(`Reason: ${said}`,`Lý do: ${said}`):''},why=reasoned(order.reason);
    const keep={note:tr('This link opens your order without signing in. Do not share it.','Link này mở đơn của bạn mà không cần đăng nhập. Đừng chia sẻ cho người khác.')};
    const open=(text:string)=>link?{text,url:link}:undefined,view=open(tr('View the order','Xem đơn hàng')),portal=open('Mở trong Portal');
    const nothing=tr('You pay nothing.','Bạn không phải trả tiền.'),{proposal}=order;
    const last=entry?.messages.filter(message=>message.text&&message.by!==(audienceOf(kind)==='buyer'?'buyer':'shop')).at(-1),about=entry?`${entry.code}: ${tr(...caseReasonText[entry.reason])}`:'';
    const quoted=last?(last.offer?tr(...caseWishText[last.offer])+'. ':'')+last.text:'';
    const decision=entry?.decision?[entry.decision.reason,entry.decision.remedy?tr(`The shop has to: ${entry.decision.remedy}`,`Shop phải: ${entry.decision.remedy}`):'']:[];
    const receiver=label(`Người nhận: ${order.recipient.name}, ${order.recipient.phone}\n${order.recipient.address}`);
    switch(kind){
      case 'placed':return compose(to,tr(`Order ${code} sent to ${shop}`,`Đã đặt đơn ${code} tại ${shop}`),[items,price,tr('The shop now checks its stock. You can cancel until the parcel is sent.','Shop đang kiểm tra hàng. Bạn hủy được đến khi shop gửi hàng.'),keep],view);
      case 'confirmed':return compose(to,tr(`${shop} confirmed order ${code}`,`${shop} đã xác nhận đơn ${code}`),[tr('The shop is preparing your order.','Shop đang chuẩn bị hàng.'),said,price,keep],view);
      case 'rejected':return compose(to,tr(`${shop} cannot take order ${code}`,`${shop} không nhận đơn ${code}`),[why,nothing],view);
      case 'price_lowered':return compose(to,tr(`Order ${code} got cheaper`,`Đơn ${code} được giảm giá`),[tr(`${shop} lowered the price and is preparing your order.`,`${shop} đã giảm giá và đang chuẩn bị hàng.`),items,price,keep],view);
      case 'proposal':return compose(to,tr(`${shop} asks to change order ${code}`,`${shop} xin điều chỉnh đơn ${code}`),
        [reasoned(proposal?.reason??null),proposal?itemList(proposal.items):'',proposal?priceList(proposal,order.shippingFee):'',tr(`Before the change you would have paid ${money(order.cod)}. Agree or cancel before ${by}, or the order is canceled.`,`Trước khi đổi, tổng tiền là ${money(order.cod)}. Đồng ý hoặc hủy trước ${by}, quá hạn đơn sẽ hủy.`),keep],open(tr('Compare and answer','Xem thay đổi và trả lời')));
      case 'withdrawn':return compose(to,tr(`Order ${code}: the change was taken back`,`Đơn ${code}: shop đã thu hồi thay đổi`),[tr('Your order stands as you placed it, and the shop checks it again.','Đơn trở lại như lúc bạn đặt, shop sẽ kiểm tra lại.'),price],view);
      case 'canceled':return compose(to,tr(`Order ${code} was canceled`,`Đơn ${code} đã hủy`),[why,nothing,tr('If you think this is not right, you can send a complaint from the order page.','Nếu thấy chưa đúng, bạn gửi khiếu nại trong trang đơn hàng.')],view);
      case 'shipped':return compose(to,tr(`${shop} sent order ${code}`,`${shop} đã gửi đơn ${code}`),[price,said,tr('Pay when the parcel arrives. Then open the order and press “I received it”.','Trả tiền khi nhận hàng. Sau đó mở đơn và bấm “Đã nhận hàng”.'),keep],view);
      case 'delivered':return compose(to,tr(`Did you get order ${code}?`,`Bạn đã nhận đơn ${code} chưa?`),[tr(`${shop} says it was delivered. Open the order to confirm, or to report a problem.`,`${shop} báo đã giao. Mở đơn để xác nhận, hoặc báo vấn đề nếu có.`),price,keep],view);
      case 'failed':return compose(to,tr(`Order ${code} could not be delivered`,`Đơn ${code} giao chưa thành công`),[why,tr('The shop will try again or cancel the order.','Shop sẽ giao lại hoặc hủy đơn.')],view);
      case 'reminder':return compose(to,tr(`Please confirm order ${code}`,`Nhắc bạn xác nhận đơn ${code}`),[tr(`If it arrived, press “I received it”. If something is wrong, send a complaint there. Otherwise the order completes by itself at ${by}.`,`Nếu đã nhận, bấm “Đã nhận hàng”. Nếu có vấn đề, gửi khiếu nại trong đơn. Nếu không, đơn tự hoàn tất lúc ${by}.`),keep],view);
      case 'link':return compose(to,tr(`New link to order ${code}`,`Link mới của đơn ${code}`),[tr('Links from earlier emails about this order no longer work.','Các link trong những email trước của đơn này không còn dùng được.'),keep],view);
      case 'case_received':return compose(to,tr(`Complaint ${entry?.code} was received`,`Đã nhận khiếu nại ${entry?.code}`),[about,tr('The shop and ShowMeOut both have it. The shop has 48 hours to answer, then ShowMeOut steps in.','Shop và ShowMeOut đều đã nhận. Shop có 48 giờ để trả lời, quá hạn ShowMeOut sẽ xử lý.')],view);
      case 'case_reply':return compose(to,tr(`New answer to complaint ${entry?.code}`,`Khiếu nại ${entry?.code} có phản hồi mới`),[quoted,tr('Open the order to answer or agree.','Mở đơn để trả lời hoặc đồng ý.')],view);
      case 'case_taken':return compose(to,tr(`ShowMeOut is looking into complaint ${entry?.code}`,`ShowMeOut đang xem xét khiếu nại ${entry?.code}`),[about],view);
      case 'case_asked':return compose(to,tr(`ShowMeOut has a question about complaint ${entry?.code}`,`ShowMeOut cần thêm thông tin về khiếu nại ${entry?.code}`),[quoted],view);
      case 'case_decided':return compose(to,tr(`Decision on complaint ${entry?.code}`,`Kết luận khiếu nại ${entry?.code}`),decision,view);
      case 'case_closed':return compose(to,tr(`Complaint ${entry?.code} was closed`,`Khiếu nại ${entry?.code} đã đóng`),[quoted],view);
      case 'shop_new':return compose(to,`Đơn mới ${code} đang chờ shop xác nhận`,[items,price,receiver,`Xác nhận, điều chỉnh hoặc từ chối trước ${by}. Quá hạn, đơn sẽ tự hủy.`],portal);
      case 'shop_due_soon':return compose(to,`Đơn ${code} sắp quá hạn`,[`Trả lời trước ${by}, nếu không đơn sẽ tự hủy.`,items],portal);
      case 'shop_agreed':return compose(to,`Khách đã đồng ý thay đổi đơn ${code}`,[items,price,receiver,order.recipient.deliveryNote?`Khách ghi chú: ${order.recipient.deliveryNote}`:'','Chuẩn bị hàng, gửi xong thì bấm “Đã gửi hàng” trong Portal.'],portal);
      case 'shop_canceled':return compose(to,`Đơn ${code} đã hủy`,[why,'Shop không cần gửi hàng.'],portal);
      case 'shop_case':return compose(to,`Khiếu nại mới ${entry?.code} về đơn ${code}`,[about,entry?.messages[0]?.text??'','Trả lời khách trong 48 giờ. Quá hạn, ShowMeOut sẽ xử lý.'],portal);
      case 'shop_case_message':return compose(to,`Khiếu nại ${entry?.code} có tin mới`,[quoted],portal);
      case 'shop_case_agreed':return compose(to,`Khách đã đồng ý, khiếu nại ${entry?.code} được giải quyết`,[about],portal);
      case 'shop_case_asked':return compose(to,`ShowMeOut yêu cầu shop giải trình khiếu nại ${entry?.code}`,[quoted,'Trả lời trong 48 giờ.'],portal);
      case 'shop_case_decided':return compose(to,`Kết luận khiếu nại ${entry?.code}`,decision,portal);
      case 'shop_case_overdue':return compose(to,`Khiếu nại ${entry?.code} đã quá hạn trả lời`,['ShowMeOut sẽ can thiệp. Shop vẫn trả lời được trong Portal.'],portal);
      case 'admin_case':return compose(to,`Khiếu nại mới ${entry?.code} tại ${shop}`,[about,`Đơn ${code}`],portal);
      case 'admin_case_escalated':return compose(to,`Khách yêu cầu can thiệp khiếu nại ${entry?.code}`,[about,`Shop ${shop}, đơn ${code}`],portal);
      case 'admin_case_overdue':return compose(to,`Shop ${shop} quá hạn ở khiếu nại ${entry?.code}`,[about,`Đơn ${code}`],portal);
      case 'admin_case_remedied':return compose(to,`Shop ${shop} báo đã khắc phục khiếu nại ${entry?.code}`,[quoted,'Kiểm tra rồi xác nhận trong Portal.'],portal);
    }
  });
}
