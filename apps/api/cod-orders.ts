import {createHash} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import type {Scope} from '../../packages/contracts/catalog.ts';
import {CaseActionSchema,CaseQuerySchema,CaseSchema,OrderQuerySchema,ShopActionSchema,shopCaseActions,type Case,type CodScope} from '../../packages/contracts/cod-orders.ts';
import {ShopCheckoutActionSchema,type ShopCheckoutView} from '../../packages/contracts/shop-checkout.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import type {Access} from './operators.ts';
import {catalogLinesByRetailerVariant} from './catalog.ts';
import {lockShop} from './catalog-sources.ts';
import {scoped} from './db.ts';
import {decideProduct,decideSeller} from './platform-admin.ts';
import {recordConfirmedOrder} from './retailer-settings.ts';
import type {retailerCodOrders} from './retailer.ts';

type Client=ReturnType<typeof retailerCodOrders>;
const hashOf=(actor:string)=>createHash('sha256').update(actor).digest('hex');
// The decision stands even when its consequence for the shop could not be carried out, and the page then says so.
export const CaseAnswerSchema=z.strictObject({case:CaseSchema,sanctionFailed:z.boolean()});
// Orders paid on delivery (ADR 0016) stay with the retailer. The API decides whose orders a signed-in person may see and answer: these
// hold a buyer's name, phone and address, so a registered shop's orders are not open to the super admin, who only looks after the shops
// of the shared feed that nobody signs in for. A complaint is open to the super admin at every shop, without the buyer's street and phone.
export function registerCodOrders(app:FastifyInstance,pool:Pool,scope:Scope,standingOf:(request:FastifyRequest)=>Access,client?:Client,changed:()=>void=()=>{}){
  const boss=(request:FastifyRequest)=>standingOf(request).role==='super_admin';
  async function range(request:FastifyRequest):Promise<CodScope>{
    const standing=standingOf(request);
    if(!boss(request))return standing.sellerId?{seller:standing.sellerId}:{};
    return {except:await scoped(pool,scope,async db=>(await db.query("SELECT seller_id FROM shops WHERE state='active' ORDER BY seller_id LIMIT 1000")).rows.map(row=>row.seller_id as string))};
  }
  const open=()=>{if(!client)throw new AppError('cod_orders_not_configured',409);return client};
  const idOf=(request:FastifyRequest)=>z.strictObject({id:z.uuid()}).parse(request.params).id,nameOf=(request:FastifyRequest)=>standingOf(request).email??standingOf(request).subject;
  app.get('/admin/cod-orders',async request=>{
    const query=OrderQuerySchema.parse(request.query),whose=await range(request);
    return client?{state:'connected',...await client.list(query,whose)}:{state:'not_configured'};
  });
  app.get('/admin/cod-orders/:id',async request=>open().read(idOf(request),await range(request)));
  app.post('/admin/cod-orders/:id',async request=>{
    const action=ShopActionSchema.parse(request.body),order=await open().act(idOf(request),await range(request),action,standingOf(request).subject);
    changed();
    return order;
  });
  app.get('/admin/case-photos/:id',async request=>({image:await open().photo(idOf(request),boss(request)?{admin:true}:{scope:await range(request)})}));

  // Complaints. A shop answers its own from its order; ShowMeOut has a list of all of them.
  app.get('/admin/complaints',async request=>open().cases(CaseQuerySchema.parse(request.query)));
  app.get('/admin/complaints/:id',async request=>open().caseFile(idOf(request)));
  app.post('/admin/complaints/:id',async request=>{
    const {products=[],...body}=z.looseObject({products:z.array(z.string().max(120)).max(50).optional()}).parse(request.body),action=CaseActionSchema.parse(body),id=idOf(request);
    const forShop=(shopCaseActions as readonly string[]).includes(action.action);
    if(!boss(request)){
      if(!forShop)throw new AppError('case_not_allowed',403);
      return CaseAnswerSchema.parse({case:await open().caseAct(id,action,nameOf(request),await range(request)),sanctionFailed:false});
    }
    if(action.action==='decide'&&action.sanction==='hide_product'&&!products.length)throw new AppError('sanction_products_required',400);
    // Checked before the decision is made, so that nobody is told of a product that is not in this order.
    const ordered=action.action==='decide'&&action.sanction==='hide_product'?(await open().caseFile(id)).order.items.map(line=>line.variantId):[];
    if(ordered.length&&products.some(entry=>!ordered.includes(entry)))throw new AppError('sanction_products_required',400);
    const entry=await open().caseAct(id,action,nameOf(request));
    return CaseAnswerSchema.parse({case:entry,sanctionFailed:action.action==='decide'&&!await sanction(entry,action.sanction,products,standingOf(request).subject)});
  });
  async function sanction(entry:Case,kind:string,products:string[],actor:string){
    const reason=`Khiếu nại ${entry.code}: ${entry.decision?.reason??''}`.slice(0,300);
    try{
      if(kind==='suspended'||kind==='locked')await decideSeller(pool,scope,{sellerId:entry.sellerId,state:kind,reason},actor);
      if(kind==='warn')await scoped(pool,scope,db=>db.query("INSERT INTO platform_events(tenant_id,environment,kind,target,state,reason,actor_hash) VALUES($1,$2,'seller',$3,'active',$4,$5)",[scope.tenant,scope.environment,entry.sellerId,('Cảnh cáo. '+reason).slice(0,300),hashOf(actor)]));
      if(kind==='hide_product'){
        const known=await catalogLinesByRetailerVariant(pool,scope,products);
        if(products.some(id=>!known.has(id)))throw new Error('product not in the catalog');
        for(const productId of new Set(products.map(id=>known.get(id)!.productId)))await decideProduct(pool,scope,{productId,state:'hidden',reason},actor);
      }
      return true;
    }catch{return false}
  }

  const audience=(request:FastifyRequest)=>boss(request)?'admin' as const:'shop' as const;
  // ShowMeOut hears about complaints at every shop; a shop only about its own.
  const heard=async(request:FastifyRequest)=>boss(request)?{}:range(request);
  app.get('/admin/notices',async request=>{z.strictObject({}).parse(request.query);return client?client.notices(audience(request),await heard(request)):{notices:[],unread:0}});
  app.post('/admin/notices/read',async request=>{z.strictObject({}).parse(request.body??{});return open().notices(audience(request),await heard(request),true)});
}

// A shop's settings for selling through ShowMeOut. Search keeps a copy of whether the shop is ready, and of nothing else.
export function registerShopCheckoutAdmin(app:FastifyInstance,pool:Pool,scope:Scope,operator:(r:FastifyRequest)=>{seller:string;actor:string},client?:Client){
  const open=()=>{if(!client)throw new AppError('cod_orders_not_configured',409);return client};
  const copy=(db:PoolClient,seller:string,view:ShopCheckoutView)=>db.query('UPDATE shops SET hosted_ready=$2 WHERE seller_id=$1 AND hosted_ready<>$2',[seller,!!view.active&&view.accepting]);
  app.get('/admin/shop-checkout',async request=>{
    const {seller}=operator(request),view=await open().settings(seller);
    await scoped(pool,scope,db=>copy(db,seller,view));
    return view;
  });
  app.get('/admin/shop-logo',async request=>({image:await open().logo(operator(request).seller)}));
  app.post('/admin/shop-checkout',{bodyLimit:1_000_000},async request=>{
    const {seller,actor}=operator(request),change=ShopCheckoutActionSchema.parse(request.body);
    const name=(await scoped(pool,scope,async db=>(await db.query('SELECT name FROM shops WHERE seller_id=$1',[seller])).rows[0])).name as string;
    const view=await open().change(seller,name,actor,change);
    await scoped(pool,scope,async db=>{
      await lockShop(db,scope,seller);
      await copy(db,seller,view);
      // Using the settings is also the choice to sell this way. The shop confirmed both on one page.
      if(change.action==='activate'){
        const moved=await db.query("UPDATE shops SET order_mode='showmeout' WHERE seller_id=$1 AND order_mode<>'showmeout'",[seller]);
        await db.query("INSERT INTO platform_events(tenant_id,environment,kind,target,state,reason,actor_hash) VALUES($1,$2,'seller',$3,'active',$4,$5)",
          [scope.tenant,scope.environment,seller,`${moved.rowCount?'Shop chuyển sang nhận đơn qua ShowMeOut. ':''}Thiết lập giao hàng bản ${view.version}`,hashOf(actor)]);
      }
    });
    return view;
  });
}

// ShowMeOut's own order list and sales follow what shops and buyers do on the retailer's pages, also when nobody returns to the chat.
// It reads from the start again after a restart: every order is one short row, and writing it twice changes nothing.
export function scheduleOrderSync(pool:Pool,scope:Scope,client:Client,everyMs:number,onError:(error:unknown)=>void=()=>{}){
  let after=0,running:Promise<void>|undefined;
  const pass=async()=>{
    for(;;){
      const changes=await client.changes(after);
      if(!changes.length)return;
      await scoped(pool,scope,async db=>{
        const channels=new Map((await db.query("SELECT retailer_id,channel FROM owned_resources WHERE kind='checkout' AND retailer_id=ANY($1)",[changes.map(entry=>entry.order.checkoutId)])).rows.map(row=>[row.retailer_id as string,row.channel as string|null]));
        for(const {order,seller} of changes)await recordConfirmedOrder(db,scope,order,channels.get(order.checkoutId),seller);
      });
      after=changes.at(-1)!.change;
    }
  };
  const run=()=>running??=pass().catch(onError).finally(()=>{running=undefined});
  const timer=setInterval(run,everyMs);timer.unref();void run();
  return {run,stop:async()=>{clearInterval(timer);await running}};
}
