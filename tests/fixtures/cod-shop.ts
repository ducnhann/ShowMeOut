import type {TestContext} from 'node:test';
import {randomUUID} from 'node:crypto';
import type {Mail} from '../../apps/mock-retailer/mailer.ts';
import {retailerServer,seedRetailer,seedShopSettings} from '../../apps/mock-retailer/server.ts';
import type {ImportedShops} from '../../apps/mock-retailer/commerce.ts';
import type {CodOptions} from '../../apps/mock-retailer/cod-orders.ts';
import {database} from '../../apps/api/db.ts';
import type {CodOrder,CodScope} from '../../packages/contracts/cod-orders.ts';
import {marketplaceRetailerItems} from '../../packages/contracts/retailer-fixture.ts';
import {localPostgres} from '../../scripts/local-postgres.ts';

export const hostedOrigin='https://retailer.example';
// 26740 is in Ho Chi Minh City, like the demo shops.
export const codBuyer={name:'Nguyễn Văn A',phone:'0901234567',street:'12 Lê Lợi',province:'79',ward:'26740',email:'buyer@mail.example',deliveryNote:'gọi trước khi giao'};
const only=(text:string,pattern:RegExp,what:string)=>{const found=text.match(pattern);if(!found)throw new Error(`No ${what} in: ${text.replace(/<style>[^]*?<\/style>|<[^>]+>/g,' ').replace(/\s+/g,' ').slice(0,900)}`);return found[1]??found[0]};
export const codeIn=(mail:Mail)=>only(mail.text,/(?<!\d)\d{6}(?!\d)/,'code');
export const linkIn=(mail:Mail)=>new URL(only(mail.text,/https:\/\/retailer\.example\/orders\/link\/[-\w]{43}/,'order link')).pathname;
export const field=(html:string,name:string)=>only(html,new RegExp(`name="${name}" value="([^"]+)"`),name);

// A retailer whose shops are paid on delivery, an inbox in place of real email, and a buyer who can walk through its pages.
export async function codShop(t:TestContext,options:{token?:string;port?:number;importedShops?:ImportedShops;seed?:boolean}&Partial<Omit<CodOptions,'mailer'|'hostedOrigin'>>={}){
  const {token=randomUUID()+randomUUID(),port,importedShops,seed=true,...pay}=options;
  const pg=await localPostgres(),pool=database(pg.retailerUrl),mails:Mail[]=[],mail={down:false},switches:Pick<CodOptions,'newOrders'|'shopOpen'>={...pay};
  await seedRetailer(pool,marketplaceRetailerItems(hostedOrigin),3);
  if(seed)await seedShopSettings(pool);
  // Read at every step, so a test can close a shop half way.
  const payOnDelivery={portalOrigin:'https://portal.example',adminEmails:['boss@showmeout.example'],...pay,mailer:async(message:Mail)=>{if(mail.down)throw new Error('mail server is down');mails.push(message)},get newOrders(){return switches.newOrders},shopOpen:async(seller:string)=>switches.shopOpen?switches.shopOpen(seller):true};
  const app=retailerServer(pool,token,{hostedOrigin,payOnDelivery,importedShops});
  if(port!==undefined)await app.listen({host:'127.0.0.1',port});
  t.after(async()=>{await app.close();await pool.end();await pg.postgres.stop()});
  const api=async(url:string,payload?:object)=>{const res=await app.inject({method:payload?'POST':'GET',url,headers:{authorization:'Bearer '+token},payload});return {status:res.statusCode,body:res.json()}};
  const get=(url:string,cookie='',language='vi')=>app.inject({url,headers:{accept:'text/html','accept-language':language,cookie}});
  const post=(url:string,form:Record<string,string>,cookie='',origin=hostedOrigin)=>app.inject({method:'POST',url,headers:{accept:'text/html','accept-language':'vi',cookie,origin,'content-type':'application/x-www-form-urlencoded'},payload:new URLSearchParams(form).toString()});
  const upload=async(url:string,form:Record<string,string>,files:Buffer[]=[])=>{
    const data=new FormData();for(const [name,value] of Object.entries(form))data.append(name,value);for(const file of files)data.append('photos',new Blob([new Uint8Array(file)],{type:'image/png'}),'a.png');
    const sent=new Response(data);return app.inject({method:'POST',url,headers:{accept:'text/html','accept-language':'vi',origin:hostedOrigin,'content-type':sent.headers.get('content-type')!},payload:Buffer.from(await sent.arrayBuffer())});
  };
  // Emails leave on their own, right after the change they are about.
  const settled=async()=>{for(let i=0;i<200&&(await pool.query(`SELECT 1 FROM cod_mail WHERE sent_at IS NULL${mail.down?' AND next_at<=now()':''}`)).rowCount;i++)await new Promise(done=>setTimeout(done,10))};
  const inbox=(to:string)=>mails.filter(message=>message.to===to);
  const newest=async(to:string)=>{await settled();return inbox(to).at(-1)!};
  // What the timer does, now.
  const sweep=async()=>{await post('/orders/new-link',{code:'SMNOTHING',email:'a@b.example'});await new Promise(done=>setTimeout(done,120));await settled()};
  const operation=(ownerKey:string)=>async(type:string,more:object)=>(await api('/commerce/operations',{operationId:randomUUID(),ownerKey,type,...more})).body;
  const start=(url:string)=>url.slice(hostedOrigin.length);
  // One checkout for each shop in the cart, as a chat makes them.
  async function checkout(items:string|{variantId:string;quantity:number}[]='shirt-01-M',sellers:(string|undefined)[]=[undefined]){
    const ownerKey=randomUUID(),run=operation(ownerKey);
    let {cart,error}=await run('create_cart',{items:typeof items==='string'?[{variantId:items,quantity:2}]:items});
    if(error)throw new Error(error);
    const made=[];
    for(const sellerId of sellers){
      const outcome=await run('create_checkout',{cartId:cart.id,expectedRevision:cart.revision,channel:'web_agent',...(sellerId?{sellerId}:{})});
      if(outcome.error)throw new Error(outcome.error);
      made.push(outcome.checkout);cart={...cart,revision:cart.revision+1};
    }
    return {ownerKey,cart,checkouts:made,checkout:made[0],start:start(made[0].continueUrl) as string,run};
  }
  const cookies=(header:string|string[]|number|undefined)=>[header].flat().map(value=>String(value).split(';')[0]).join('; ');
  type Made=Awaited<ReturnType<typeof checkout>>;
  // Opens the link and fills in the form. The buyer is then on the page that shows the whole amount and asks for the code.
  // from: a checkout that ShowMeOut made, or one made earlier in the test.
  async function details(more:Partial<typeof codBuyer>={},from?:string|Made|{id:string;start:string}){
    const made=from===undefined||typeof from==='string'?await checkout(from):from,id='id' in made?made.id:made.checkout.id as string;
    const opened=await get(made.start),cookie=cookies(opened.headers['set-cookie']),path='/checkout/'+id,form=(await get(path,cookie)).body,csrf=field(form,'csrf');
    const sent=await post(path+'/details',{csrf,...codBuyer,...more},cookie);
    const review=async(query='')=>(await get(path+query,cookie)).body;
    const hidden=(html:string)=>Object.fromEntries([...html.matchAll(/name="(seen_[^"]+)" value="([^"]+)"/g)].map(match=>[match[1]!,match[2]!]));
    const place=async(code?:string,seen?:Record<string,string>)=>post(path+'/place',{csrf,...(seen??hidden(await review())),...(code?{code}:{})},cookie);
    return {id,checkout:'checkout' in made?made.checkout:{id},form,sent,cookie,path,csrf,review,place,hidden};
  }
  const ordersAt=(html:string)=>[...html.matchAll(/href="\/orders\/([0-9a-f-]{36})"/g)].map(match=>match[1]!);
  // An order that waits for the shop, with the buyer's own link to it.
  async function request(more:Partial<typeof codBuyer>={},from?:Parameters<typeof details>[1]){
    const made=await details(more,from),to=more.email??codBuyer.email,placed=await made.place(codeIn(inbox(to).at(-1)!)),page=await made.review(),ids=ordersAt(page);
    if(!ids.length)throw new Error('Not placed: '+placed.statusCode+' '+placed.headers.location+page.replace(/<style>[^]*?<\/style>|<option[^]*?<\/option>|<[^>]+>/g,' ').replace(/\s+/g,' ').slice(0,1500));
    await settled();
    const link=async(id:string)=>{const code=(await read(id)).code;return linkIn(inbox(to).filter(mail=>mail.subject.includes(code)).at(-1)!)};
    return {...made,placed,ids,orderId:ids[0]!,link:await link(ids[0]!),linkOf:link};
  }
  const read=async(orderId:string,scope:CodScope={}):Promise<CodOrder>=>(await api(`/commerce/cod-orders/${orderId}/read`,{scope})).body;
  const shop=async(orderId:string,action:object,scope:CodScope={})=>api('/commerce/cod-orders/'+orderId,{scope,actor:'tester',action:{revision:(await read(orderId)).revision,...action}});
  const press=async(link:string,action:'agree'|'decline'|'cancel'|'received',form:Record<string,string>=action==='cancel'?{reason:'buyer_changed_mind'}:{})=>post(`${link}/${action}`,{revision:field((await get(link)).body,'revision'),...form});
  const settings=(seller:string,change?:object)=>api('/commerce/shop-checkout/'+seller,change&&{name:seller,actor:'tester',change});
  return {pool,app,token,api,get,post,upload,mails,mail,switches,settled,sweep,inbox,newest,operation,checkout,details,request,read,shop,press,settings,ordersAt};
}
