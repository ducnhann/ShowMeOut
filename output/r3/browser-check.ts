import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {request} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {portalFixture} from '../../tests/fixtures/retailer-portal.ts';
import {retailerJourney,syntheticRecipient} from '../../tests/fixtures/checkout-policy.ts';
import {seedBuyer} from '../../apps/mock-retailer/hosted.ts';
import {defaultCheckoutPolicy,recipientFields} from '../../packages/contracts/retailer-policy.ts';
import {availablePort} from '../../scripts/local-postgres.ts';
import {randomUUID} from 'node:crypto';
const {chromium}=await import('file:///C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const operatorPort=await availablePort(),retailerPort=await availablePort(),operatorOrigin='https://localhost:'+operatorPort,retailerOrigin='https://localhost:'+retailerPort;
const f=await portalFixture(operatorOrigin,retailerOrigin),native=retailerJourney(f.checkoutOrigin!,f.checkoutProof,retailerOrigin),servers:ReturnType<typeof createServer>[]=[];
const key=await readFile('.cache/a2/browser.key'),cert=await readFile('.cache/a2/browser.pem');
const proxy=async(port:number,upstream:string)=>{const server=createServer({key,cert},(req,res)=>{const sent=request(new URL(req.url!,upstream),{method:req.method,headers:req.headers},response=>{res.writeHead(response.statusCode!,response.headers);response.pipe(res);});sent.on('error',()=>{res.writeHead(502);res.end();});req.pipe(sent);});await new Promise<void>(resolve=>server.listen(port,'127.0.0.1',resolve));servers.push(server);};
await proxy(operatorPort,await f.portal!.listen({host:'127.0.0.1',port:0}));await proxy(retailerPort,f.checkoutOrigin!);
const browser=await chromium.launch({channel:'msedge',headless:true}),context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:320,height:900}}),operator=await context.newPage(),shopper=await context.newPage();
const notes:any[]=[];let step='setup';const out='output/playwright/r3';await mkdir(out,{recursive:true});
const capture=async(page:any,name:string)=>{
  await page.addStyleTag({content:'.recipient-facts{visibility:hidden!important}input:not([type=hidden]),textarea{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}'});
  await page.locator('p').filter({hasText:/^Order:/}).evaluateAll((elements:any[])=>elements.forEach(element=>element.style.visibility='hidden'));
  assert(!await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth));
  await page.screenshot({path:out+'/'+name+'.png',fullPage:true});
};
const submit=async(page:any,selector:any)=>Promise.all([page.waitForEvent('load'),selector.press('Enter')]);
const save=async(mode:string,fields:Record<string,string>)=>{
  await operator.goto(operatorOrigin+'/checkout');
  const revision=Number(await operator.locator('input[name=expectedRevision]').inputValue());
  await operator.locator('select[name=mode]').selectOption(mode);
  for(const name of recipientFields)await operator.locator(`select[name=${name}]`).selectOption(fields[name]);
  await submit(operator,operator.getByRole('button',{name:'Save checkout requirements'}));
  assert((await operator.locator('main').innerText()).includes('Revision '+(revision+1)));
};
const begin=async()=>{const checkout=await native.checkout();assert(checkout?.continueUrl);await shopper.goto(checkout.continueUrl);return checkout;};
const fill=async(extra:Record<string,string>={})=>{for(const [name,value]of Object.entries({...syntheticRecipient,...extra}))if(await shopper.locator(`[name=${name}]`).count())await shopper.locator(`[name=${name}]`).fill(value);};
const guest=async(extra:Record<string,string>={})=>{await fill(extra);await submit(shopper,shopper.getByRole('button',{name:'Continue to review',exact:true}));assert.equal(await shopper.locator('form[action$="/confirm"]').count(),1);};
const confirm=async()=>{await submit(shopper,shopper.getByRole('button',{name:'Confirm order',exact:true}));assert((await shopper.locator('body').innerText()).includes('No payment was collected'));};
const orders=async()=>Number((await f.checkoutDb!.query('SELECT count(*) AS n FROM orders')).rows[0].n);
try{
  step='responsive operator policy';await operator.goto(operatorOrigin+'/checkout');await operator.goto(operatorOrigin+'/checkout');
  assert.equal(await operator.locator('form[action="/actions/checkout-policy"]').count(),1);
  for(const width of [320,768,1440]){await operator.setViewportSize({width,height:900});await capture(operator,'operator-'+width);}
  step='default guest';await begin();await guest();await capture(shopper,'default-review');await confirm();assert.equal(await orders(),1);notes.push({journey:step,orders:1,unpaid:true});
  step='required email';await save('guest_allowed',{...defaultCheckoutPolicy.fields,email:'required'});await capture(operator,'required-email-policy');await begin();await fill();assert(await shopper.locator('[name=email]').getAttribute('required')!==null);assert(!await shopper.locator('form[action="/checkout/guest"]').evaluate((form:any)=>form.checkValidity()));await shopper.locator('[name=email]').fill('fixture@example.test');await guest({email:'fixture@example.test'});await confirm();assert.equal(await orders(),2);notes.push({journey:step,blankRejectedByForm:true,orders:2});
  step='optional email and note';await save('guest_allowed',{...defaultCheckoutPolicy.fields,email:'optional',deliveryNote:'optional'});await begin();assert.equal(await shopper.locator('[name=email]').getAttribute('required'),null);await guest({deliveryNote:'<script>unsafe()</script>'});assert.equal(await shopper.locator('script').count(),0);assert((await shopper.content()).includes('&lt;script&gt;unsafe()&lt;/script&gt;'));await capture(shopper,'optional-note-escaped-review');await confirm();assert.equal(await orders(),3);notes.push({journey:step,blankOptionalEmailAccepted:true,noteEscaped:true,orders:3});
  step='off fields';await save('guest_allowed',defaultCheckoutPolicy.fields);await begin();assert.equal(await shopper.locator('[name=email],[name=deliveryNote]').count(),0);await guest();await confirm();assert.equal(await orders(),4);notes.push({journey:step,offInputsAbsent:true,orders:4});
  const buyer='browser-existing-retailer',secret=randomUUID();await seedBuyer(f.checkoutDb!,buyer,secret);
  step='mandatory existing storefront account';await save('storefront_login_required',defaultCheckoutPolicy.fields);await begin();assert.equal(await shopper.locator('form[action="/checkout/guest"]').count(),0);await shopper.locator('[name=buyer]').fill(buyer);await shopper.locator('[name=secret]').fill(secret);await submit(shopper,shopper.getByRole('button',{name:'Sign in and continue'}));assert.equal(await shopper.locator('form[action$="/confirm"]').count(),0);await fill();await capture(shopper,'account-recipient-requirements');await submit(shopper,shopper.getByRole('button',{name:'Save information and review'}));await confirm();assert.equal(await orders(),5);notes.push({journey:step,guestAffordanceAbsent:true,recipientCollectedAfterAccountAuth:true,orders:5});
  step='policy changed after review';await save('guest_allowed',defaultCheckoutPolicy.fields);await begin();await guest();await save('guest_allowed',{...defaultCheckoutPolicy.fields,email:'required'});await submit(shopper,shopper.getByRole('button',{name:'Confirm order'}));assert((await shopper.locator('[role=alert]').innerText()).includes('checkout_policy_changed'));assert.equal(await orders(),5);await capture(shopper,'stale-policy-review-rejected');await submit(shopper,shopper.getByRole('link',{name:'Review requirements or sign in on this checkout'}));await shopper.locator('[name=email]').fill('fixture@example.test');await submit(shopper,shopper.getByRole('button',{name:'Save information and review'}));await confirm();assert.equal(await orders(),6);notes.push({journey:step,unauthorizedOrderEffects:0,freshInformationAndReview:true,orders:6});
  step='same checkout guest to account recovery';await save('guest_allowed',defaultCheckoutPolicy.fields);const recovery=await begin();await guest();await save('storefront_login_required',{...defaultCheckoutPolicy.fields,email:'required'});await submit(shopper,shopper.getByRole('button',{name:'Confirm order'}));assert((await shopper.locator('[role=alert]').innerText()).includes('storefront_login_required'));assert.equal(await orders(),6);await submit(shopper,shopper.getByRole('link',{name:'Review requirements or sign in on this checkout'}));
  const oldCookie=(await context.cookies()).find((cookie:any)=>cookie.name==='__Host-smo_session_'+recovery.id)!.value,oldCsrf=await shopper.locator('input[name=csrf]').inputValue();
  await capture(shopper,'same-checkout-login-required');await shopper.locator('[name=buyer]').fill(buyer);await shopper.locator('[name=secret]').fill(secret);await submit(shopper,shopper.getByRole('button',{name:'Sign in on this checkout'}));assert.equal(new URL(shopper.url()).pathname,'/checkout/'+recovery.id);assert(!new URL(shopper.url()).searchParams.has('token'));
  const stale=await native.call('/checkout/'+recovery.id+'/confirm',{csrf:oldCsrf},'__Host-smo_session_'+recovery.id+'='+oldCookie);assert.equal(stale.status,401);assert.equal(await orders(),6);
  await shopper.locator('[name=email]').fill('fixture@example.test');await submit(shopper,shopper.getByRole('button',{name:'Save information and review'}));await capture(shopper,'same-checkout-fresh-account-review');await confirm();assert.equal(await orders(),7);await capture(shopper,'same-checkout-order-placed');notes.push({journey:step,sameCheckout:true,noRedeemedContinuation:true,staleSessionStatus:401,unauthorizedOrderEffects:0,freshReview:true,orders:7});
  step='privacy and policy boundary';const policy=await f.apiCall('/admin/checkout-policy');assert.equal(policy.body.state,'connected');for(const value of [syntheticRecipient.address,'fixture@example.test',buyer,secret])assert(!JSON.stringify(policy.body).includes(value));
  const storage=await shopper.evaluate(()=>({local:Object.keys(localStorage),session:Object.keys(sessionStorage)}));assert.deepEqual(storage,{local:[],session:[]});
  await writeFile(out+'/notes.json',JSON.stringify({fixture:'Synthetic operator login seam, signed local API JWT, actual HTTPS browser proxies and HTTP portal/API/retailer, real PostgreSQL; existing retailer account auth; recipient/secret values excluded from notes and redacted in screenshots; no live Auth0',services:{operatorOrigin,retailerOrigin},viewport:{shopper:320,operator:[320,768,1440]},transport:'Existing bounded loopback BFF bridge; production HTTPS/DNS unchanged',notes,orders:7,unauthorizedOrderEffects:0,storage},null,2));console.log('R3 browser policy journeys passed; seven unpaid synthetic orders; stale requests zero effects');
}catch(error){console.log(JSON.stringify({failedStep:step,error:error instanceof Error?error.name:'unknown'}));process.exitCode=1;}
finally{await browser.close();for(const server of servers)await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));await f.close();}
