import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {z} from 'zod';
import type {Scope} from '../../packages/contracts/catalog.ts';
import {codLists,ShopActionSchema,type CodScope} from '../../packages/contracts/cod-orders.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import type {Access} from './operators.ts';
import {scoped} from './db.ts';
import {recordConfirmedOrder} from './retailer-settings.ts';
import type {retailerCodOrders} from './retailer.ts';

type Client=ReturnType<typeof retailerCodOrders>;
// Orders paid on delivery (ADR 0014) stay with the retailer. The API decides whose orders a signed-in person may see and answer: these
// hold a buyer's name, phone and address, so a registered shop's orders are not open to the super admin, who only looks after the shops
// of the shared feed that nobody signs in for.
export function registerCodOrders(app:FastifyInstance,pool:Pool,scope:Scope,standingOf:(request:FastifyRequest)=>Access,client?:Client,changed:()=>void=()=>{}){
  async function range(request:FastifyRequest):Promise<CodScope>{
    const standing=standingOf(request);
    if(standing.role!=='super_admin')return standing.sellerId?{seller:standing.sellerId}:{};
    return {except:await scoped(pool,scope,async db=>(await db.query("SELECT seller_id FROM shops WHERE state='active' ORDER BY seller_id LIMIT 1000")).rows.map(row=>row.seller_id as string))};
  }
  app.get('/admin/cod-orders',async request=>{
    const whose=await range(request),{which}=z.strictObject({which:z.enum(codLists).default('open')}).parse(request.query);
    const list=await client?.list(which,whose);
    return list?{state:'connected',...list}:{state:'not_configured'};
  });
  app.post('/admin/cod-orders/:id',async request=>{
    const whose=await range(request),{id}=z.strictObject({id:z.uuid()}).parse(request.params),action=ShopActionSchema.parse(request.body);
    if(!client)throw new AppError('cod_orders_not_configured',409);
    const order=await client.act(id,whose,action);
    changed();
    return order;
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
