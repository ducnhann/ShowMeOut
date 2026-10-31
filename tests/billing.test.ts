import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {invoiceFor,nextPeriod,periodBounds,periodOf,plans,previousPeriod} from '../packages/contracts/billing.ts';
import {billing} from '../apps/api/billing.ts';
import {scoped} from '../apps/api/db.ts';
import {channelPolicy,recordConfirmedOrder,setChannelPolicy} from '../apps/api/retailer-settings.ts';
import {billingWarnings} from '../apps/retailer-portal/billing-view.ts';
import {overviewAttention} from '../apps/retailer-portal/overview-view.ts';
import {portalFixture} from './fixtures/retailer-portal.ts';

test('a month is billed as the plan fee plus usage above what the plan includes, in Vietnam calendar months',()=>{
  assert.deepEqual(invoiceFor(plans.starter,{requests:20000,orders:300}),{lines:[{kind:'plan',description:'Starter plan, monthly fee',quantity:1,unitPrice:199000,amount:199000}],total:199000});
  const over=invoiceFor(plans.starter,{requests:20500,orders:310});
  assert.deepEqual(over.lines.map(line=>[line.kind,line.quantity,line.amount]),[['plan',1,199000],['requests_overage',500,5000],['orders_overage',10,20000]]);
  assert.equal(over.total,224000);assert.match(over.lines[1]!.description,/500 AI requests above the 20,000 included/);
  assert.equal(invoiceFor(plans.pro,{requests:200001,orders:0}).total,990005);
  // Free sells no extra usage: going over is reported, never billed.
  assert.equal(invoiceFor(plans.free,{requests:5000,orders:50}).total,0);
  assert.equal(periodOf(new Date('2026-10-31T16:59:59Z')),'2026-10');assert.equal(periodOf(new Date('2026-10-31T17:00:00Z')),'2026-11');
  assert.deepEqual(periodBounds('2026-11'),{start:new Date('2026-10-31T17:00:00Z'),end:new Date('2026-11-30T17:00:00Z')});
  assert.equal(nextPeriod('2026-12'),'2027-01');assert.equal(previousPeriod('2026-01'),'2025-12');
  assert.throws(()=>periodBounds('2026-13'));
});

test('AI requests are counted per channel, orders come from the sales rows, and a plan change waits for next month',{timeout:180000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');
  const client=new Client({name:'billing-test',version:'1.0.0'});
  try{
    await setChannelPolicy(f.pool,f.scope,{expectedRevision:(await channelPolicy(f.pool,f.scope)).revision,channels:{claude:true,web_agent:true}},'billing-test');
    const empty=await billing(f.pool,f.scope);
    assert.equal(empty.plan.code,'starter');assert.equal(empty.usage.requests,0);assert.equal(empty.estimate.total,199000);assert.equal(empty.nextPlan,null);assert.deepEqual(empty.invoices,[]);

    await client.connect(new StreamableHTTPClientTransport(new URL(f.apiOrigin+'/mcp')));
    await client.callTool({name:'search_products',arguments:{query:'tee'}});
    await client.callTool({name:'search_products',arguments:{queries:['jeans','cap']}});
    const policies=await fetch(f.apiOrigin+'/ucp/store-policies',{headers:{'ucp-agent':'profile="https://platform.example/.well-known/ucp"','request-id':randomUUID()}});assert.equal(policies.status,200);
    // A refused request is not billed.
    assert.equal((await fetch(f.apiOrigin+'/ucp/store-policies',{headers:{'ucp-agent':'profile="https://evil.example/.well-known/ucp"','request-id':randomUUID()}})).status,400);
    const order={id:randomUUID(),checkoutId:randomUUID(),revision:1,status:'placed' as const,currency:'VND' as const,total:150000,created_at:new Date().toISOString()};
    await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,order,'claude'));
    await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,{...order,id:randomUUID(),status:'canceled'},'web_agent'));

    const used=await billing(f.pool,f.scope),claude=used.usage.byChannel.find(row=>row.channel==='claude')!,web=used.usage.byChannel.find(row=>row.channel==='web_agent')!;
    // Every MCP HTTP call counts (initialize, the initialized notification, two tool calls); one search call is one search however many queries it has.
    assert.equal(claude.requests,4);assert.equal(claude.searches,2);assert.equal(claude.orders,1);
    assert.equal(web.requests,1);assert.equal(web.searches,0);assert.equal(web.orders,0);
    assert.deepEqual([used.usage.requests,used.usage.searches,used.usage.orders],[5,2,1]);

    const response=await f.apiCall('/admin/billing');assert.equal(response.status,200);assert.deepEqual(response.body,JSON.parse(JSON.stringify(used)));
    assert.equal((await f.apiCall('/admin/billing?period=2026-01')).status,400);
    const put=(body:unknown,proof=f.token)=>fetch(f.apiOrigin+'/admin/billing/plan',{method:'PUT',headers:{authorization:'Bearer '+proof,'content-type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await put({plan:'pro'},f.readToken)).status,403);assert.equal((await put({plan:'pro'},f.foreignToken)).status,403);
    assert.equal((await put({plan:'enterprise'})).status,400);
    const changed=await put({plan:'pro'});assert.equal(changed.status,200);const after=await changed.json() as any;
    assert.equal(after.plan.code,'starter');assert.equal(after.nextPlan.plan.code,'pro');assert.equal(after.nextPlan.from,nextPeriod(used.period));assert.equal(after.estimate.total,199000);

    // Portal: the page shows the plan, usage and estimate; a plan form posts through the middleware.
    const headers={host:'operator.example'},login=await f.portal!.inject({url:'/login',headers}),cookie=String(login.headers['set-cookie']).split(';')[0]!;
    const page=await f.portal!.inject({url:'/billing',headers:{...headers,cookie}});assert.equal(page.statusCode,200);
    assert.match(page.body,/<h1[^>]*>Billing<\/h1>/);assert.match(page.body,/Estimated invoice for/);assert.match(page.body,/199,000 VND/);assert.match(page.body,/Starts next month/);assert.match(page.body,/no payment is taken/);
    assert.match(page.body,/<a href="\/billing" aria-current="page">Billing<\/a>/);for(const secret of [f.token,f.checkoutProof])assert(!page.body.includes(secret));
    const form=(fields:Record<string,string>,csrf=f.csrf)=>f.portal!.inject({method:'POST',url:'/actions/billing-plan',headers:{...headers,cookie,origin:'https://operator.example','content-type':'application/x-www-form-urlencoded'},payload:new URLSearchParams({csrf,...fields}).toString()});
    assert.equal((await form({plan:'free'},'forged')).statusCode,403);assert.equal((await form({plan:'gold'})).statusCode,400);assert.equal((await form({plan:'free',extra:'1'})).statusCode,400);
    const saved=await form({plan:'free'});assert.equal(saved.statusCode,302);assert.equal(saved.headers.location,'/billing#plans');
    assert.equal((await billing(f.pool,f.scope)).nextPlan?.plan.code,'free');
    // Choosing the current plan again withdraws the pending change.
    assert.equal((await form({plan:'starter'})).statusCode,302);assert.equal((await billing(f.pool,f.scope)).nextPlan,null);
    await put({plan:'pro'});

    // The month closes: its invoice is issued once, on the plan it ran on, and the new plan applies to the new month.
    const later=new Date(periodBounds(nextPeriod(used.period)).start.getTime()+86400000);
    const closed=await billing(f.pool,f.scope,{now:later});
    assert.equal(closed.plan.code,'pro');assert.equal(closed.usage.requests,0);assert.equal(closed.invoices.length,1);
    const invoice=closed.invoices[0]!;assert.equal(invoice.period,used.period);assert.equal(invoice.plan.code,'starter');assert.equal(invoice.requests,used.usage.requests);assert.equal(invoice.orders,1);assert.equal(invoice.total,199000);
    await scoped(f.pool,f.scope,db=>db.query("INSERT INTO usage_counters(tenant_id,environment,period,channel,metric,count) VALUES($1,$2,$3,'claude','requests',99999) ON CONFLICT(tenant_id,environment,period,channel,metric) DO UPDATE SET count=excluded.count",[f.scope.tenant,f.scope.environment,used.period]));
    assert.equal((await billing(f.pool,f.scope,{now:later})).invoices[0]!.total,199000);
    // Another retailer sees none of it.
    const foreign={tenant:randomUUID(),environment:'test' as const};
    await assert.rejects(scoped(f.pool,foreign,db=>db.query("INSERT INTO invoices(tenant_id,environment,period,plan,requests,orders,lines,total) VALUES($1,$2,'2026-01','{}',0,0,'[]',0)",[f.scope.tenant,f.scope.environment])),/row-level security/);
  }finally{await client.close();await f.close();}
});

test('with enforcement on, a Free plan past its included requests refuses AI requests and the Overview says why',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example',{billingEnforced:true});
  try{
    await setChannelPolicy(f.pool,f.scope,{expectedRevision:(await channelPolicy(f.pool,f.scope)).revision,channels:{claude:true,web_agent:true}},'billing-enforce');
    const period=periodOf(new Date()),get=()=>fetch(f.apiOrigin+'/ucp/store-policies',{headers:{'ucp-agent':'profile="https://platform.example/.well-known/ucp"','request-id':randomUUID()}});
    await scoped(f.pool,f.scope,async db=>{
      await db.query("INSERT INTO plan_changes(tenant_id,environment,effective_period,plan,actor_hash) VALUES($1,$2,$3,'free',$4)",[f.scope.tenant,f.scope.environment,period,'0'.repeat(64)]);
      await db.query("INSERT INTO usage_counters(tenant_id,environment,period,channel,metric,count) VALUES($1,$2,$3,'web_agent','requests',1999)",[f.scope.tenant,f.scope.environment,period]);
    });
    const warned=await billing(f.pool,f.scope,{enforced:true});assert.deepEqual(billingWarnings(warned),['99% of the included AI requests used this month (1,999 of 2,000).']);
    assert.equal((await get()).status,200);
    const refused=await get();assert.equal(refused.status,402);assert.match(await refused.text(),/quota_exceeded/);
    const full=await billing(f.pool,f.scope,{enforced:true});assert.equal(full.usage.requests,2000);assert.equal(full.estimate.total,0);
    const items=overviewAttention({state:'connected'},undefined,undefined,undefined,full);
    assert.deepEqual(items,[{text:'2,000 of 2,000 included AI requests used this month. New AI requests are refused until next month or a plan upgrade.',href:'/billing',action:'Open billing'}]);
    // Admin reads are not AI requests: billing stays readable and a plan upgrade lifts the refusal from next month.
    assert.equal((await f.apiCall('/admin/billing')).status,200);
  }finally{await f.close();}
});
