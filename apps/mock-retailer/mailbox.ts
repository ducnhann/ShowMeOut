import Fastify from 'fastify';
import type {Mail,Mailer} from './mailer.ts';
import {escape} from './page.ts';

export const mailboxPort=3104;
// Stands in for real email while SMTP is not set up: it keeps the newest emails in memory and shows them on this computer only, because
// anyone who reads them can use the codes and order links inside.
export function testMailbox(port=mailboxPort){
  const inbox:(Mail&{id:number;at:Date})[]=[];let last=0;
  const mailer:Mailer=async mail=>{
    inbox.unshift({...mail,id:++last,at:new Date()});inbox.length=Math.min(inbox.length,100);
    console.log(`[mail] ${mail.subject} · http://127.0.0.1:${port}/`);
  };
  const app=Fastify({logger:false,bodyLimit:1024});
  const own=new Set([`127.0.0.1:${port}`,`localhost:${port}`]);
  // Without this check a website could read the emails through a host name that it points at 127.0.0.1.
  app.addHook('onRequest',async(request,reply)=>{if(!own.has(request.headers.host??''))return reply.code(403).send('This mailbox only opens at http://127.0.0.1:'+port)});
  app.get('/',async(request,reply)=>{
    const wanted=Number((request.query as {mail?:string}).mail),open=inbox.find(mail=>mail.id===wanted)??inbox[0];
    const time=(at:Date)=>at.toLocaleTimeString('vi-VN',{hour12:false,timeZone:'Asia/Ho_Chi_Minh'});
    // The email's own HTML runs no script and opens its links in a new tab.
    const body=open?`<section><p class="to">Tới <strong>${escape(open.to)}</strong> · ${time(open.at)}</p><iframe sandbox="allow-popups allow-popups-to-escape-sandbox" title="${escape(open.subject)}" srcdoc="${escape(open.html.replace('<head>','<head><base target="_blank">'))}"></iframe></section>`:
      '<section><p>Chưa có email nào. Email mã xác thực và email đơn hàng sẽ hiện ở đây.</p></section>';
    reply.header('cache-control','no-store').header('referrer-policy','no-referrer').header('content-security-policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    return reply.type('text/html').send(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hộp thư thử ShowMeOut</title><style>*{box-sizing:border-box}body{margin:0;color:#14213d;background:#f6f7f9;font:15px/1.5 'Segoe UI',system-ui,Roboto,sans-serif}header{padding:14px 18px;background:#fff;border-bottom:1px solid #d5dae3}h1{font-size:18px;margin:0}header p{margin:2px 0 0;color:#5b6678;font-size:14px}main{display:grid;grid-template-columns:minmax(16rem,24rem) 1fr;min-height:calc(100vh - 78px)}nav{border-right:1px solid #d5dae3;background:#fff;overflow:auto}nav a{display:block;padding:11px 18px;color:inherit;text-decoration:none;border-bottom:1px solid #e8ebf0;overflow-wrap:anywhere}nav a:hover{background:#f6f7f9}nav a[aria-current]{background:#e9eefb}nav span{display:block;color:#5b6678;font-size:13px}section{display:flex;flex-direction:column;padding:14px 18px}.to{margin:0 0 10px}iframe{flex:1;min-height:32rem;border:1px solid #d5dae3;border-radius:10px;background:#fff}@media(max-width:720px){main{grid-template-columns:1fr}nav{border-right:0;max-height:16rem}}</style></head><body><header><h1>Hộp thư thử</h1><p>Chưa cài SMTP nên email không gửi đi thật. Chỉ mở được trên máy này, tắt server là mất. <a href="/">Tải email mới</a></p></header><main><nav>${inbox.map(mail=>`<a href="/?mail=${mail.id}"${mail===open?' aria-current="true"':''}>${escape(mail.subject)}<span>${escape(mail.to)} · ${time(mail.at)}</span></a>`).join('')}</nav>${body}</main></body></html>`);
  });
  return {mailer,inbox,app,listen:()=>app.listen({host:'127.0.0.1',port}),close:()=>app.close()};
}
