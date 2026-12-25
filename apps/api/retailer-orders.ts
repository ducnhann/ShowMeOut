import type {Pool} from 'pg';
import {z} from 'zod';
import type {Scope} from '../../packages/contracts/catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import type {CodStage} from '../../packages/contracts/cod-orders.ts';
import {scoped} from './db.ts';

// Read-only order tracking from what ShowMeOut itself recorded: confirmed order summaries and unresolved checkout creation.
// No buyer data, owners, sessions, intent inputs or outcomes are selected. Orders recorded before shops were saved have no shop.
export const OrdersQuerySchema=z.object({days:z.enum(['7','30','90']).default('7'),channel:z.enum(['claude','web_agent','unknown']).optional(),status:z.enum(['placed','canceled']).optional(),
  seller:z.string().regex(/^(unknown|[a-z0-9][a-z0-9_-]{0,63})$/).optional()}).strict();
export const ORDER_LIST_LIMIT=100;
const amount=(value:unknown)=>{const number=Number(value);if(!Number.isSafeInteger(number)||number<0)throw new AppError('sales_amount_out_of_range',503);return number;};
// shop: a shop operator's own shop, which replaces any seller filter they send. Checkout failures and uncertain checkouts carry no
// shop, so a shop sees none rather than everyone's.
export async function orders(pool:Pool,scope:Scope,input:unknown,now=new Date(),shop?:string){
  const parsed=OrdersQuerySchema.parse(input),query=shop?{...parsed,seller:shop}:parsed,days=Number(query.days) as 7|30|90;
  if(!Number.isFinite(now.getTime()))throw new AppError('invalid_sales_window');
  const start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-days+1));
  const filter=(column:string,extra:[string,string|undefined][])=>{const params:unknown[]=[start,now],where=[`${column}>=$1`,`${column}<=$2`];
    for(const [name,value] of extra)if(value==='unknown')where.push(`${name} IS NULL`);else if(value!==undefined){params.push(value);where.push(`${name}=$${params.length}`);}
    return {where:where.join(' AND '),params};};
  return scoped(pool,scope,async db=>{
    const placed=filter('placed_at',[['channel',query.channel],['status',query.status],['seller_id',query.seller]]),dispatched=filter('dispatched_at',[['channel',query.channel]]);
    const orderRows=(await db.query(`SELECT order_id,status,stage,amount::text AS amount,currency,placed_at,channel,seller_id,seller_name FROM retailer_order_summaries WHERE ${placed.where} ORDER BY placed_at DESC,order_id LIMIT ${ORDER_LIST_LIMIT+1}`,placed.params)).rows;
    const window=filter('placed_at',[]);
    const sellerRows=(await db.query(`SELECT seller_id,max(seller_name) AS seller_name FROM retailer_order_summaries WHERE ${window.where} AND seller_id IS NOT NULL${shop?` AND seller_id=$${window.params.push(shop)}`:''} GROUP BY seller_id ORDER BY 2,1 LIMIT 50`,window.params)).rows;
    // Refused checkout creation, grouped by the confirmed reason (checkout_failures keeps only code, channel and time).
    const failedWindow=filter('failed_at',[['channel',query.channel]]);
    const failedRows=shop?[]:(await db.query(`SELECT error,channel,count(*)::int AS count,max(failed_at) AS last_at FROM checkout_failures WHERE ${failedWindow.where} GROUP BY 1,2 ORDER BY 3 DESC,1,2 LIMIT 50`,failedWindow.params)).rows;
    const intentRows=shop?[]:(await db.query(`SELECT id,state,channel,dispatched_at FROM operation_intents WHERE kind='create_checkout' AND state IN ('executing','unknown_outcome') AND ${dispatched.where} ORDER BY dispatched_at DESC,id LIMIT ${ORDER_LIST_LIMIT+1}`,dispatched.params)).rows;
    return {synthetic:true as const,days,channel:query.channel??null,status:query.status??null,seller:query.seller??null,sellers:sellerRows.map(row=>({id:String(row.seller_id),name:String(row.seller_name??row.seller_id)})),from:start.toISOString(),to:now.toISOString(),
      orders:orderRows.slice(0,ORDER_LIST_LIMIT).map(row=>({order_id:String(row.order_id),status:row.status as 'placed'|'canceled',stage:row.stage as CodStage|null,amount:amount(row.amount),currency:'VND' as const,placed_at:new Date(row.placed_at).toISOString(),channel:(row.channel??'unknown') as 'claude'|'web_agent'|'unknown',seller_id:row.seller_id??null,seller_name:row.seller_name??null})),
      truncated:orderRows.length>ORDER_LIST_LIMIT,
      uncertain:intentRows.slice(0,ORDER_LIST_LIMIT).map(row=>({id:String(row.id),state:row.state as 'executing'|'unknown_outcome',channel:(row.channel??'unknown') as 'claude'|'web_agent'|'unknown',dispatched_at:new Date(row.dispatched_at).toISOString()})),
      uncertainTruncated:intentRows.length>ORDER_LIST_LIMIT,
      failedCheckouts:failedRows.map(row=>({error:/^[a-z][a-z0-9_]{0,119}$/.test(row.error)?String(row.error):'unknown',channel:(row.channel??'unknown') as 'claude'|'web_agent'|'unknown',count:Number(row.count),last_at:new Date(row.last_at).toISOString()}))};
  });
}
