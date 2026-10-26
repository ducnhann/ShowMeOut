import test from 'node:test';
import assert from 'node:assert/strict';
import {portalFixture} from './fixtures/retailer-portal.ts';
import {channelPolicy,setChannelPolicy,sales} from '../apps/api/retailer-settings.ts';
import {issueGuestSession,guestOwner} from '../apps/api/guest-shopping.ts';
import {prepareOperation,executeOperation,syncCheckout} from '../apps/api/operations.ts';
import {retailerOperations} from '../apps/api/retailer.ts';
import {retailerItems} from '../packages/contracts/retailer-fixture.ts';
import {hiddenField,syntheticRecipient} from './fixtures/checkout-policy.ts';
import {randomUUID} from 'node:crypto';
import {scoped} from '../apps/api/db.ts';
import {recordConfirmedOrder} from '../apps/api/retailer-settings.ts';
import {approveMapping} from '../apps/api/catalog.ts';
import {defaultMapping} from '../packages/contracts/catalog.ts';

test('authoritative checkout sync counts a confirmed unpaid retailer order exactly once',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');
  try{
    const policy=await channelPolicy(f.pool,f.scope);await setChannelPolicy(f.pool,f.scope,{expectedRevision:policy.revision,channels:{claude:true,web_agent:true}},'metrics-fixture');
    const issued=await issueGuestSession(f.pool,f.scope,'mcp','127.0.0.1'),owner={...await guestOwner(f.pool,f.scope,'mcp',issued.shoppingSession),channel:'claude' as const};
    const retailer=retailerOperations(f.checkoutOrigin!,f.checkoutProof,true);
    const cartOp=await prepareOperation(f.pool,f.scope,owner,{type:'create_cart',items:[{variantId:retailerItems[0]!.ma_bien_the,quantity:1}]}),cartResult=await executeOperation(f.pool,f.scope,owner,cartOp.id,retailer),cart=(cartResult.outcome as any).cart;
    const checkoutOp=await prepareOperation(f.pool,f.scope,owner,{type:'create_checkout',cartId:cart.id,expectedRevision:cart.revision}),result=await executeOperation(f.pool,f.scope,owner,checkoutOp.id,retailer),checkout=(result.outcome as any).checkout;
    assert.equal((await sales(f.pool,f.scope,7)).orderCount,0);
    const url=new URL(checkout.continueUrl),begin=await f.checkoutRetailer!.inject({url:url.pathname+url.search});
    const bound=await f.checkoutRetailer!.inject({method:'POST',url:'/checkout/guest',headers:{cookie:String(begin.headers['set-cookie']).split(';')[0]!},payload:{token:url.searchParams.get('token'),csrf:hiddenField(begin.body,'csrf'),...syntheticRecipient}});assert.equal(bound.statusCode,303);
    const cookie=String(bound.headers['set-cookie']).split(';')[0]!,review=await f.checkoutRetailer!.inject({url:'/checkout/'+checkout.id,headers:{cookie}});
    const placed=await f.checkoutRetailer!.inject({method:'POST',url:'/checkout/'+checkout.id+'/confirm',headers:{cookie},payload:{csrf:hiddenField(review.body,'csrf')}});assert.equal(placed.statusCode,303);
    const confirmed=await syncCheckout(f.pool,f.scope,owner,checkout.id,retailer);await syncCheckout(f.pool,f.scope,owner,checkout.id,retailer);
    const metrics=await sales(f.pool,f.scope,7);assert.equal(metrics.orderCount,1);assert.equal(metrics.orderAmountMinor,confirmed.order!.total);assert.equal(metrics.pendingCount,0);assert.equal(metrics.byChannel.find(row=>row.channel==='claude')!.orderCount,1);
    // The order keeps the shop the retailer named on the checkout.
    assert(checkout.seller?.id);assert.deepEqual(metrics.bySeller,[{sellerId:checkout.seller.id,sellerName:checkout.seller.name,orderCount:1,orderAmountMinor:confirmed.order!.total}]);
  }finally{await f.close();}
});

test('UTC windows use retailer timestamps, unknown provenance stays explicit, summaries are scoped and private',{timeout:120000},async()=>{
  const f=await portalFixture();
  try{
    const now=new Date('2026-10-15T00:30:00Z'),at=(date:string)=>new Date(date).toISOString();
    assert.equal((await sales(f.pool,f.scope,7,now)).orderCount,0);
    const dates=['2026-07-17T00:00:00Z','2026-07-18T00:00:00Z','2026-09-15T23:59:59Z','2026-09-16T00:00:00Z','2026-10-08T23:59:59Z','2026-10-09T00:00:00Z','2026-10-15T00:29:59Z','2026-10-15T00:30:01Z'];
    const orders=dates.map((created_at,index)=>({id:randomUUID(),checkoutId:randomUUID(),revision:1,status:'placed' as const,currency:'VND' as const,total:100+index,created_at:at(created_at)}));
    for(const [index,order] of orders.entries())await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,order,index===5?null:'claude'));
    // A later poll cannot move an old retailer-created order into the current window.
    await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,orders[0],null));
    for(const [days,count] of [[7,2],[30,4],[90,6]] as const){const result=await sales(f.pool,f.scope,days,now);assert.equal(result.orderCount,count);assert.equal(result.byDay.length,days);assert.equal(result.orderAmountMinor,days===7?211:days===30?418:621);assert.equal(result.byChannel.find(row=>row.channel==='unknown')!.orderCount,1);}
    const seven=await sales(f.pool,f.scope,7,now);assert.equal(seven.from,'2026-10-09T00:00:00.000Z');assert.equal(seven.byDay[0]!.orderCount,1);
    const foreign={tenant:randomUUID(),environment:'test' as const};await approveMapping(f.pool,foreign,defaultMapping,'metrics-foreign');assert.equal((await sales(f.pool,foreign,90,now)).orderCount,0);
    await assert.rejects(scoped(f.pool,foreign,db=>db.query("INSERT INTO retailer_order_summaries(tenant_id,environment,order_id,status,currency,amount,placed_at) VALUES($1,$2,$3,'placed','VND',999,now())",[f.scope.tenant,f.scope.environment,randomUUID()])),/row-level security/);
    await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,{...orders[5],status:'canceled'},'web_agent'));assert.equal((await sales(f.pool,f.scope,7,now)).orderCount,1);
    const response=await f.apiCall('/admin/sales?days=7');assert.equal(response.status,200);const encoded=JSON.stringify(response.body);for(const privateField of ['checkoutId','order_id','subject','buyer','continueUrl','owner_key'])assert(!encoded.includes(privateField));
    assert.equal((await f.apiCall('/admin/sales?days=8')).status,400);assert.equal((await f.apiCall('/admin/sales?days=7&now=2026-01-01')).status,400);
    await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,{...orders[6],id:randomUUID(),total:Number.MAX_SAFE_INTEGER},null));await assert.rejects(sales(f.pool,f.scope,7,now),/sales_amount_out_of_range/);
  }finally{await f.close();}
});

test('uncertain requests count only unresolved dispatched checkout creation by original dispatch time',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');
  try{
    await setChannelPolicy(f.pool,f.scope,{expectedRevision:1,channels:{claude:true,web_agent:true}},'pending-test');
    const issued=await issueGuestSession(f.pool,f.scope,'mcp','127.0.0.1'),owner={...await guestOwner(f.pool,f.scope,'mcp',issued.shoppingSession),channel:'claude' as const},retailer=retailerOperations(f.checkoutOrigin!,f.checkoutProof,true);
    const cartOp=await prepareOperation(f.pool,f.scope,owner,{type:'create_cart',items:[{variantId:retailerItems[0]!.ma_bien_the,quantity:1}]}),cart=(await executeOperation(f.pool,f.scope,owner,cartOp.id,retailer)).outcome!.cart as any;
    const checkoutOp=await prepareOperation(f.pool,f.scope,owner,{type:'create_checkout',cartId:cart.id,expectedRevision:cart.revision});assert.equal((await sales(f.pool,f.scope,7)).pendingCount,0);
    const lost={...retailer,execute:async(operation:Parameters<typeof retailer.execute>[0])=>{await retailer.execute(operation);throw new Error('reply_lost');}};
    assert.equal((await executeOperation(f.pool,f.scope,owner,checkoutOp.id,lost)).state,'unknown_outcome');assert.equal((await sales(f.pool,f.scope,7)).pendingCount,1);assert.equal((await sales(f.pool,f.scope,7)).orderCount,0);
    const original=(await scoped(f.pool,f.scope,db=>db.query('SELECT dispatched_at,channel FROM operation_intents WHERE id=$1',[checkoutOp.id]))).rows[0];assert.equal(original.channel,'claude');assert(original.dispatched_at);
    await scoped(f.pool,f.scope,db=>db.query("UPDATE operation_intents SET dispatched_at=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'-interval '7 days' WHERE id=$1",[checkoutOp.id]));assert.equal((await sales(f.pool,f.scope,7)).pendingCount,0);assert.equal((await sales(f.pool,f.scope,30)).pendingCount,1);
    await setChannelPolicy(f.pool,f.scope,{expectedRevision:2,channels:{claude:false,web_agent:false}},'pending-disable');
    const {recoverOperation}=await import('../apps/api/operations.ts');assert.equal((await recoverOperation(f.pool,f.scope,owner,checkoutOp.id,retailer)).state,'succeeded');assert.equal((await sales(f.pool,f.scope,30)).pendingCount,0);assert.equal((await sales(f.pool,f.scope,30)).orderCount,0);
  }finally{await f.close();}
});
