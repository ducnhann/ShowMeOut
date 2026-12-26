import type {Pool} from 'pg';
import type {Mail,Mailer} from '../mock-retailer/mailer.ts';
import {smtpMailer} from '../mock-retailer/mailer.ts';
import {orderOf,orderToken,siteSecret,type Order,type Status} from './store.ts';
import {esc,money,sizeName} from './view.ts';

// The emails of the shop HeyCupie itself. ShowMeOut has no part in an order placed on this website, so it does not write about one.
// The buyer sees the shop as the sender. The account that sends is the one of the deployment.
export function sender(env:NodeJS.ProcessEnv){
  const read=(key:string)=>env[key]?.trim()||undefined,from=read('MAIL_FROM')??read('SMTP_USER');
  const address=/<([^<>]+)>\s*$/.exec(from??'')?.[1]??from;
  return read('HEYCUPIE_MAIL_FROM')??(address?`HeyCupie <${address}>`:undefined);
}
export const heycupieMailer=(env:NodeJS.ProcessEnv)=>smtpMailer({...env,MAIL_FROM:sender(env)});

const words:Record<Status,[subject:string,text:string]>={
  placed:['HeyCupie đã nhận đơn','Cảm ơn bạn đã đặt hàng. Shop kiểm tra hàng rồi báo bạn qua email này. Bạn hủy được đến khi shop gửi hàng.'],
  accepted:['HeyCupie đang chuẩn bị đơn','Shop đã nhận đơn và đang đóng gói. Bạn sẽ có thư tiếp theo khi hàng được gửi đi.'],
  sent:['Đang giao đơn','Hàng đã rời shop. Bạn trả tiền khi nhận hàng, rồi mở đơn và bấm “Tôi đã nhận hàng”.'],
  done:['Đã giao xong đơn','Cảm ơn bạn đã mua ở HeyCupie. Nếu cần đổi trả, bạn có 7 ngày khi sản phẩm còn nguyên tem.'],
  rejected:['HeyCupie không nhận được đơn','Rất tiếc, shop không giao được đơn này. Bạn không phải trả tiền.'],
  canceled:['Đã hủy đơn','Đơn đã hủy theo yêu cầu của bạn. Bạn không phải trả tiền.'],
};
const table=(rows:string,style='')=>`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;${style}">${rows}</table>`;
export function orderMail(order:Order,to:string,origin:string,link:string):Mail{
  const [start,about]=words[order.status],subject=`${start} ${order.code}`,lost=order.status==='rejected'||order.status==='canceled';
  const demo='HeyCupie là cửa hàng trình diễn của một đồ án đại học: đơn không được giao thật và không thu tiền.',keep='Liên kết trong thư mở đơn mà không cần đăng nhập, nên bạn đừng chia sẻ cho người khác.';
  const what=order.lines.map(line=>({photo:line.photo,name:line.name,more:[line.colour,sizeName(line.size)].filter(Boolean).join(', ')+' × '+line.quantity,price:money(line.price*line.quantity)}));
  const sums=[['Tạm tính',money(order.subtotal)],['Phí giao hàng',order.shipping?money(order.shipping):'Miễn phí']] as const,total=[lost?'Tổng đơn':'Trả khi nhận hàng',money(order.total)] as const;
  const {name,phone,address,note}=order.recipient;
  const text=[subject,about,what.map(line=>`${line.name} (${line.more}): ${line.price}`).join('\n'),[...sums,total].map(row=>row.join(': ')).join('\n'),
    `Giao tới: ${name}, ${phone}\n${address}${note?'\nGhi chú: '+note:''}`,`Xem đơn hàng: ${link}`,keep,demo,'HeyCupie'].join('\n\n');
  const html=`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="format-detection" content="telephone=no,date=no,address=no"><title>${esc(subject)}</title></head><body style="margin:0;padding:0;background:#ffeedd"><div style="display:none;max-height:0;overflow:hidden;font-size:1px;color:#ffeedd">${esc(about)}</div>`+
    table(`<tr><td align="center" style="padding:28px 12px 36px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:#251c3a"><!--[if mso]><table role="presentation" width="560" align="center"><tr><td><![endif]--><div style="max-width:560px;margin:0 auto;text-align:left">`+
      table(`<tr><td bgcolor="#251c3a" style="padding:26px 26px 28px;background:#251c3a;background-image:linear-gradient(120deg,#120f1f 30%,#5a2f52 75%,#e8743b);border-radius:22px 22px 0 0;color:#fff3e6"><p style="margin:0 0 20px;font-size:18px;line-height:1;letter-spacing:.8px;font-weight:600">HEY<b style="color:#ffb36b">CUPIE</b></p><h1 style="margin:0;font-size:25px;line-height:1.3;font-weight:800;color:#fff3e6">${esc(subject)}</h1></td></tr>`+
        `<tr><td bgcolor="#ffffff" style="padding:24px 26px 20px;background:#ffffff;border-radius:0 0 22px 22px"><p style="margin:0 0 18px">${esc(about)}</p>`+
        table(what.map(line=>`<tr><td width="60" style="padding:0 14px 12px 0"><img src="${esc(origin)}/images/${esc(line.photo)}.jpg" width="60" height="60" alt="" style="display:block;width:60px;height:60px;border-radius:14px;background:#ffd7a8;object-fit:cover"></td><td style="padding:0 0 12px"><b>${esc(line.name)}</b><br><span style="font-size:14px;color:#6d5a68">${esc(line.more)}</span></td><td align="right" style="padding:0 0 12px 12px;white-space:nowrap;font-weight:700">${line.price}</td></tr>`).join(''))+
        table(`${sums.map(([label,value])=>`<tr><td style="padding:3px 18px;color:#6d5a68">${label}</td><td align="right" style="padding:3px 18px">${value}</td></tr>`).join('')}<tr><td style="padding:8px 18px 0;font-weight:700">${total[0]}</td><td align="right" style="padding:8px 18px 0;font-size:23px;line-height:1.2;font-weight:800;color:#b5460f;white-space:nowrap">${total[1]}</td></tr>`,'margin:4px 0 18px;padding:14px 0;background:#fff3e6;border-radius:16px')+
        `<p style="margin:0 0 20px"><b>Giao tới</b><br>${esc(name)}, ${esc(phone)}<br>${esc(address)}${note?`<br><span style="color:#6d5a68">Ghi chú: ${esc(note)}</span>`:''}</p>`+
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px"><tr><td bgcolor="#ff9d57" style="background:#ff9d57;border-radius:99px"><a href="${esc(link)}" style="display:inline-block;padding:15px 30px;color:#22132b;font-size:16px;line-height:1.4;font-weight:800;text-decoration:none">Xem đơn hàng</a></td></tr></table>`+
        `<p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#6d5a68">${keep}</p><p style="margin:0;font-size:14px;line-height:1.5;color:#6d5a68">${demo}</p></td></tr>`)+
    `</div><!--[if mso]></td></tr></table><![endif]--></td></tr>`)+'</body></html>';
  return {to,subject,text,html};
}

// Sends what waits in site_mails. An email is written down together with the change it tells of, so a restart or a mail server that is
// down only delays it: up to 6 tries within a day. run() never throws and never runs twice at the same time.
export function siteMails(pool:Pool,origin:string,mailer:Mailer){
  let running:Promise<void>|undefined,again=false;
  async function next(){
    const row=(await pool.query(`UPDATE site_mails m SET tries=tries+1,next_at=now()+interval '1 minute'*power(3,tries) FROM site_orders o WHERE o.id=m.order_id AND m.id=(
        SELECT id FROM site_mails WHERE done_at IS NULL AND tries<6 AND next_at<=now() AND created_at>now()-interval '1 day' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING m.id AS mail_id,m.status AS mail_status,m.tries,o.*`)).rows[0];
    if(!row)return false;
    // A late email about a step the order has already left would only confuse. The later step has its own.
    if(row.tries===1||row.status===row.mail_status)try{
      const order={...orderOf(row),status:row.mail_status as Status};
      await mailer(orderMail(order,row.recipient.email,origin,`${origin}/orders/${orderToken(await siteSecret(pool),row.request_key)}`));
    }catch(error){console.error('[heycupie] email not sent:',(error as {code?:string}).code??'mail_error');return true}
    await pool.query('UPDATE site_mails SET done_at=now() WHERE id=$1',[row.mail_id]);
    return true;
  }
  const run=():Promise<void>=>{
    if(running){again=true;return running}
    running=(async()=>{do{again=false;while(await next());}while(again)})().catch(()=>console.error('[heycupie] email queue unavailable')).finally(()=>{running=undefined});
    return running;
  };
  return {run};
}
