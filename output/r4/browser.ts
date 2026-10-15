// Reproduce: pnpm exec tsx output/r4/browser.ts (local Edge and ignored TLS fixture required).
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {request} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {randomUUID} from 'node:crypto';
import {portalFixture} from '../../tests/fixtures/retailer-portal.ts';
import {syntheticRecipient} from '../../tests/fixtures/checkout-policy.ts';
import {availablePort} from '../../scripts/local-postgres.ts';
import {approveMapping,activate,searchCatalog} from '../../apps/api/catalog.ts';
import {defaultMapping} from '../../packages/contracts/catalog.ts';
import {retailerItems} from '../../packages/contracts/retailer-fixture.ts';
import {scoped} from '../../apps/api/db.ts';
import {guestToken} from '../../apps/api/guest-shopping.ts';
const {chromium}=await import('file:///C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const operatorPort=await availablePort(),retailerPort=await availablePort(),operatorOrigin='https://localhost:'+operatorPort,retailerOrigin='https://localhost:'+retailerPort;
const f=await portalFixture(operatorOrigin,retailerOrigin),servers:ReturnType<typeof createServer>[]=[],client=new Client({name:'r4-browser-protocol',version:'1'});
const key=await readFile('.cache/a2/browser.key'),cert=await readFile('.cache/a2/browser.pem');
const proxy=async(port:number,upstream:string)=>{const server=createServer({key,cert},(req,res)=>{const sent=request(new URL(req.url!,upstream),{method:req.method,headers:req.headers},response=>{res.writeHead(response.statusCode!,response.headers);response.pipe(res);});sent.on('error',()=>{res.writeHead(502);res.end();});req.pipe(sent);});await new Promise<void>(resolve=>server.listen(port,'127.0.0.1',resolve));servers.push(server);};
await proxy(operatorPort,await f.portal!.listen({host:'127.0.0.1',port:0}));await proxy(retailerPort,f.checkoutOrigin!);
const browser=await chromium.launch({channel:'msedge',headless:true}),context=await browser.newContext({ignoreHTTPSErrors:true}),operator=await context.newPage(),shopper=await context.newPage();
const out='output/playwright/r4';await mkdir(out,{recursive:true});const notes:unknown[]=[];
const capture=async(name:string)=>{assert(!await operator.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth));await operator.screenshot({path:out+'/'+name+'.png',fullPage:true});};
const enter=async(page:any,element:any)=>{await element.focus();await Promise.all([page.waitForEvent('load'),element.press('Enter')]);};
const tool=async(name:string,args:Record<string,unknown>={})=>{const result=await client.callTool({name,arguments:args});const text=(result.content as {text:string}[])[0]!.text;return{error:!!result.isError,text,value:result.isError?undefined:JSON.parse(text)};};
try{
  const mapping=await approveMapping(f.pool,f.scope,defaultMapping,'browser-fixture');await activate(f.pool,f.scope,mapping,0,{revision:1,items:retailerItems,complete:true,total:retailerItems.length});const variant=(await searchCatalog(f.pool,f.scope,''))[0]!;
  await client.connect(new StreamableHTTPClientTransport(new URL(f.apiOrigin+'/mcp')));
  await operator.goto(operatorOrigin+'/login');
  for(const width of [320,768,1440]){
    await operator.setViewportSize({width,height:900});await operator.goto(operatorOrigin+'/channels');
    for(const name of ['claude','web_agent']){const checkbox=operator.locator('input[name='+name+']');if(!await checkbox.isChecked()){await checkbox.focus();await checkbox.press('Space');}}
    await enter(operator,operator.getByRole('button',{name:'Save channels'}));await operator.reload();assert(await operator.locator('[name=claude]').isChecked());assert(await operator.locator('[name=web_agent]').isChecked());assert(await operator.getByLabel('Other AI platforms').isDisabled());await capture('channels-enabled-'+width);
    assert.equal((await tool('get_product',{id:variant.id})).error,false);
    for(const name of ['claude','web_agent']){const checkbox=operator.locator('input[name='+name+']');await checkbox.focus();await checkbox.press('Space');}
    await enter(operator,operator.getByRole('button',{name:'Save channels'}));await operator.reload();assert(!await operator.locator('[name=claude]').isChecked());await capture('channels-disabled-'+width);
    assert.match((await tool('search_products',{query:''})).text,/channel_disabled/);
    const response=await fetch(f.apiOrigin+'/ucp/catalog/lookup',{method:'POST',headers:{'content-type':'application/json','ucp-agent':'profile="https://platform.example/.well-known/ucp"','request-id':randomUUID(),'x-channel':'claude'},body:JSON.stringify({ids:[variant.id]})});assert.equal(response.status,403);
    notes.push({viewport:width,keyboard:'focus + Space toggles, Enter saves; reload persisted',mcpDisabled:true,ucpDisabled:true,noPageOverflow:true});
  }
  // Explicit portal opt-in precedes protocol writes.
  for(const name of ['claude','web_agent']){const checkbox=operator.locator('input[name='+name+']');await checkbox.focus();await checkbox.press('Space');}await enter(operator,operator.getByRole('button',{name:'Save channels'}));
  const shoppingSession=(await tool('start_shopping_session')).value.shoppingSession;
  const run=async(args:Record<string,unknown>)=>{const prepared=await tool('prepare_mutation',{shoppingSession,...args});assert(!prepared.error,prepared.text);const executed=await tool('execute_mutation',{shoppingSession,id:prepared.value.id});assert(!executed.error,executed.text);return executed.value.outcome;};
  const cart=(await run({type:'create_cart',items:[{variantId:variant.id,quantity:1}]})).cart;
  const checkout=(await run({type:'create_checkout',cartId:cart.id,expectedRevision:cart.revision})).checkout;
  assert.equal((await f.apiCall('/admin/sales')).body.orderCount,0);
  await shopper.goto(checkout.continueUrl);for(const [name,value] of Object.entries(syntheticRecipient))await shopper.locator('[name='+name+']').fill(value);
  await enter(shopper,shopper.getByRole('button',{name:'Continue to review',exact:true}));await enter(shopper,shopper.getByRole('button',{name:'Confirm order',exact:true}));assert((await shopper.locator('body').innerText()).includes('No payment was collected'));
  const synced=await tool('get_checkout',{shoppingSession,id:checkout.id});assert(!synced.error,synced.text);await tool('get_checkout',{shoppingSession,id:checkout.id});
  const metrics=(await f.apiCall('/admin/sales')).body;assert.equal(metrics.orderCount,1);assert.equal(metrics.orderAmountMinor,synced.value.order.total);assert.equal(metrics.pendingCount,0);assert.equal(metrics.byChannel.find((row:any)=>row.channel==='claude').orderCount,1);
  // Actual UCP write persists a different provenance, and creating a cart does not count as an order.
  const proof=guestToken(),headers={'content-type':'application/json','ucp-agent':'profile="https://platform.example/.well-known/ucp"','request-id':randomUUID(),'x-shopping-session':proof};
  assert.equal((await fetch(f.apiOrigin+'/ucp/shopping-sessions',{method:'POST',headers,body:'{}'})).status,200);
  assert.equal((await fetch(f.apiOrigin+'/ucp/carts',{method:'POST',headers:{...headers,'idempotency-key':randomUUID()},body:JSON.stringify({line_items:[{item:{id:variant.id},quantity:1}]})})).status,201);
  assert.equal((await f.apiCall('/admin/sales')).body.orderCount,1);
  for(const width of [320,768,1440]){
    // Separate viewport runs have independent synthetic request-budget setup.
    await scoped(f.pool,f.scope,db=>db.query('DELETE FROM request_limits'));
    await operator.setViewportSize({width,height:900});for(const days of ['7','30','90']){await operator.goto(operatorOrigin+'/');assert.equal(await operator.locator('[name=days]').count(),1,await operator.locator('main').innerText());await operator.locator('[name=days]').selectOption(days);await enter(operator,operator.getByRole('button',{name:'Apply window'}));assert(new URL(operator.url()).searchParams.get('days')===days);assert((await operator.locator('main').innerText()).includes('ShowMeOut-confirmed orders'));await capture('overview-'+days+'days-'+width);}}
  notes.push({journey:'MCP cart → checkout → actual retailer browser review and confirmation → two MCP polls → one dashboard order',orders:1,amountMatchesRetailer:true,unpaid:true,ucpCartAddsNoOrder:true,windows:[7,30,90]});
  await writeFile(out+'/interactions.json',JSON.stringify({environment:'Windows Node22 / Edge headless; loopback HTTPS proxies; real PostgreSQL, middleware, MCP SDK, UCP HTTP, retailer; synthetic operator login, local signed JWT (not Auth0 smoke)',urls:['https://localhost:<operator-port>/channels','https://localhost:<operator-port>/?days=7|30|90'],notes},null,2)+'\n');
  console.log('R4 browser: 3 viewport keyboard toggles; MCP/UCP gates; unpaid confirmation; one summary; 7/30/90 windows PASS');
}finally{await client.close();await browser.close();for(const server of servers)await new Promise<void>(resolve=>server.close(()=>resolve()));await f.close();}
