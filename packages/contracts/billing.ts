import {z} from 'zod';

// Demo billing: a monthly plan with included usage, and a per-unit price for usage above it. Prices are illustrative VND amounts;
// no payment is taken. Billable usage is the AI channels' requests (MCP and UCP calls) and the orders the retailer confirmed
// through them. A month is a calendar month in Vietnam time (UTC+7, no daylight saving).
export const PlanCodeSchema=z.enum(['free','starter','pro']);
export type PlanCode=z.infer<typeof PlanCodeSchema>;
export type Plan={code:PlanCode;name:string;monthlyFee:number;includedRequests:number;includedOrders:number;
  // null: usage above the included amount is not sold on this plan (it is reported, and refused only when enforcement is on).
  requestOverage:number|null;orderOverage:number|null};
export const plans:Record<PlanCode,Plan>={
  free:{code:'free',name:'Free',monthlyFee:0,includedRequests:2000,includedOrders:20,requestOverage:null,orderOverage:null},
  starter:{code:'starter',name:'Starter',monthlyFee:199000,includedRequests:20000,includedOrders:300,requestOverage:10,orderOverage:2000},
  pro:{code:'pro',name:'Pro',monthlyFee:990000,includedRequests:200000,includedOrders:3000,requestOverage:5,orderOverage:1000},
};
export const defaultPlan:PlanCode='starter';

const offset=7*3600000;
export const PeriodSchema=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const periodOf=(at:Date)=>new Date(at.getTime()+offset).toISOString().slice(0,7);
// The instant a period starts and the start of the next one, as UTC instants.
export function periodBounds(period:string){
  const [year,month]=PeriodSchema.parse(period).split('-').map(Number) as [number,number];
  return {start:new Date(Date.UTC(year,month-1,1)-offset),end:new Date(Date.UTC(year,month,1)-offset)};
}
export const nextPeriod=(period:string)=>periodOf(periodBounds(period).end);
export const previousPeriod=(period:string)=>periodOf(new Date(periodBounds(period).start.getTime()-1));

export type Usage={requests:number;orders:number};
export type InvoiceLine={kind:'plan'|'requests_overage'|'orders_overage';description:string;quantity:number;unitPrice:number;amount:number};
const count=(value:number)=>new Intl.NumberFormat('en-US').format(value);
export function invoiceFor(plan:Plan,usage:Usage):{lines:InvoiceLine[];total:number}{
  const lines:InvoiceLine[]=[{kind:'plan',description:`${plan.name} plan, monthly fee`,quantity:1,unitPrice:plan.monthlyFee,amount:plan.monthlyFee}];
  const over=(kind:'requests_overage'|'orders_overage',used:number,included:number,price:number|null,unit:string)=>{
    const extra=Math.max(0,used-included);
    if(extra&&price!==null)lines.push({kind,description:`${count(extra)} ${unit} above the ${count(included)} included`,quantity:extra,unitPrice:price,amount:extra*price});
  };
  over('requests_overage',usage.requests,plan.includedRequests,plan.requestOverage,'AI requests');
  over('orders_overage',usage.orders,plan.includedOrders,plan.orderOverage,'orders');
  const total=lines.reduce((sum,line)=>sum+line.amount,0);
  if(!Number.isSafeInteger(total))throw new Error('billing_amount_out_of_range');
  return {lines,total};
}
// Share of the included amount used, for the warning shown at 80% and above.
export const usageShare=(used:number,included:number)=>included>0?used/included:0;
export const WARN_SHARE=0.8;

const amount=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const PlanSchema=z.object({code:PlanCodeSchema,name:z.string().max(40),monthlyFee:amount,includedRequests:amount,includedOrders:amount,requestOverage:amount.nullable(),orderOverage:amount.nullable()}).strict();
const LineSchema=z.object({kind:z.enum(['plan','requests_overage','orders_overage']),description:z.string().max(200),quantity:amount,unitPrice:amount,amount}).strict();
const ChannelUsageSchema=z.object({channel:z.enum(['claude','web_agent','unknown']),requests:amount,searches:amount,orders:amount}).strict();
export const BillingSchema=z.object({currency:z.literal('VND'),synthetic:z.literal(true),enforced:z.boolean(),period:PeriodSchema,from:z.string().datetime(),to:z.string().datetime(),
  plan:PlanSchema,nextPlan:z.object({plan:PlanSchema,from:PeriodSchema}).strict().nullable(),plans:z.array(PlanSchema).max(10),
  usage:z.object({requests:amount,searches:amount,orders:amount,byChannel:z.array(ChannelUsageSchema).max(3)}).strict(),
  estimate:z.object({lines:z.array(LineSchema).max(3),total:amount}).strict(),
  invoices:z.array(z.object({period:PeriodSchema,plan:PlanSchema,requests:amount,orders:amount,lines:z.array(LineSchema).max(3),total:amount,issuedAt:z.string().datetime()}).strict()).max(24)}).strict();
export type Billing=z.infer<typeof BillingSchema>;
