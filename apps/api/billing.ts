import {createHash} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import type {Scope} from '../../packages/contracts/catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {BillingSchema,PlanCodeSchema,defaultPlan,invoiceFor,nextPeriod,periodBounds,periodOf,plans,previousPeriod,type PlanCode} from '../../packages/contracts/billing.ts';
import {scoped} from './db.ts';
import type {Channel} from './retailer-settings.ts';

// Adds one AI channel request (and the searches it ran) to this month's counters.
export async function meterUsage(pool:Pool,scope:Scope,channel:Channel,searches:number,now=new Date()){
  const period=periodOf(now);
  await scoped(pool,scope,db=>db.query(`INSERT INTO usage_counters(tenant_id,environment,period,channel,metric,count)
    SELECT $1,$2,$3,$4,metric,n FROM (VALUES('requests',1::bigint),('searches',$5::bigint)) AS v(metric,n) WHERE n>0
    ON CONFLICT(tenant_id,environment,period,channel,metric) DO UPDATE SET count=usage_counters.count+excluded.count`,[scope.tenant,scope.environment,period,channel,searches]));
}

const planFor=async(db:PoolClient,period:string):Promise<PlanCode>=>
  PlanCodeSchema.parse((await db.query('SELECT plan FROM plan_changes WHERE effective_period<=$1 ORDER BY effective_period DESC LIMIT 1',[period])).rows[0]?.plan??defaultPlan);
const safe=(value:unknown)=>{const number=Number(value);if(!Number.isSafeInteger(number)||number<0)throw new AppError('billing_amount_out_of_range',503);return number;};
async function usageOf(db:PoolClient,period:string){
  const {start,end}=periodBounds(period);
  const byChannel=(['claude','web_agent','unknown'] as const).map(channel=>({channel,requests:0,searches:0,orders:0}));
  for(const row of (await db.query('SELECT channel,metric,count::text AS count FROM usage_counters WHERE period=$1',[period])).rows)
    byChannel.find(entry=>entry.channel===row.channel)![row.metric as 'requests'|'searches']=safe(row.count);
  for(const row of (await db.query("SELECT COALESCE(channel,'unknown') AS channel,count(*)::text AS count FROM retailer_order_summaries WHERE status='placed' AND placed_at>=$1 AND placed_at<$2 GROUP BY 1",[start,end])).rows)
    byChannel.find(entry=>entry.channel===row.channel)!.orders=safe(row.count);
  const sum=(key:'requests'|'searches'|'orders')=>byChannel.reduce((total,entry)=>total+entry[key],0);
  return {requests:sum('requests'),searches:sum('searches'),orders:sum('orders'),byChannel};
}
// Closed months get their invoice the first time billing is read after they end; a month with no AI use and no order is not billed.
const backfillMonths=12;
async function issueClosedInvoices(db:PoolClient,scope:Scope,current:string){
  let period=current;
  for(let index=0;index<backfillMonths;index++){
    period=previousPeriod(period);
    if((await db.query('SELECT 1 FROM invoices WHERE period=$1',[period])).rowCount)continue;
    const usage=await usageOf(db,period);
    if(!usage.requests&&!usage.orders)continue;
    const plan=plans[await planFor(db,period)],invoice=invoiceFor(plan,usage);
    await db.query('INSERT INTO invoices(tenant_id,environment,period,plan,requests,orders,lines,total) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING',
      [scope.tenant,scope.environment,period,JSON.stringify(plan),usage.requests,usage.orders,JSON.stringify(invoice.lines),invoice.total]);
  }
}

export async function billing(pool:Pool,scope:Scope,options:{enforced?:boolean;now?:Date}={}){
  const now=options.now??new Date(),period=periodOf(now),{start,end}=periodBounds(period);
  return scoped(pool,scope,async db=>{
    await issueClosedInvoices(db,scope,period);
    const usage=await usageOf(db,period),plan=plans[await planFor(db,period)],upcoming=plans[await planFor(db,nextPeriod(period))];
    const invoices=(await db.query('SELECT period,plan,requests::text,orders::text,lines,total::text,issued_at FROM invoices ORDER BY period DESC LIMIT 24')).rows
      .map(row=>({period:row.period,plan:row.plan,requests:safe(row.requests),orders:safe(row.orders),lines:row.lines,total:safe(row.total),issuedAt:new Date(row.issued_at).toISOString()}));
    return BillingSchema.parse({currency:'VND',synthetic:true,enforced:Boolean(options.enforced),period,from:start.toISOString(),to:end.toISOString(),plan,
      nextPlan:upcoming.code===plan.code?null:{plan:upcoming,from:nextPeriod(period)},plans:Object.values(plans),usage,estimate:invoiceFor(plan,usage),invoices});
  });
}

const PlanWriteSchema=z.object({plan:PlanCodeSchema}).strict();
// The new plan starts with the next month. Choosing the current plan again withdraws a pending change.
export async function setPlan(pool:Pool,scope:Scope,input:unknown,actor:string,now=new Date()){
  const body=PlanWriteSchema.parse(input);if(!actor||actor.length>401)throw new AppError('invalid_operator');
  const from=nextPeriod(periodOf(now));
  await scoped(pool,scope,db=>db.query(`INSERT INTO plan_changes(tenant_id,environment,effective_period,plan,actor_hash) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(tenant_id,environment,effective_period) DO UPDATE SET plan=excluded.plan,actor_hash=excluded.actor_hash,changed_at=now()`,
    [scope.tenant,scope.environment,from,body.plan,createHash('sha256').update(actor).digest('hex')]));
  return {plan:body.plan,from};
}

// With enforcement on, a plan that sells no extra requests stops answering AI requests once its included amount is used up.
export async function requestQuotaReached(pool:Pool,scope:Scope,now=new Date()){
  const period=periodOf(now);
  return scoped(pool,scope,async db=>{
    const plan=plans[await planFor(db,period)];
    if(plan.requestOverage!==null)return false;
    const used=safe((await db.query("SELECT COALESCE(sum(count),0)::text AS n FROM usage_counters WHERE period=$1 AND metric='requests'",[period])).rows[0].n);
    return used>=plan.includedRequests;
  });
}
