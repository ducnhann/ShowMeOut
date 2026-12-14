import test from 'node:test';
import assert from 'node:assert/strict';
import {portalFixture} from './fixtures/retailer-portal.ts';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setTimeout} from 'node:timers/promises';
import {database,scoped} from '../apps/api/db.ts';
import {activate,approveMapping,searchCatalog,getCatalogItem,listCatalogItems} from '../apps/api/catalog.ts';
import {defaultMapping} from '../packages/contracts/catalog.ts';
import {retailerItems} from '../packages/contracts/retailer-fixture.ts';
import {channelPolicy,setChannelPolicy} from '../apps/api/retailer-settings.ts';
import {issueGuestSession,guestOwner,shoppingLock,guestToken} from '../apps/api/guest-shopping.ts';
import {prepareOperation,executeOperation,recoverOperation,readCart} from '../apps/api/operations.ts';
import {retailerOperations} from '../apps/api/retailer.ts';

const optIn=async(f:Awaited<ReturnType<typeof portalFixture>>,claude=true,web_agent=true)=>setChannelPolicy(f.pool,f.scope,{expectedRevision:(await channelPolicy(f.pool,f.scope)).revision,channels:{claude,web_agent}},'channel-test');
async function catalog(f:Awaited<ReturnType<typeof portalFixture>>){const mapping=await approveMapping(f.pool,f.scope,defaultMapping,'channel-test');await activate(f.pool,f.scope,mapping,0,{family:'live',observedAt:new Date().toISOString(),revision:1,items:retailerItems,complete:true,total:retailerItems.length});return(await searchCatalog(f.pool,f.scope,''))[0]!;}

test('new scopes start disabled and protected channel writes use an expected revision',{timeout:120000},async()=>{
  const f=await portalFixture();
  try{
    const first=await f.apiCall('/admin/channels');assert.equal(first.status,200);assert.deepEqual(first.body,{revision:1,channels:{claude:false,web_agent:false}});
    const address=f.api!.server.address();assert(address&&typeof address!=='string');
    const save=()=>fetch('http://127.0.0.1:'+address.port+'/admin/channels',{method:'PUT',headers:{authorization:'Bearer '+f.token,'content-type':'application/json'},body:JSON.stringify({expectedRevision:1,channels:{claude:true,web_agent:true}})});
    assert.equal((await save()).status,200);assert.equal((await save()).status,409);
    assert.deepEqual((await f.apiCall('/admin/channels')).body.channels,{claude:true,web_agent:true});
    const login=await f.portal!.inject({url:'/login',headers:{host:'operator.example'}}),cookie=String(login.headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en';
    const form={method:'POST' as const,url:'/actions/channels',headers:{host:'operator.example',cookie,origin:'https://operator.example','content-type':'application/x-www-form-urlencoded'},payload:'csrf='+f.csrf+'&expectedRevision=2&web_agent=on'};
    assert.equal((await f.portal!.inject({...form,payload:form.payload.replace(f.csrf,'forged')})).statusCode,403);
    assert.equal((await f.portal!.inject({...form,headers:{...form.headers,origin:'https://foreign.example'}})).statusCode,403);
    assert.equal((await f.portal!.inject(form)).statusCode,302);assert.equal((await f.portal!.inject(form)).statusCode,409);
    assert.deepEqual((await f.apiCall('/admin/channels')).body.channels,{claude:false,web_agent:true});
    const page=await f.portal!.inject({url:'/channels',headers:{host:'operator.example',cookie}});assert.equal(page.statusCode,200);assert.match(page.body,/Revision 3/);assert.match(page.body,/disabled>Other AI platforms/);
  }finally{await f.close();}
});

test('actual MCP/UCP routes enforce trusted channel across discovery, mutations, owned reads and re-enable',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');const client=new Client({name:'r4-controls',version:'1'});
  try{
    const variant=await catalog(f);await client.connect(new StreamableHTTPClientTransport(new URL(f.apiOrigin+'/mcp')));
    const tool=async(name:string,args:Record<string,unknown>={})=>{const result=await client.callTool({name,arguments:args});return {error:!!result.isError,text:(result.content as {text:string}[])[0]!.text};};
    const request=async(path:string,body?:unknown,extra:Record<string,string>={},method=body===undefined?'GET':'POST')=>{
      const response=await fetch(f.apiOrigin+'/ucp'+path,{method,headers:{'content-type':'application/json','ucp-agent':'profile="https://platform.example/.well-known/ucp"','request-id':randomUUID(),'idempotency-key':randomUUID(),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});return{status:response.status,etag:response.headers.get('etag'),body:await response.json() as any};};
    for(const args of [{query:''},{queries:['shirt','tee']}]){const result=await tool('search_products',args);assert(!result.error);assert.match(result.text,/channel_disabled/);}
    for(const id of [variant.id,randomUUID()])assert.match((await tool('get_product',{id})).text,/channel_disabled/);
    for(const [path,body] of [['search',{query:'tee'}],['lookup',{ids:[variant.id,variant.productId,randomUUID()]}],['product',{id:variant.id}]] as const){const result=await request('/catalog/'+path,body,{'x-channel':'claude'});assert.equal(result.status,path==='search'?200:403,JSON.stringify(result));assert.match(JSON.stringify(result.body),/channel_disabled/);assert(!JSON.stringify(result.body).includes(variant.title));}
    await optIn(f,true,false);
    const session=JSON.parse((await tool('start_shopping_session')).text).shoppingSession;
    assert.equal((await tool('search_products',{query:'',shoppingSession:session})).error,false);
    const prepare=await tool('prepare_mutation',{shoppingSession:session,type:'create_cart',items:[{variantId:variant.id,quantity:1}]});assert.equal(prepare.error,false,prepare.text);
    const operation=JSON.parse(prepare.text),created=await tool('execute_mutation',{shoppingSession:session,id:operation.id});assert.equal(created.error,false,created.text);const cart=JSON.parse(created.text).outcome.cart;
    const proof=guestToken(),ucpSession=await request('/shopping-sessions',{}, {'x-shopping-session':proof});
    assert.equal(ucpSession.status,200,JSON.stringify(ucpSession));assert.equal(typeof proof,'string');
    const ucpHeaders={'x-shopping-session':proof,'x-channel':'claude'};
    assert.equal((await request('/carts',{line_items:[{item:{id:variant.id},quantity:1}]},ucpHeaders)).status,403);
    await optIn(f,false,true);
    assert.match((await tool('search_products',{query:''})).text,/channel_disabled/);
    assert.equal((await tool('get_cart',{shoppingSession:session,id:cart.id})).error,false);
    for(const body of [
      {type:'create_cart',items:[{variantId:variant.id,quantity:1}]},
      {type:'replace_cart',cartId:cart.id,expectedRevision:cart.revision,items:[{variantId:variant.id,quantity:2}]},
      {type:'set_vouchers',cartId:cart.id,expectedRevision:cart.revision,codes:[]},
      {type:'create_checkout',cartId:cart.id,expectedRevision:cart.revision},
    ])assert.match((await tool('prepare_mutation',{shoppingSession:session,...body})).text,/channel_disabled/);
    const forged=await tool('prepare_mutation',{shoppingSession:session,type:'create_checkout',cartId:cart.id,expectedRevision:cart.revision,channel:'web_agent'});assert(forged.error);
    const canceled=await tool('prepare_mutation',{shoppingSession:session,type:'cancel_cart',cartId:cart.id,expectedRevision:cart.revision});assert.equal(canceled.error,false,canceled.text);
    assert.equal((await tool('execute_mutation',{shoppingSession:session,id:JSON.parse(canceled.text).id})).error,false);
    const ucpCart=await request('/carts',{line_items:[{item:{id:variant.id},quantity:1}]},ucpHeaders);assert.equal(ucpCart.status,201,JSON.stringify(ucpCart));
    await optIn(f,false,false);
    const owned=await request('/carts/'+ucpCart.body.id,undefined,ucpHeaders);assert.equal(owned.status,200);assert.equal(owned.body.line_items[0].item.id,variant.id);
    assert.equal((await request('/checkout-sessions',{cart_id:ucpCart.body.id,line_items:[]},{...ucpHeaders,'if-match':ucpCart.etag!})).status,403);
    assert.equal((await request('/carts/'+ucpCart.body.id,{line_items:[{item:{id:variant.id},quantity:2}]},{...ucpHeaders,'if-match':'"1"'},'PUT')).status,403);
    await optIn(f);assert.equal((await tool('get_product',{id:variant.id})).error,false);assert.equal((await request('/catalog/lookup',{ids:[variant.id]})).body.products.length,1);
    const provenance=await scoped(f.pool,f.scope,db=>db.query("SELECT DISTINCT channel FROM operation_intents WHERE dispatched_at IS NOT NULL AND kind='create_cart' ORDER BY channel"));assert.deepEqual(provenance.rows,[{channel:'claude'},{channel:'web_agent'}]);
  }finally{await client.close();await f.close();}
});

test('disable commits before queued dispatch admission; prior unknown dispatch recovers without a new execute',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');
  try{
    await optIn(f);const session=await issueGuestSession(f.pool,f.scope,'mcp','127.0.0.1'),owner={...await guestOwner(f.pool,f.scope,'mcp',session.shoppingSession),channel:'claude' as const};
    const retailer=retailerOperations(f.checkoutOrigin!,f.checkoutProof,true),intent={type:'create_cart' as const,items:[{variantId:retailerItems[0]!.ma_bien_the,quantity:1}]};
    const prepared=await prepareOperation(f.pool,f.scope,owner,intent);let dispatches=0;
    const counted={...retailer,execute:async(operation:Parameters<typeof retailer.execute>[0])=>{dispatches++;return retailer.execute(operation);}};
    const barrier=await f.pool.connect();let saving:Promise<unknown>|undefined,executing:Promise<PromiseSettledResult<unknown>[]>|undefined;
    const waitFor=async(count:number)=>{for(let n=0;n<200;n++){const waiting=await barrier.query("SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory' AND NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database())");if(waiting.rows[0].n>=count)return;await setTimeout(10);}throw new Error('lock overlap not observed');};
    try{await barrier.query('BEGIN');await shoppingLock(barrier,f.scope);saving=optIn(f,false,false);await waitFor(1);executing=Promise.allSettled([executeOperation(f.pool,f.scope,owner,prepared.id,counted)]);await waitFor(2);await barrier.query('COMMIT');await saving;const [result]=await executing;assert.equal(result!.status,'rejected');if(result!.status==='rejected')assert.match(String(result!.reason),/channel_disabled/);}
    finally{await barrier.query('ROLLBACK');barrier.release();await saving;await executing;}
    assert.equal(dispatches,0);await assert.rejects(recoverOperation(f.pool,f.scope,owner,prepared.id,counted),/channel_disabled/);
    assert.equal((await scoped(f.pool,f.scope,db=>db.query('SELECT dispatched_at FROM operation_intents WHERE id=$1',[prepared.id]))).rows[0].dispatched_at,null);
    await optIn(f);const lost={...counted,execute:async(operation:Parameters<typeof retailer.execute>[0])=>{await counted.execute(operation);throw new Error('lost_reply');}};
    assert.equal((await executeOperation(f.pool,f.scope,owner,prepared.id,lost)).state,'unknown_outcome');await optIn(f,false,false);
    const recovered=await recoverOperation(f.pool,f.scope,owner,prepared.id,counted);assert.equal(recovered.state,'succeeded');assert.equal(dispatches,1);const cart=(recovered.outcome as any).cart;assert.equal((await readCart(f.pool,f.scope,owner,cart.id,retailer)).id,cart.id);
    await assert.rejects(prepareOperation(f.pool,f.scope,{...owner,channel:undefined},intent),/channel_disabled/);
  }finally{await f.close();}
});

test('007 is idempotent, preserves migrated baseline, defaults future scopes off and forces scoped RLS',{timeout:120000},async()=>{
  const f=await portalFixture(),url=new URL(f.pg.adminUrl);url.pathname='/showmeout';const admin=database(url.href);
  try{
    await admin.query('DELETE FROM retailer_settings WHERE tenant_id=$1 AND environment=$2',[f.scope.tenant,f.scope.environment]);
    const migration=await readFile(new URL('../migrations/007-retailer-settings.sql',import.meta.url),'utf8');await admin.query(migration);
    assert.deepEqual((await channelPolicy(f.pool,f.scope)).channels,{claude:true,web_agent:true});
    const foreign={tenant:randomUUID(),environment:'test' as const};await approveMapping(f.pool,foreign,defaultMapping,'new-scope');await admin.query(migration);
    assert.deepEqual((await channelPolicy(f.pool,foreign)).channels,{claude:false,web_agent:false});
    await optIn(f,false,true);assert.deepEqual((await channelPolicy(f.pool,foreign)).channels,{claude:false,web_agent:false});
    assert.equal((await scoped(f.pool,foreign,db=>db.query('UPDATE retailer_settings SET claude=true WHERE tenant_id=$1',[f.scope.tenant]))).rowCount,0);
    await assert.rejects(scoped(f.pool,foreign,db=>db.query('INSERT INTO retailer_setting_events(tenant_id,environment,revision,claude,web_agent,actor_hash) VALUES($1,$2,1,true,true,$3)',[f.scope.tenant,f.scope.environment,'forged'])),/row-level security/);
    const flags=await admin.query("SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname=ANY($1::text[])",[['retailer_settings','retailer_setting_events','retailer_order_summaries']]);assert.equal(flags.rowCount,3);assert(flags.rows.every(row=>row.relrowsecurity&&row.relforcerowsecurity));
    for(const token of [f.foreignToken,f.readToken]){const response=await fetch(f.apiOrigin+'/admin/channels',{method:'PUT',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({expectedRevision:3,channels:{claude:true,web_agent:true}})});assert.equal(response.status,403);}
    for(const channel of ['claude','web_agent'] as const){assert.deepEqual(await searchCatalog(f.pool,foreign,'',10,channel).catch(error=>error.code),'channel_disabled');await assert.rejects(getCatalogItem(f.pool,foreign,randomUUID(),channel),/channel_disabled/);await assert.rejects(listCatalogItems(f.pool,foreign,channel),/channel_disabled/);}
  }finally{await admin.end();await f.close();}
});

test('the super admin reads and saves the AI channels from the platform workspace',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example',undefined,{superAdminSubjects:['operator']});
  try{
    const login=await f.portal!.inject({url:'/login',headers:{host:'operator.example'}}),cookie=String(login.headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en';
    // The retailer page still sends the super admin to the platform; the platform has its own AI channels tab.
    assert.equal((await f.portal!.inject({url:'/channels',headers:{host:'operator.example',cookie}})).headers.location,'/platform');
    const page=await f.portal!.inject({url:'/platform/channels',headers:{host:'operator.example',cookie}});assert.equal(page.statusCode,200);
    assert.match(page.body,/<h1>AI channels<\/h1>/);assert.match(page.body,/Claude \/ MCP/);assert.match(page.body,/Web agent \/ UCP/);assert.match(page.body,/data-channel-status="web_agent"/);
    assert.match(page.body,/<a href="\/platform\/channels" aria-current="page">AI channels<\/a>/);assert.match(page.body,/<button>Save channels<\/button>/);
    const revision=(await f.apiCall('/admin/channels')).body.revision;
    const save=await f.portal!.inject({method:'POST',url:'/actions/channels',headers:{host:'operator.example',cookie,origin:'https://operator.example','content-type':'application/x-www-form-urlencoded'},payload:`csrf=${f.csrf}&expectedRevision=${revision}&returnTo=%2Fplatform%2Fchannels&claude=on&web_agent=on`});
    assert.equal(save.statusCode,302);assert.equal(save.headers.location,'/platform/channels#channel-settings');
    assert.deepEqual((await f.apiCall('/admin/channels')).body.channels,{claude:true,web_agent:true});
    // Other retailer actions stay the retailer's.
    const checkout=await f.portal!.inject({method:'POST',url:'/actions/checkout-policy',headers:{host:'operator.example',cookie,origin:'https://operator.example','content-type':'application/x-www-form-urlencoded'},payload:`csrf=${f.csrf}`});
    assert.equal(checkout.headers.location,'/platform');
  }finally{await f.close();}
});

test('only catalog scopes narrow a session: openid/profile/email alone is identity, and a read-only session reads imports',{timeout:120000},async()=>{
  const f=await portalFixture();
  try{
    // Auth0 puts openid profile email in the scope of an account that has no role; that used to refuse every page.
    const identity=await f.issue('operator',['openid','profile','email']);
    for(const path of ['/admin/access','/admin/channels','/admin/imports','/admin/source'])assert.equal((await f.apiCall(path,undefined,identity)).status,200,path);
    for(const path of ['/admin/imports','/admin/commerce-controls'])assert.equal((await f.apiCall(path,undefined,f.readToken)).status,200,path);
    const address=f.api!.server.address();assert(address&&typeof address!=='string');
    const put=await fetch('http://127.0.0.1:'+address.port+'/admin/channels',{method:'PUT',headers:{authorization:'Bearer '+f.readToken,'content-type':'application/json'},body:JSON.stringify({expectedRevision:1,channels:{claude:true,web_agent:true}})});
    assert.equal(put.status,403);assert.equal((await put.json()).error,'insufficient_scope');
  }finally{await f.close();}
});
