// Real provider smoke only. Never log environment values, headers, raw provider bodies or intermediate reasoning.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:https';
import {request} from 'node:http';
import {qfFixture} from '../qf-fix1/fixture.ts';
import {demoClient} from '../../apps/demo-client/main.ts';
import {approveMapping,activate} from '../../apps/api/catalog.ts';
import {defaultMapping} from '../../packages/contracts/catalog.ts';
import {marketplaceRetailerItems} from '../../packages/contracts/retailer-fixture.ts';
import {seedRetailer} from '../../apps/mock-retailer/server.ts';
import {setChannelPolicy} from '../../apps/api/retailer-settings.ts';
import {availablePort} from '../../scripts/local-postgres.ts';
const secretPath=process.env.G1_SECRET_PATH??'C:/Users/Admin/.codex/worktrees/f017/ShowMeOut/.env';
const config=parseEnv(await readFile(secretPath,'utf8')),key=config.GEMINI_API_KEY?.trim(),model=config.GEMINI_MODEL?.trim();
if(!key||!model)throw new Error('Missing GEMINI_API_KEY or GEMINI_MODEL in ignored configuration');
if(!/^[a-zA-Z0-9._-]+$/.test(model))throw new Error('Invalid configured GEMINI_MODEL');
process.env.GEMINI_API_KEY=key;process.env.GEMINI_MODEL=model;
const envBefore=await readFile(secretPath),exampleBefore=await readFile('.env.example'),out='output/g1-fix1';await mkdir(out,{recursive:true});
const scrub=(text:string)=>text.replaceAll(key,'[REDACTED]').replace(/AIza[A-Za-z0-9_-]{20,}/g,'[REDACTED_KEY_LIKE]');
const provider:any[]=[],reads:any[]=[],cases:any[]=[],privateValues=[key];let currentCase='setup',halted:string|undefined,requests=0;
const assertPublic=(text:string)=>{for(const value of privateValues)if(value)assert(!text.includes(value),'private_provider_data_in_public_projection');};
const checkpoint=async()=>{const encoded=JSON.stringify({requests,halted,provider,reads,cases},null,2);assertPublic(encoded);await writeFile(out+'/progress.json',encoded+'\n');};
const originalFetch=globalThis.fetch;
globalThis.fetch=async(input:any,init?:any)=>{
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
  if(url.hostname!=='generativelanguage.googleapis.com'||!url.pathname.endsWith(':generateContent'))return originalFetch(input,init);
  if(halted)throw new Error('g1_provider_stopped');if(requests>=12){halted='request_cap';throw new Error('g1_request_cap');}
  const sent=JSON.parse(String(init?.body));
  const entry:any={request:++requests,case:currentCase,model,signedReplayParts:(sent.contents??[]).flatMap((row:any)=>row.role==='model'?row.parts??[]:[]).filter((part:any)=>typeof part.thoughtSignature==='string').length};provider.push(entry);await checkpoint();console.log(JSON.stringify({event:'provider_request',request:requests,case:currentCase}));
  try{
    const response=await originalFetch(input,init);entry.status=response.status;
    const body=await response.clone().json().catch(()=>undefined) as any;
    if(!response.ok){
      const message=String(body?.error?.message??''),status=String(body?.error?.status??'');entry.errorStatus=/^[A-Z_]{1,80}$/.test(status)?status:'unclassified';
      entry.category=/thought.?signature/i.test(message)?'thought_signature_contract':/billing/i.test(message)?'billing':/quota|resource.?exhausted/i.test(message)?'quota':/api.?key.*(invalid|not valid)|API_KEY_INVALID|UNAUTHENTICATED|PERMISSION_DENIED/i.test(message)?'authentication':'provider_http_error';
      if([401,403,404,429].includes(response.status)||response.status>=500||['authentication','billing','quota'].includes(entry.category))halted=entry.category+'_'+response.status;
    }else{
      const parts=(body?.candidates??[]).flatMap((candidate:any)=>candidate.content?.parts??[]);
      for(const part of parts){if(typeof part.thoughtSignature==='string')privateValues.push(part.thoughtSignature);if(part.thought===true&&typeof part.text==='string')privateValues.push(part.text);}
      entry.signedResponseParts=parts.filter((part:any)=>typeof part.thoughtSignature==='string').length;
      entry.functionCalls=(body?.candidates??[]).flatMap((candidate:any)=>(candidate.content?.parts??[]).flatMap((part:any)=>part.functionCall?[String(part.functionCall.name)]:[]));
      entry.finishReasons=(body?.candidates??[]).map((candidate:any)=>candidate.finishReason??'unknown');
    }
    await checkpoint();console.log(JSON.stringify({event:'provider_result',request:entry.request,status:entry.status,category:entry.category,functionCalls:entry.functionCalls}));return response;
  }catch(error){entry.category='network_or_timeout';halted=entry.category;console.log(JSON.stringify({event:'provider_network_error',request:entry.request}));throw error;}
};
const {chromium}=await import('file:///C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const origin='https://localhost:'+await availablePort(),f=await qfFixture('https://operator.example','https://retailer.example',origin+'/.well-known/ucp');let app:any,browser:any,proxy:ReturnType<typeof createServer>|undefined;
const wire=async(path:string,method:string,headers:Record<string,string>={},body?:unknown)=>new Promise<any>((resolve,reject)=>{
  const bytes=body===undefined?undefined:Buffer.from(JSON.stringify(body));const sent=request(f.apiOrigin+path,{method,timeout:10000,headers:{host:'business.example',...headers,...(bytes?{'content-type':'application/json','content-length':String(bytes.length)}:{})}},response=>{
    let size=0;const chunks:Buffer[]=[];response.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>262144)sent.destroy(new Error('g1_wire_budget'));else chunks.push(chunk);});response.on('end',()=>{try{resolve({status:response.statusCode,body:JSON.parse(Buffer.concat(chunks).toString()),...(response.headers.etag?{etag:String(response.headers.etag)}:{})});}catch(error){reject(error);}});response.on('error',reject);
  });sent.on('timeout',()=>sent.destroy(new Error('g1_wire_timeout')));sent.on('error',reject);sent.end(bytes);
});
try{
  const items=marketplaceRetailerItems().filter(item=>['shirt-01','shirt-02','shirt-03','shirt-04','shirt-05','polo-01','jeans-01','jeans-02','pants-01','pants-02','shorts-01','shorts-02'].includes(item.ma_san_pham));
  await seedRetailer(f.checkoutDb!,items,3);const mapping=await approveMapping(f.pool,f.scope,defaultMapping,'g1-synthetic-fixture');await activate(f.pool,f.scope,mapping,0,{revision:3,items,complete:true,total:items.length});await setChannelPolicy(f.pool,f.scope,{expectedRevision:1,channels:{claude:false,web_agent:true}},'g1-synthetic-opt-in');
  // model is deliberately omitted: demoClient uses the existing real gemini() runtime.
  app=await demoClient({origin,businessProfileUrl:'https://business.example/.well-known/ucp',guestShopping:true,journalPath:'.cache/g1-fix1/shop-'+randomUUID()+'.sqlite',remote:{loadProfile:async()=>{const response=await wire('/.well-known/ucp','GET');assert.equal(response.status,200);return response.body;},transport:async(address,method,headers={},body)=>{
    const url=new URL(address),response=await wire(url.pathname+url.search,method,headers,body);
    if(url.pathname.startsWith('/ucp/catalog/')){
      const products=response.body.products??(response.body.product?[response.body.product]:[]);
      reads.push({case:currentCase,path:url.pathname,status:response.status,query:(body as any)?.query,lookupId:(body as any)?.id,products:products.map((product:any)=>({id:product.id,title:product.title,variants:(product.variants??[]).map((variant:any)=>({id:variant.id,title:variant.title,price:variant.price,options:variant.options,availability:variant.availability}))}))});
    }
    return response;
  }}});
  const upstream=await app.listen({host:'127.0.0.1',port:0});proxy=createServer({key:await readFile('.cache/a2/browser.key'),cert:await readFile('.cache/a2/browser.pem')},(req,res)=>{const sent=request(new URL(req.url!,upstream),{method:req.method,headers:req.headers},response=>{res.writeHead(response.statusCode!,response.headers);response.pipe(res);});sent.on('error',()=>{res.writeHead(502);res.end();});req.pipe(sent);});await new Promise<void>(resolve=>proxy!.listen(Number(new URL(origin).port),'127.0.0.1',resolve));
  browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1440,height:1100}}),page=await context.newPage();await page.goto(origin);
  const run=async(name:string,prompt:string)=>{
    if(halted||requests>=12){cases.push({case:name,state:'BLOCKED',reason:halted??'request_cap'});return;}
    currentCase=name;const start=requests,readStart=reads.length,previous=await page.locator('.message.assistant').count();await page.locator('[name=prompt]').fill(prompt);
    // Observe JSON before fulfilling the unchanged browser request; automatic reload cannot abort body collection.
    let complete!:(value:any)=>void,fail!:(reason:any)=>void;
    const pending=new Promise<any>((resolve,reject)=>{complete=resolve;fail=reject;});
    const timer=setTimeout(()=>fail(new Error('g1_browser_observation_timeout')),180000);
    const handler=async(route:any)=>{try{const response=await route.fetch({timeout:180000}),body=await response.json();assertPublic(JSON.stringify(body));await route.fulfill({response});complete({status:response.status(),body});}catch(error){fail(error);}};
    await page.route('**/chat',handler);await page.locator('[name=prompt]').press('Enter');
    let response:any;try{response=await pending;}finally{clearTimeout(timer);await page.unroute('**/chat',handler);}
    const {body,status}=response;
    if(status===200)await page.waitForFunction((count:number)=>document.querySelectorAll('.message.assistant').length>count,previous,{timeout:30000});
    assertPublic(await page.locator('body').innerText());
    const entry:any={case:name,prompt,status,providerRequests:requests-start,underlyingReads:reads.length-readStart,readPaths:reads.slice(readStart).map(row=>row.path),answer:typeof body.answer==='string'?scrub(body.answer):undefined,error:body.error,state:status===200?'OBSERVED':'FAIL'};cases.push(entry);await checkpoint();
    if(name==='catalog'){
      entry.defaultCollapsed=await page.locator('.catalog-activity[open]').count()===0;entry.activityCount=await page.locator('.catalog-activity').count();entry.cards=await page.locator('.product-card').count();
      entry.desktop=await page.locator('.product-rail').evaluateAll((elements:HTMLElement[])=>elements.map(element=>({width:element.clientWidth,total:element.scrollWidth,tops:[...element.querySelectorAll('.product-card')].map(card=>Math.round(card.getBoundingClientRect().top))})));await page.screenshot({path:out+'/catalog-desktop.png',fullPage:true,animations:'disabled'});
      await page.setViewportSize({width:320,height:1000});entry.mobile=await page.locator('.product-rail').evaluateAll((elements:HTMLElement[])=>elements.map(element=>({width:element.clientWidth,total:element.scrollWidth,tops:[...element.querySelectorAll('.product-card')].map(card=>Math.round(card.getBoundingClientRect().top))})));entry.mobileDocumentWidth=await page.evaluate(()=>document.documentElement.scrollWidth);await page.screenshot({path:out+'/catalog-mobile.png',fullPage:true,animations:'disabled'});await page.setViewportSize({width:1440,height:1100});await checkpoint();
    }
    console.log(JSON.stringify({event:'case_complete',case:name,status:entry.status,providerRequests:entry.providerRequests,underlyingReads:entry.underlyingReads,cards:entry.cards}));
  };
  await run('catalog','Tìm hai nhóm áo và quần, mỗi nhóm tối đa 6 sản phẩm, không lọc màu. Tóm tắt tên, giá VND và size trong kết quả. Chỉ đọc danh mục, không thêm giỏ.');
  const known=cases[0]?.status===200?reads.find(row=>row.case==='catalog'&&row.products.length)?.products[0]?.id:undefined;
  if(known)await run('detail','Dùng get_product đọc chi tiết sản phẩm '+known+' vừa trả về; chỉ nêu ID, tên, size/màu, giá VND và còn hàng đúng dữ liệu. Đừng tìm thêm.');else cases.push({case:'detail',state:'BLOCKED',reason:'No successful catalog turn established browser history'});
  await run('empty','Tìm sản phẩm nonexistent-z9-astronaut-toaster. Nếu không có kết quả thì dừng, không tìm lại.');
  const effects={operations:Number((await f.checkoutDb!.query('SELECT count(*)::int AS n FROM retailer_operations')).rows[0].n),carts:Number((await f.checkoutDb!.query('SELECT count(*)::int AS n FROM carts')).rows[0].n),orders:Number((await f.checkoutDb!.query('SELECT count(*)::int AS n FROM orders')).rows[0].n)};
  assert.equal(effects.operations,0);assert.equal(effects.carts,0);assert.equal(effects.orders,0);assert(requests<=12);
  const report={timestamp:new Date().toISOString(),sourceSha:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),model,secretPath,requestCap:12,requests,halted,cases,provider,reads,effects,ignoredConfigPreserved:envBefore.equals(await readFile(secretPath)),preexistingTrackedExamplePreserved:exampleBefore.equals(await readFile('.env.example')),preexistingTrackedExampleContainsActualKey:exampleBefore.includes(key),configuration:'Existing real gemini() runtime; no model injection. Synthetic retailer/catalog/DB and actual local UCP HTTP; owned browser HTTPS/logical-origin bridge. No auth/payment/deployment changes.'};
  const encoded=JSON.stringify(report,null,2)+'\n';assertPublic(encoded);await writeFile(out+'/results.json',encoded);
}catch(error){await checkpoint();await writeFile(out+'/harness-error.json',JSON.stringify({error:'harness_failed_without_raw_error',requests,halted},null,2));throw new Error('g1_harness_failed_see_redacted_evidence');}
finally{globalThis.fetch=originalFetch;proxy?.closeAllConnections();app?.server.closeAllConnections();f.api?.server.closeAllConnections();f.checkoutRetailer?.server.closeAllConnections();await browser?.close();await app?.close();if(proxy)await new Promise<void>(resolve=>proxy!.close(()=>resolve()));await f.close();}
