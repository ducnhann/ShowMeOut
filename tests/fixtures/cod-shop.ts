import type {TestContext} from 'node:test';
import {randomUUID} from 'node:crypto';
import type {Mail} from '../../apps/mock-retailer/mailer.ts';
import {retailerServer,seedRetailer} from '../../apps/mock-retailer/server.ts';
import type {ImportedShops} from '../../apps/mock-retailer/commerce.ts';
import {database} from '../../apps/api/db.ts';
import type {CodOrder} from '../../packages/contracts/cod-orders.ts';
import {marketplaceRetailerItems} from '../../packages/contracts/retailer-fixture.ts';
import {localPostgres} from '../../scripts/local-postgres.ts';

const hostedOrigin='https://retailer.example';
export const codBuyer={name:'Nguyễn Văn A',phone:'0901234567',address:'12 Lê Lợi, Quận 1, TP HCM',email:'buyer@mail.example',deliveryNote:'gọi trước khi giao'};
const only=(text:string,pattern:RegExp,what:string)=>{const found=text.match(pattern);if(!found)throw new Error(`No ${what} in: ${text.slice(-1500)}`);return found[1]??found[0]};
export const codeIn=(mail:Mail)=>only(mail.text,/(?<!\d)\d{6}(?!\d)/,'code');
export const linkIn=(mail:Mail)=>new URL(only(mail.text,/https:\/\/retailer\.example\/orders\/link\/[-\w]{43}/,'order link')).pathname;
export const field=(html:string,name:string)=>only(html,new RegExp(`name="${name}" value="([^"]+)"`),name);

// A retailer that takes orders paid on delivery, an inbox in place of real email, and a buyer who can walk through its pages.
export async function codShop(t:TestContext,options:{token?:string;port?:number;importedShops?:ImportedShops;shopEmail?:(seller:string)=>Promise<string|undefined>}={}){
  const pg=await localPostgres(),pool=database(pg.retailerUrl),token=options.token??randomUUID()+randomUUID(),mails:Mail[]=[],mail={down:false};
  await seedRetailer(pool,marketplaceRetailerItems(hostedOrigin),3);
  const app=retailerServer(pool,token,{hostedOrigin,payOnDelivery:{mailer:async message=>{if(mail.down)throw new Error('mail server is down');mails.push(message)},
    portalOrigin:'https://portal.example',shopEmail:options.shopEmail??(async seller=>seller+'@shops.example')},importedShops:options.importedShops});
  if(options.port)await app.listen({host:'127.0.0.1',port:options.port});
  t.after(async()=>{await app.close();await pool.end();await pg.postgres.stop()});
  const api=async(url:string,payload:object)=>{const res=await app.inject({method:'POST',url,headers:{authorization:'Bearer '+token},payload});return {status:res.statusCode,body:res.json()}};
  const get=(url:string,cookie='',language='vi')=>app.inject({url,headers:{accept:'text/html','accept-language':language,cookie}});
  const post=(url:string,form:Record<string,string>,cookie='',origin=hostedOrigin)=>app.inject({method:'POST',url,headers:{accept:'text/html','accept-language':'vi',cookie,origin,'content-type':'application/x-www-form-urlencoded'},payload:new URLSearchParams(form).toString()});
  // Emails leave on their own, right after the change they are about.
  const settled=async()=>{for(let i=0;i<200&&(await pool.query('SELECT 1 FROM cod_mail WHERE sent_at IS NULL AND next_at<=now()')).rowCount;i++)await new Promise(done=>setTimeout(done,10))};
  const inbox=(to:string)=>mails.filter(message=>message.to===to);
  const newest=async(to:string)=>{await settled();return inbox(to).at(-1)!};
  async function checkout(variantId='shirt-01-M'){
    const ownerKey=randomUUID(),run=async(type:string,more:object)=>(await api('/commerce/operations',{operationId:randomUUID(),ownerKey,type,...more})).body;
    const {cart}=await run('create_cart',{items:[{variantId,quantity:2}]});
    const {checkout:made}=await run('create_checkout',{cartId:cart.id,expectedRevision:cart.revision});
    return {ownerKey,cart,checkout:made,start:made.continueUrl.slice(hostedOrigin.length) as string};
  }
  const cookies=(header:string|string[]|number|undefined)=>[header].flat().map(value=>String(value).split(';')[0]).join('; ');
  // Fills in the form. The buyer is then on the page that asks for the code.
  // from: a checkout that ShowMeOut made, instead of one made here.
  async function details(more:Partial<typeof codBuyer>={},variantId?:string,from?:{id:string;start:string}){
    const made=from?{checkout:{id:from.id},start:from.start}:await checkout(variantId),form=await get(made.start);
    const sent=await post('/checkout/guest',{token:new URLSearchParams(made.start.split('?')[1]).get('token')!,csrf:field(form.body,'csrf'),...codBuyer,...more},cookies(form.headers['set-cookie']));
    const cookie=cookies(sent.headers['set-cookie']),path='/checkout/'+made.checkout.id;
    const confirm=async(code:string)=>post(path+'/confirm',{csrf:field((await get(path,cookie)).body,'csrf'),code},cookie);
    return {...made,form:form.body,sent,cookie,path,confirm};
  }
  // A request that waits for the shop, with the buyer's own link to it.
  async function request(more:Partial<typeof codBuyer>={},variantId?:string,from?:{id:string;start:string}){
    const made=await details(more,variantId,from),to=more.email??codBuyer.email,placed=await made.confirm(codeIn(inbox(to).at(-1)!));
    const location=String(placed.headers.location);
    if(!location.startsWith('/orders/'))throw new Error('Not placed: '+placed.statusCode+' '+location+placed.body.slice(-800));
    return {...made,orderId:location.slice('/orders/'.length),link:linkIn(await newest(to))};
  }
  const read=async(orderId:string):Promise<CodOrder>=>{const {orders}=(await api('/commerce/cod-orders/list',{which:'open',scope:{}})).body,ended=(await api('/commerce/cod-orders/list',{which:'ended',scope:{}})).body.orders;return [...orders,...ended].find(order=>order.id===orderId)};
  const shop=async(orderId:string,action:object,scope:object={})=>api('/commerce/cod-orders/'+orderId,{scope,action:{revision:(await read(orderId))?.revision,...action}});
  const press=async(link:string,action:'agree'|'cancel'|'received')=>post(`${link}/${action}`,{revision:field((await get(link)).body,'revision')});
  return {pool,app,token,api,get,post,mails,mail,settled,inbox,newest,checkout,details,request,read,shop,press};
}
