import type {FastifyInstance} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import sharp from 'sharp';
import {AppError} from '../../packages/contracts/errors.ts';
import {activeFrom,DraftSchema,policyTopics,problemsOf,ShopCheckoutActionSchema,ShopCheckoutSchema,ShopCheckoutViewSchema,type ShopCheckout,type ShopCheckoutAction,type ShopCheckoutView} from '../../packages/contracts/shop-checkout.ts';
import {SellerIdSchema} from '../../packages/contracts/commerce.ts';
import {inLanguage} from '../../packages/contracts/buyer-locale.ts';
import {transaction,type EmailCodes} from './email-codes.ts';
import {shopCodeMail} from './order-mail.ts';
import {storePolicies} from './store-policies.ts';

type Row=Record<string,any>;
export type ActiveSettings={settings:ShopCheckout;version:number;orderEmail:string;hasLogo:boolean};
// The settings a shop sells with right now. Nothing: it has not finished its settings, or takes no new orders at the moment.
export async function activeSettings(db:Pool|PoolClient,seller:string):Promise<ActiveSettings|undefined>{
  const row=(await db.query('SELECT active,version,order_email,accepting,logo IS NOT NULL AS has_logo FROM seller_checkouts WHERE seller_id=$1',[seller])).rows[0];
  return row?.active&&row.accepting?{settings:ShopCheckoutSchema.parse(row.active),version:row.version,orderEmail:row.order_email,hasLogo:row.has_logo}:undefined;
}
export async function orderEmailOf(db:Pool|PoolClient,seller:string):Promise<string|undefined>{
  return (await db.query('SELECT order_email FROM seller_checkouts WHERE seller_id=$1 AND order_email_verified_at IS NOT NULL',[seller])).rows[0]?.order_email??undefined;
}
async function view(db:Pool|PoolClient,seller:string,open:boolean):Promise<ShopCheckoutView>{
  const row=(await db.query('SELECT *,logo IS NOT NULL AS has_logo FROM seller_checkouts WHERE seller_id=$1',[seller])).rows[0] as Row|undefined;
  const history=(await db.query('SELECT version,created_at,actor,settings FROM seller_checkout_versions WHERE seller_id=$1 ORDER BY version DESC LIMIT 20',[seller])).rows;
  const draft=DraftSchema.parse(row?.draft??{});
  return ShopCheckoutViewSchema.parse({draft,revision:row?.revision??0,problems:problemsOf(draft,!!row?.order_email_verified_at),orderEmail:row?.order_email?{address:row.order_email,verified:!!row.order_email_verified_at}:null,
    active:row?.active??null,version:row?.version??0,changed:!!row&&row.revision!==row.active_revision,accepting:row?.accepting??true,open,hasLogo:!!row?.has_logo,
    history:history.map(entry=>({version:entry.version,at:entry.created_at.toISOString(),actor:entry.actor,summary:entry.settings.shipping}))});
}
const activate=async(db:PoolClient,seller:string,settings:ShopCheckout,actor:string)=>{
  const version=(await db.query('UPDATE seller_checkouts SET active=$2,version=version+1,active_revision=revision,updated_at=now() WHERE seller_id=$1 RETURNING version',[seller,settings])).rows[0].version;
  await db.query('INSERT INTO seller_checkout_versions(seller_id,version,settings,actor) VALUES($1,$2,$3,$4)',[seller,version,settings,actor]);
  // What chats answer about this shop starts from its own terms. The shop can reword it later on its policies page.
  const {policies,profile}=settings,revision=(await storePolicies(db)).revision;
  await db.query(`INSERT INTO seller_store_policies(seller_id,revision,shipping,returns,contact,faq) VALUES($1,$2,$3,$4,$5,'[]') ON CONFLICT DO NOTHING`,
    [seller,revision+1,[policies.confirm,policies.delivery,policies.inspection].join('\n'),[policies.cancel,policies.returns,policies.refund,policies.complaint].join('\n'),[profile.support,profile.phone,profile.email].join('\n').slice(0,500)]);
};
export async function changeShopCheckout(pool:Pool,codes:EmailCodes,seller:string,name:string,actor:string,input:ShopCheckoutAction):Promise<void>{
  if(input.action==='send_code'){
    const sent=await codes.send('shop:'+seller,input.email,code=>inLanguage('vi',()=>shopCodeMail(input.email,code,name)));
    if(sent!=='sent')throw new AppError('email_code_'+sent,sent==='failed'?502:429);
    return;
  }
  const image=input.action==='logo'&&input.image?await sharp(Buffer.from(input.image,'base64'),{limitInputPixels:40_000_000}).rotate().resize(256,256,{fit:'inside',withoutEnlargement:true}).webp({quality:85}).toBuffer().catch(()=>{throw new AppError('logo_unreadable',400)}):null;
  const refused=await transaction(pool,async db=>{
    await db.query('INSERT INTO seller_checkouts(seller_id,seller_name) VALUES($1,$2) ON CONFLICT(seller_id) DO UPDATE SET seller_name=excluded.seller_name',[seller,name]);
    const row=(await db.query('SELECT * FROM seller_checkouts WHERE seller_id=$1 FOR UPDATE',[seller])).rows[0] as Row;
    switch(input.action){
      case 'save':
        if(row.revision!==input.revision)throw new AppError('shop_checkout_conflict',409);
        await db.query('UPDATE seller_checkouts SET draft=draft||$2::jsonb,revision=revision+1,updated_at=now() WHERE seller_id=$1',[seller,JSON.stringify(input.draft)]);return;
      case 'check_code':{
        const answer=await codes.check(db,'shop:'+seller,input.email,input.code);
        if(answer!=='right')return 'email_code_'+answer;
        await db.query('UPDATE seller_checkouts SET order_email=$2,order_email_verified_at=now(),updated_at=now() WHERE seller_id=$1',[seller,input.email]);return;
      }
      case 'activate':{
        if(row.revision!==input.revision)throw new AppError('shop_checkout_conflict',409);
        const draft=DraftSchema.parse(row.draft);
        if(problemsOf(draft,!!row.order_email_verified_at).length)throw new AppError('shop_checkout_incomplete',409);
        // The same button pressed twice makes one version.
        if(row.active&&row.active_revision===row.revision)return;
        await activate(db,seller,activeFrom(draft),actor);return;
      }
      case 'accepting':await db.query('UPDATE seller_checkouts SET accepting=$2,updated_at=now() WHERE seller_id=$1',[seller,input.on]);return;
      case 'logo':await db.query('UPDATE seller_checkouts SET logo=$2,updated_at=now() WHERE seller_id=$1',[seller,image]);return;
    }
  });
  if(refused)throw new AppError(refused,409);
}
export function registerShopCheckout(app:FastifyInstance,pool:Pool,codes:EmailCodes,open:()=>boolean){
  const seller=(params:unknown)=>SellerIdSchema.parse((params as {seller:string}).seller);
  app.get('/commerce/shop-checkout/:seller',async request=>view(pool,seller(request.params),open()));
  app.post('/commerce/shop-checkout/:seller',{bodyLimit:1_000_000},async request=>{
    const id=seller(request.params),body=z.strictObject({name:z.string().min(1).max(120),actor:z.string().max(100),change:ShopCheckoutActionSchema}).parse(request.body);
    await changeShopCheckout(pool,codes,id,body.name,body.actor,body.change);
    return view(pool,id,open());
  });
  const logoOf=async(id:string)=>(await pool.query('SELECT logo FROM seller_checkouts WHERE seller_id=$1',[id])).rows[0]?.logo as Buffer|undefined;
  app.get('/commerce/shop-checkout/:seller/logo',async request=>{
    const logo=await logoOf(seller(request.params));
    if(!logo)throw new AppError('logo_not_found',404);
    return {image:logo.toString('base64')};
  });
  app.get('/assets/shop-logo/:seller',async(request,reply)=>{
    const logo=await logoOf(seller(request.params));
    if(!logo)return reply.code(404).send({error:'not_found'});
    return reply.type('image/webp').header('cache-control','public, max-age=300').header('x-content-type-options','nosniff').send(logo);
  });
}

const demoPolicies=Object.fromEntries(policyTopics.map((topic,index)=>[topic,['Shop xác nhận đơn trong 24 giờ.','Giao trong 2 đến 5 ngày sau khi xác nhận.','Khách được mở gói xem hàng trước khi trả tiền.','Khách hủy được đến khi shop gửi hàng.',
  'Đổi trả trong 7 ngày nếu hàng còn nguyên tem.','Shop hoàn tiền trực tiếp cho khách trong 3 ngày sau khi nhận lại hàng.','Gửi khiếu nại trên trang đơn hàng, shop trả lời trong 48 giờ.'][index]])) as ShopCheckout['policies'];
export const demoSettings=(fee:number):ShopCheckout=>({profile:{description:'Shop mẫu của ShowMeOut.',address:'12 Lê Lợi, Phường Sài Gòn, Thành phố Hồ Chí Minh',phone:'0900 000 000',email:'shop@shops.example',support:'Nhắn tin tới 0900 000 000'},cod:true,policies:demoPolicies,
  shipping:{origin:{province:'79',ward:'26740',street:'12 Lê Lợi'},coverage:{kind:'nationwide'},fee:{kind:'flat',amount:fee},zones:[],freeFrom:null}});
// The bundled demo shops have nobody who signs in for them, so their settings come with the demo. Settings a person made are never touched.
export async function seedDemoCheckouts(pool:Pool,shops:{id:string;name:string;fee?:number}[]){
  for(const shop of shops)await transaction(pool,async db=>{
    const settings=demoSettings(shop.fee??20000);
    const made=await db.query('INSERT INTO seller_checkouts(seller_id,seller_name,draft,revision,order_email,order_email_verified_at) VALUES($1,$2,$3,1,$4,now()) ON CONFLICT DO NOTHING',[shop.id,shop.name,settings,shop.id+'@shops.example']);
    if(made.rowCount)await activate(db,shop.id,settings,'demo');
  });
}
