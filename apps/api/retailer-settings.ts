import {createHash} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import type {Scope} from '../../packages/contracts/catalog.ts';
import {RetailerOrderSchema} from '../../packages/contracts/commerce.ts';
import {soldStages} from '../../packages/contracts/cod-orders.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {scoped} from './db.ts';
import {shoppingLock} from './guest-shopping.ts';
import {ChannelSchema,ChannelPolicySchema,ChannelHistorySchema,type Channel} from '../../packages/contracts/retailer-settings.ts';
export {ChannelSchema,ChannelPolicySchema,type Channel} from '../../packages/contracts/retailer-settings.ts';
const writeSchema=ChannelPolicySchema.omit({revision:true}).extend({expectedRevision:ChannelPolicySchema.shape.revision});
export async function channelPolicy(pool:Pool,scope:Scope){
  return scoped(pool,scope,async db=>{const row=(await db.query('SELECT revision,claude,web_agent FROM retailer_settings')).rows[0];
    return ChannelPolicySchema.parse({revision:row?Number(row.revision):1,channels:{claude:row?.claude??false,web_agent:row?.web_agent??false}});});
}
export async function channelHistory(pool:Pool,scope:Scope,limit=20){
  if(!Number.isSafeInteger(limit)||limit<1||limit>20)throw new AppError('invalid_history_limit');
  return scoped(pool,scope,async db=>ChannelHistorySchema.parse({history:(await db.query('SELECT revision,claude,web_agent,actor_hash,changed_at FROM retailer_setting_events ORDER BY changed_at DESC,revision DESC LIMIT $1',[limit])).rows
    .map(row=>({revision:Number(row.revision),channels:{claude:row.claude,web_agent:row.web_agent},changedAt:new Date(row.changed_at).toISOString(),actor:String(row.actor_hash).slice(0,8)}))}));
}
export async function channelEnabled(db:PoolClient,channel:Channel){
  const row=(await db.query('SELECT claude,web_agent FROM retailer_settings FOR SHARE')).rows[0];return row?.[channel]===true;
}
export async function requireChannel(db:PoolClient,channel:unknown){
  const parsed=ChannelSchema.safeParse(channel);if(!parsed.success||!await channelEnabled(db,parsed.data))throw new AppError('channel_disabled',403);
}
export async function setChannelPolicy(pool:Pool,scope:Scope,input:unknown,actor:string){
  const body=writeSchema.parse(input);if(!actor||actor.length>401)throw new AppError('invalid_operator');
  return scoped(pool,scope,async db=>{
    await shoppingLock(db,scope);const row=(await db.query('SELECT revision FROM retailer_settings FOR UPDATE')).rows[0];
    if(!row||Number(row.revision)!==body.expectedRevision||body.expectedRevision===Number.MAX_SAFE_INTEGER)throw new AppError('channel_policy_conflict',409);
    const revision=body.expectedRevision+1;
    await db.query('UPDATE retailer_settings SET revision=$1,claude=$2,web_agent=$3',[revision,body.channels.claude,body.channels.web_agent]);
    await db.query('INSERT INTO retailer_setting_events(tenant_id,environment,revision,claude,web_agent,actor_hash) VALUES($1,$2,$3,$4,$5,$6)',[scope.tenant,scope.environment,revision,body.channels.claude,body.channels.web_agent,createHash('sha256').update(actor).digest('hex')]);
    return {revision,channels:body.channels};
  });
}
const OrderSellerSchema=z.object({id:z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),name:z.string().min(1).max(120)});
export async function recordConfirmedOrder(db:PoolClient,scope:Scope,input:unknown,channel:unknown,seller?:unknown){
  const order=RetailerOrderSchema.parse(input),provenance=ChannelSchema.safeParse(channel),shop=OrderSellerSchema.safeParse(seller);
  await db.query(`INSERT INTO retailer_order_summaries(tenant_id,environment,order_id,status,currency,amount,placed_at,channel,seller_id,seller_name,stage,revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
    ON CONFLICT(tenant_id,environment,order_id) DO UPDATE SET status=excluded.status,stage=excluded.stage,revision=excluded.revision,amount=excluded.amount,placed_at=excluded.placed_at,
    seller_id=COALESCE(retailer_order_summaries.seller_id,excluded.seller_id),seller_name=COALESCE(retailer_order_summaries.seller_name,excluded.seller_name)
    WHERE excluded.revision>=retailer_order_summaries.revision`,
    [scope.tenant,scope.environment,order.id,order.status,order.currency,order.total,order.created_at,provenance.success?provenance.data:null,shop.success?shop.data.id:null,shop.success?shop.data.name:null,order.stage??null,order.revision]);
}
const safeNumber=(value:unknown)=>{const number=Number(value);if(!Number.isSafeInteger(number)||number<0)throw new AppError('sales_amount_out_of_range',503);return number;};
// A request paid on delivery is no sale until the buyer has agreed to its final price.
// seller: a shop operator's own shop. Every figure is then that shop's alone; checkout failures and pending checkouts carry no shop,
// so a shop is shown none rather than everyone's.
export async function sales(pool:Pool,scope:Scope,days:7|30|90,now=new Date(),seller?:string){
  if(![7,30,90].includes(days)||!Number.isFinite(now.getTime()))throw new AppError('invalid_sales_window');
  const start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-days+1));
  return scoped(pool,scope,async db=>{
    const rows=(await db.query("SELECT (placed_at AT TIME ZONE 'UTC')::date::text AS day,COALESCE(channel,'unknown') AS channel,count(*)::int AS count,sum(amount)::text AS amount FROM retailer_order_summaries WHERE status='placed' AND (stage IS NULL OR stage=ANY($4)) AND placed_at>=$1 AND placed_at<=$2 AND ($3::text IS NULL OR seller_id=$3) GROUP BY 1,2",[start,now,seller??null,soldStages])).rows;
    const byDay=Array.from({length:days},(_,index)=>({day:new Date(start.getTime()+index*86400000).toISOString().slice(0,10),orderCount:0,orderAmountMinor:0}));
    const byChannel=(['claude','web_agent','unknown'] as const).map(channel=>({channel,orderCount:0,orderAmountMinor:0}));
    let orderAmountMinor=0,orderCount=0;
    for(const row of rows){const amount=safeNumber(row.amount),day=byDay.find(day=>day.day===row.day)!,channel=byChannel.find(channel=>channel.channel===row.channel)!;
      day.orderCount+=row.count;day.orderAmountMinor=safeNumber(day.orderAmountMinor+amount);channel.orderCount+=row.count;channel.orderAmountMinor=safeNumber(channel.orderAmountMinor+amount);orderCount+=row.count;orderAmountMinor=safeNumber(orderAmountMinor+amount);}
    const bySeller=(await db.query("SELECT seller_id,max(seller_name) AS seller_name,count(*)::int AS count,sum(amount)::text AS amount FROM retailer_order_summaries WHERE status='placed' AND (stage IS NULL OR stage=ANY($4)) AND placed_at>=$1 AND placed_at<=$2 AND ($3::text IS NULL OR seller_id=$3) GROUP BY seller_id ORDER BY sum(amount) DESC,seller_id NULLS LAST LIMIT 50",[start,now,seller??null,soldStages])).rows
      .map(row=>({sellerId:row.seller_id??null,sellerName:row.seller_name??null,orderCount:row.count,orderAmountMinor:safeNumber(row.amount)}));
    const pendingCount=seller?0:Number((await db.query("SELECT count(*)::int AS n FROM operation_intents WHERE kind='create_checkout' AND state IN ('executing','unknown_outcome') AND dispatched_at>=$1 AND dispatched_at<=$2",[start,now])).rows[0].n);
    const failedCheckoutCount=seller?0:Number((await db.query("SELECT count(*)::int AS n FROM checkout_failures WHERE failed_at>=$1 AND failed_at<=$2",[start,now])).rows[0].n);
    return {currency:'VND' as const,synthetic:true as const,days,from:start.toISOString(),to:now.toISOString(),orderCount,orderAmountMinor,pendingCount,failedCheckoutCount,byDay,byChannel,bySeller};
  });
}
