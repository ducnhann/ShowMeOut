import {withPreferences} from '../apps/retailer-portal/i18n/preferences.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {portalFixture} from './fixtures/retailer-portal.ts';
import {setChannelPolicy,recordConfirmedOrder} from '../apps/api/retailer-settings.ts';
import {orders} from '../apps/api/retailer-orders.ts';
import {issueGuestSession,guestOwner} from '../apps/api/guest-shopping.ts';
import {prepareOperation,executeOperation} from '../apps/api/operations.ts';
import {retailerOperations} from '../apps/api/retailer.ts';
import {retailerItems} from '../packages/contracts/retailer-fixture.ts';
import {scoped} from '../apps/api/db.ts';
import {approveMapping} from '../apps/api/catalog.ts';
import {defaultMapping} from '../packages/contracts/catalog.ts';
import {portalPage as renderPortalPage} from '../apps/retailer-portal/view.ts';

const order=(created_at:Date,total:number,status:'placed'|'canceled'='placed')=>({id:randomUUID(),checkoutId:randomUUID(),revision:1,status,currency:'VND' as const,total,created_at:created_at.toISOString()});

test('order list is newest first, filtered, windowed, truncated at 100, scoped and private',{timeout:120000},async()=>{
  const f=await portalFixture();
  try{
    const now=new Date('2026-10-15T12:00:00Z'),hours=(n:number)=>new Date(now.getTime()-n*3600000);
    assert.deepEqual((await orders(f.pool,f.scope,{},now)).orders,[]);
    const rows=[[order(hours(1),100),'claude'],[order(hours(2),200,'canceled'),'web_agent'],[order(hours(3),300),null],[order(hours(24*10),400),'claude'],[order(hours(24*40),500),'claude']] as const;
    for(const [value,channel] of rows)await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,value,channel));
    const week=await orders(f.pool,f.scope,{},now);
    assert.equal(week.synthetic,true);assert.equal(week.days,7);assert.equal(week.from,'2026-10-09T00:00:00.000Z');assert.equal(week.truncated,false);
    assert.deepEqual(week.orders.map(row=>row.order_id),[rows[0][0].id,rows[1][0].id,rows[2][0].id]);
    assert.deepEqual(week.orders[0],{order_id:rows[0][0].id,status:'placed',stage:null,amount:100,currency:'VND',placed_at:rows[0][0].created_at,channel:'claude',seller_id:null,seller_name:null});
    assert.equal(week.orders[2]!.channel,'unknown');
    assert.equal((await orders(f.pool,f.scope,{days:'30'},now)).orders.length,4);assert.equal((await orders(f.pool,f.scope,{days:'90'},now)).orders.length,5);
    assert.deepEqual((await orders(f.pool,f.scope,{days:'90',channel:'claude'},now)).orders.map(row=>row.amount),[100,400,500]);
    assert.deepEqual((await orders(f.pool,f.scope,{days:'90',channel:'unknown'},now)).orders.map(row=>row.amount),[300]);
    assert.deepEqual((await orders(f.pool,f.scope,{status:'canceled'},now)).orders.map(row=>row.amount),[200]);
    assert.deepEqual((await orders(f.pool,f.scope,{channel:'web_agent',status:'placed'},now)).orders,[]);
    for(const index of Array.from({length:101},(_,i)=>i))await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,order(hours(5+index/100),1),'claude'));
    const many=await orders(f.pool,f.scope,{},now);assert.equal(many.orders.length,100);assert.equal(many.truncated,true);assert.equal(many.orders[0]!.order_id,rows[0][0].id);
    const foreign={tenant:randomUUID(),environment:'test' as const};await approveMapping(f.pool,foreign,defaultMapping,'orders-foreign');assert.deepEqual((await orders(f.pool,foreign,{days:'90'},now)).orders,[]);
    const response=await f.apiCall('/admin/orders?days=90&channel=claude&status=placed');assert.equal(response.status,200);assert.equal(response.body.synthetic,true);assert.equal(response.body.channel,'claude');assert.equal(response.body.status,'placed');
    const encoded=JSON.stringify(response.body);for(const privateField of ['checkoutId','subject','client_id','buyer','continueUrl','owner_key','input','outcome','shoppingSession'])assert(!encoded.includes(privateField),privateField);
    assert.equal((await f.apiCall('/admin/orders',undefined,f.readToken)).status,200);
    assert.equal((await f.apiCall('/admin/orders',undefined,f.foreignToken)).status,403);
    for(const bad of ['days=8','channel=email','status=pending','days=7&now=2026-01-01','channel='])assert.equal((await f.apiCall('/admin/orders?'+bad)).status,400,bad);
  }finally{await f.close();}
});

test('uncertain checkout requests list only dispatched unresolved checkout creation without buyer data',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');
  try{
    await setChannelPolicy(f.pool,f.scope,{expectedRevision:1,channels:{claude:true,web_agent:true}},'orders-test');
    const issued=await issueGuestSession(f.pool,f.scope,'mcp','127.0.0.1'),owner={...await guestOwner(f.pool,f.scope,'mcp',issued.shoppingSession),channel:'claude' as const},retailer=retailerOperations(f.checkoutOrigin!,f.checkoutProof,true);
    const cartOp=await prepareOperation(f.pool,f.scope,owner,{type:'create_cart',items:[{variantId:retailerItems[0]!.ma_bien_the,quantity:1}]}),cart=(await executeOperation(f.pool,f.scope,owner,cartOp.id,retailer)).outcome!.cart as any;
    const checkoutOp=await prepareOperation(f.pool,f.scope,owner,{type:'create_checkout',cartId:cart.id,expectedRevision:cart.revision});
    assert.deepEqual((await orders(f.pool,f.scope,{})).uncertain,[]);
    const lost={...retailer,execute:async(operation:Parameters<typeof retailer.execute>[0])=>{await retailer.execute(operation);throw new Error('reply_lost');}};
    assert.equal((await executeOperation(f.pool,f.scope,owner,checkoutOp.id,lost)).state,'unknown_outcome');
    const listed=await orders(f.pool,f.scope,{});assert.equal(listed.uncertain.length,1);assert.deepEqual(Object.keys(listed.uncertain[0]!).sort(),['channel','dispatched_at','id','state']);
    assert.equal(listed.uncertain[0]!.id,checkoutOp.id);assert.equal(listed.uncertain[0]!.state,'unknown_outcome');assert.equal(listed.uncertain[0]!.channel,'claude');assert.equal(listed.orders.length,0);
    assert.equal((await orders(f.pool,f.scope,{channel:'web_agent'})).uncertain.length,0);assert.equal((await orders(f.pool,f.scope,{channel:'claude',status:'canceled'})).uncertain.length,1);
    const response=await f.apiCall('/admin/orders');assert.equal(response.status,200);const encoded=JSON.stringify(response.body);
    for(const secret of [issued.shoppingSession,owner.subject,cart.id,'continueUrl','request_hash'])assert(!encoded.includes(secret),secret);
    const login=await f.portal!.inject({url:'/login',headers:{host:'operator.example'}}),cookie=String(login.headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en';
    const page=await f.portal!.inject({url:'/orders?days=7&channel=&status=',headers:{host:'operator.example',cookie}});assert.equal(page.statusCode,200,page.body);
    assert.match(page.body,new RegExp(`<td class="mono">${checkoutOp.id}</td><td>unknown outcome</td><td>Claude / MCP</td>`));
    assert.match(page.body,/Dispatched checkout creation without a known outcome; not an order or payment/);assert.match(page.body,/No ShowMeOut-confirmed orders match/);
    assert(!page.body.includes(issued.shoppingSession));
    const {recoverOperation}=await import('../apps/api/operations.ts');assert.equal((await recoverOperation(f.pool,f.scope,owner,checkoutOp.id,retailer)).state,'succeeded');
    assert.deepEqual((await orders(f.pool,f.scope,{})).uncertain,[]);
  }finally{await f.close();}
});

test('Orders page fetches filtered orders through the middleware and validates the filter',{timeout:120000},async()=>{
  const f=await portalFixture();
  try{
    const placed=order(new Date(Date.now()-60000),150000);await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,placed,'web_agent'));
    const login=await f.portal!.inject({url:'/login',headers:{host:'operator.example'}}),cookie=String(login.headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en',headers={host:'operator.example',cookie};
    const page=await f.portal!.inject({url:'/orders',headers});assert.equal(page.statusCode,200,page.body);
    assert.match(page.body,/<h1[^>]*>Orders<\/h1>/);assert.match(page.body,/ShowMeOut collects no payment/);assert.match(page.body,/aria-current="page">Orders</);
    assert.match(page.body,new RegExp(`<td class="mono">${placed.id}</td><td>Placed</td><td>150,000 VND</td>`));assert.match(page.body,/Web agent \/ UCP/);
    assert.match(page.body,/No uncertain checkout requests in this window\./);assert(!page.body.includes('View at retailer'));
    assert(f.wireReads.some(read=>read.route==='/admin/orders'));
    const filtered=await f.portal!.inject({url:'/orders?days=30&channel=claude&status=placed',headers});assert.equal(filtered.statusCode,200);
    assert(!filtered.body.includes(placed.id));assert.match(filtered.body,/No ShowMeOut-confirmed orders match/);
    assert.match(filtered.body,/<option value="30" selected>/);assert.match(filtered.body,/<option value="claude" selected>/);assert.match(filtered.body,/<option value="placed" selected>/);
    for(const bad of ['days=8','channel=email','status=paid','extra=1'])assert.equal((await f.portal!.inject({url:'/orders?'+bad,headers})).statusCode,400,bad);
    assert.equal((await f.portal!.inject({url:'/?channel=claude',headers})).statusCode,400);
  }finally{await f.close();}
});

test('Orders view shows formatted rows, truncation and empty states',()=>{
  const base={synthetic:true as const,days:7 as const,channel:null,status:null,seller:null,sellers:[],failedCheckouts:[],from:'2026-10-09T00:00:00.000Z',to:'2026-10-15T12:00:00.000Z',truncated:false,uncertainTruncated:false};
  const empty=portalPage('/orders',undefined,{},{state:'connected',fields:[]},undefined,[],undefined,undefined,undefined,undefined,undefined,{...base,orders:[],uncertain:[]});
  assert.match(empty,/No ShowMeOut-confirmed orders match/);assert.match(empty,/No uncertain checkout requests in this window\./);assert.match(empty,/Orders recorded before shops were saved show an unknown shop/);
  const id=randomUUID(),full=portalPage('/orders',undefined,{},{state:'connected',fields:[]},undefined,[],undefined,undefined,undefined,undefined,undefined,{...base,truncated:true,orders:[{order_id:id,status:'canceled',stage:null,amount:1234567,currency:'VND',placed_at:'2026-10-15T11:59:00.000Z',channel:'unknown',seller_id:null,seller_name:null}],uncertain:[]});
  assert.ok(full.includes(`<td class="mono">${id}</td><td>Canceled</td><td>1,234,567 VND</td><td>15/10/2026, 18:59 UTC+7</td><td>Unknown provenance</td><td>Unknown shop</td>`));assert.match(full,/Showing the newest 1 orders/);
  assert.match(portalPage('/orders',undefined,{},{state:'connected',fields:[]}),/Order tracking is unavailable/);
});

test('each confirmed order keeps its shop: orders filter by shop and sales add up per shop',{timeout:120000},async()=>{
  const f=await portalFixture();
  try{
    // Real clock: the portal page below filters the last 30 days by its own clock, so a fixed date would age out of the window.
    const now=new Date(),hours=(n:number)=>new Date(now.getTime()-n*3600000);
    const street={id:'street-style',name:'Street Style Shop'},depot={id:'depot-24h',name:'Fashion Depot 24h'};
    const rows=[[order(hours(1),100),street],[order(hours(2),200),depot],[order(hours(3),300),street],[order(hours(4),400),undefined]] as const;
    for(const [value,seller] of rows)await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,value,'claude',seller));
    // A later status update without a shop keeps the shop already saved.
    await scoped(f.pool,f.scope,db=>recordConfirmedOrder(db,f.scope,{...rows[0][0],status:'canceled'},'claude'));
    const all=await orders(f.pool,f.scope,{},now);
    assert.deepEqual(all.orders.map(row=>[row.amount,row.seller_id,row.seller_name]),[[100,'street-style','Street Style Shop'],[200,'depot-24h','Fashion Depot 24h'],[300,'street-style','Street Style Shop'],[400,null,null]]);
    assert.deepEqual(all.sellers,[depot,street]);
    assert.deepEqual((await orders(f.pool,f.scope,{seller:'street-style'},now)).orders.map(row=>row.amount),[100,300]);
    assert.deepEqual((await orders(f.pool,f.scope,{seller:'unknown'},now)).orders.map(row=>row.amount),[400]);
    const {sales}=await import('../apps/api/retailer-settings.ts');
    assert.deepEqual((await sales(f.pool,f.scope,7,now)).bySeller,[{sellerId:null,sellerName:null,orderCount:1,orderAmountMinor:400},{sellerId:'street-style',sellerName:'Street Style Shop',orderCount:1,orderAmountMinor:300},{sellerId:'depot-24h',sellerName:'Fashion Depot 24h',orderCount:1,orderAmountMinor:200}]);
    for(const bad of ['seller=Street','seller=../x'])assert.equal((await f.apiCall('/admin/orders?'+bad)).status,400,bad);
    const login=await f.portal!.inject({url:'/login',headers:{host:'operator.example'}}),cookie=String(login.headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en',headers={host:'operator.example',cookie};
    const page=await f.portal!.inject({url:'/orders?days=30&seller=street-style',headers});assert.equal(page.statusCode,200,page.body);
    assert.match(page.body,/<option value="street-style" selected>Street Style Shop<\/option>/);assert.match(page.body,/<td>Street Style Shop<\/td><\/tr>/);assert(!page.body.includes(rows[1][0].id));
    const overview=await f.portal!.inject({url:'/',headers});assert.match(overview.body,/<caption>Orders by shop<\/caption>/);
  }finally{await f.close();}
});

test('failed checkouts are counted by confirmed reason and channel, explained on the Orders page and flagged on Overview',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');
  try{
    await setChannelPolicy(f.pool,f.scope,{expectedRevision:1,channels:{claude:true,web_agent:true}},'failed-test');
    const issued=await issueGuestSession(f.pool,f.scope,'mcp','127.0.0.1'),owner={...await guestOwner(f.pool,f.scope,'mcp',issued.shoppingSession),channel:'claude' as const},retailer=retailerOperations(f.checkoutOrigin!,f.checkoutProof,true);
    const cartOp=await prepareOperation(f.pool,f.scope,owner,{type:'create_cart',items:[{variantId:retailerItems[0]!.ma_bien_the,quantity:1}]}),cart=(await executeOperation(f.pool,f.scope,owner,cartOp.id,retailer)).outcome!.cart as any;
    assert.deepEqual((await orders(f.pool,f.scope,{})).failedCheckouts,[]);
    for(const revision of [cart.revision+5,cart.revision+6]){
      const op=await prepareOperation(f.pool,f.scope,owner,{type:'create_checkout',cartId:cart.id,expectedRevision:revision});
      assert.equal((await executeOperation(f.pool,f.scope,owner,op.id,retailer)).state,'failed_confirmed');
    }
    // One report time for every read below, a second ahead: the failure time is the database's clock and the window end is this
    // process's, so a read right after the failure must not depend on the two clocks agreeing to the millisecond.
    const at=new Date(Date.now()+1000),listed=await orders(f.pool,f.scope,{},at);
    assert.equal(listed.failedCheckouts.length,1);assert.deepEqual(Object.keys(listed.failedCheckouts[0]!).sort(),['channel','count','error','last_at']);
    assert.equal(listed.failedCheckouts[0]!.error,'revision_conflict');assert.equal(listed.failedCheckouts[0]!.channel,'claude');assert.equal(listed.failedCheckouts[0]!.count,2);
    assert.deepEqual((await orders(f.pool,f.scope,{channel:'web_agent'},at)).failedCheckouts,[]);
    const {sales}=await import('../apps/api/retailer-settings.ts');assert.equal((await sales(f.pool,f.scope,7,at)).failedCheckoutCount,2);
    // The report outlives the guest's own shopping data, which is deleted once the guest is idle.
    await scoped(f.pool,f.scope,async db=>{await db.query("UPDATE guest_sessions SET expires_at=now()-interval '1 minute'");const {purgeIdleGuests}=await import('../apps/api/guest-shopping.ts');await purgeIdleGuests(db);});
    assert.equal((await scoped(f.pool,f.scope,db=>db.query("SELECT count(*)::int AS n FROM operation_intents WHERE kind='create_checkout'"))).rows[0].n,0);
    assert.equal((await orders(f.pool,f.scope,{},at)).failedCheckouts[0]!.count,2);
    const response=await f.apiCall('/admin/orders');const encoded=JSON.stringify(response.body);
    for(const secret of [issued.shoppingSession,owner.subject,cart.id])assert(!encoded.includes(secret),secret);
    const login=await f.portal!.inject({url:'/login',headers:{host:'operator.example'}}),cookie=String(login.headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en',headers={host:'operator.example',cookie};
    const page=await f.portal!.inject({url:'/orders',headers});assert.equal(page.statusCode,200,page.body);
    assert.match(page.body,/2 checkouts were refused in this window/);
    assert.match(page.body,/<td class="mono">revision_conflict<\/td><td>The cart changed in another tab or request before checkout\.<\/td><td>Claude \/ MCP<\/td><td>2<\/td>/);
    const overview=await f.portal!.inject({url:'/',headers});assert.match(overview.body,/2 failed checkouts in the last 7 days\. <a href="\/orders">View reasons/);
  }finally{await f.close();}
});

function portalPage(...args:Parameters<typeof renderPortalPage>){return withPreferences('__Host-portal-language=en',()=>renderPortalPage(...args))}
