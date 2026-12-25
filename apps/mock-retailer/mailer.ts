import {createTransport} from 'nodemailer';

export type Mail={to:string;subject:string;text:string;html:string};
export type Mailer=(mail:Mail)=>Promise<void>;
// Addresses that can never receive mail (RFC 2606), such as those of the sample shops. A bounce for each would hurt the sender.
const reserved=/(@|\.)(example|invalid|test|localhost)$|@example\.(com|net|org)$/i;
// Every mail provider speaks SMTP, so the deployment picks one in its own settings. Without SMTP_HOST there is no mailer.
export function smtpMailer(env:NodeJS.ProcessEnv):Mailer|undefined{
  const read=(key:string)=>env[key]?.trim()||undefined;
  const host=read('SMTP_HOST'),user=read('SMTP_USER'),password=read('SMTP_PASSWORD'),port=Number(read('SMTP_PORT')??465),from=read('MAIL_FROM')??user;
  if(!host)return undefined;
  if(!user||!password||!from?.includes('@')||!Number.isInteger(port)||port<1||port>65535)throw new Error('SMTP_HOST also needs SMTP_USER, SMTP_PASSWORD, a valid SMTP_PORT and, unless the user name is an address, MAIL_FROM');
  // Google shows an app password in groups of four.
  const pass=host==='smtp.gmail.com'?password.replaceAll(' ',''):password;
  const transport=createTransport({host,port,secure:port===465,requireTLS:port!==465,auth:{user,pass},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:15000,
    disableFileAccess:true,disableUrlAccess:true});
  return async mail=>{
    if(!reserved.test(mail.to))await transport.sendMail({from,to:mail.to,subject:mail.subject,text:mail.text,html:mail.html});
  };
}
