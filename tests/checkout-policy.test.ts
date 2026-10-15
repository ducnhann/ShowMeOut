import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {localPostgres} from '../scripts/local-postgres.ts';
import {database} from '../apps/api/db.ts';
import {retailerServer,seedRetailer} from '../apps/mock-retailer/server.ts';
import {retailerItems} from '../packages/contracts/retailer-fixture.ts';
import {seedBuyer} from '../apps/mock-retailer/hosted.ts';
import {defaultCheckoutPolicy,recipientFields} from '../packages/contracts/retailer-policy.ts';
import {validateRecipient} from '../apps/mock-retailer/checkout-policy.ts';
import {portalFixture} from './fixtures/retailer-portal.ts';
import {retailerJourney,syntheticRecipient} from './fixtures/checkout-policy.ts';
import {readFile} from 'node:fs/promises';
const field=(html:string,name:string)=>html.match(new RegExp(`name="${name}" value="([^"]+)"`))![1]!;
const cookie=(response:Response)=>response.headers.get('set-cookie')!.split(';')[0]!;

test('five recipient field modes enforce exact supported bounds without custom fields',()=>{
  const values={...syntheticRecipient,email:'fixture@example.test',deliveryNote:'Test note'};
  for(const field of recipientFields){
    const fields={...defaultCheckoutPolicy.fields,[field]:'off' as const},off={...defaultCheckoutPolicy,fields};
    const only:Record<string,string>={...syntheticRecipient};delete only[field];
    assert.throws(()=>validateRecipient(off,{...only,[field]:values[field]}));
    const optional={...off,fields:{...fields,[field]:'optional' as const}};assert.doesNotThrow(()=>validateRecipient(optional,only));assert.equal(validateRecipient(optional,{...only,[field]:values[field]})[field],values[field]);
    const required={...off,fields:{...fields,[field]:'required' as const}};assert.throws(()=>validateRecipient(required,only));assert.equal(validateRecipient(required,{...only,[field]:values[field]})[field],values[field]);
  }
  const enabled={...defaultCheckoutPolicy,fields:{...defaultCheckoutPolicy.fields,email:'optional' as const,deliveryNote:'required' as const}};
  for(const invalid of [{name:'x'},{name:'x'.repeat(101)},{phone:'123'},{phone:'1'.repeat(21)},{address:'tiny'},{address:'x'.repeat(301)},{email:'invalid'},{email:'x'.repeat(255)},{deliveryNote:'x'.repeat(501)}])assert.throws(()=>validateRecipient(enabled,{...values,...invalid}));
  assert.throws(()=>validateRecipient(enabled,{...values,custom:'unsupported'}));
  assert.equal(validateRecipient(enabled,{...values,deliveryNote:'<script>unsafe()</script>'}).deliveryNote,'<script>unsafe()</script>');
  assert.doesNotThrow(()=>validateRecipient(enabled,{name:'x'.repeat(100),phone:'1'.repeat(20),address:'x'.repeat(300),email:'a'.repeat(64)+'@'+'b'.repeat(63)+'.'+'c'.repeat(63)+'.'+'d'.repeat(61),deliveryNote:'x'.repeat(500)}));
});

test('retailer owns a persistent revisioned checkout policy behind its bearer boundary',{timeout:120000},async()=>{
  const pg=await localPostgres(),pool=database(pg.retailerUrl),token=randomUUID(),app=retailerServer(pool,token);
  try{
    await seedRetailer(pool);const origin=await app.listen({host:'127.0.0.1',port:0});
    const read=await fetch(origin+'/commerce/checkout-policy',{headers:{authorization:'Bearer '+token}});
    assert.equal(read.status,200);
    const policy=await read.json() as any;assert.deepEqual(policy,{revision:1,mode:'guest_allowed',fields:{name:'required',phone:'required',address:'required',email:'off',deliveryNote:'off'}});
    const update={expectedRevision:1,mode:'storefront_login_required',fields:{...policy.fields,email:'required'}};
    const save=()=>fetch(origin+'/commerce/checkout-policy',{method:'PUT',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(update)});
    assert.equal((await save()).status,200);assert.equal((await save()).status,409);
    assert.equal((await fetch(origin+'/commerce/checkout-policy')).status,401);
    assert.equal((await(await fetch(origin+'/commerce/checkout-policy',{headers:{authorization:'Bearer '+token}})).json() as any).revision,2);
    const adminUrl=new URL(pg.adminUrl);adminUrl.pathname='/showmeout_retailer';const admin=database(adminUrl.href);
    try{const migration=await readFile(new URL('../migrations/005-retailer-checkout-policy.sql',import.meta.url),'utf8');await admin.query(migration);await admin.query(migration);}finally{await admin.end();}
    assert.equal((await(await fetch(origin+'/commerce/checkout-policy',{headers:{authorization:'Bearer '+token}})).json() as any).revision,2);
  }finally{await app.close();await pool.end();await pg.postgres.stop();}
});

test('redeemed guest checkout recovers new information and storefront login on the same ID with old sessions revoked',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');
  try{
    const {call,checkout}=retailerJourney(f.checkoutOrigin!,f.checkoutProof),target=await checkout(),reference=new URL(target.continueUrl);
    const begin=await call(reference.pathname+reference.search),beginHtml=await begin.text();
    const bound=await call('/checkout/guest',{token:reference.searchParams.get('token'),csrf:field(beginHtml,'csrf'),...syntheticRecipient},cookie(begin));assert.equal(bound.status,303);
    const guest=cookie(bound),review=await call('/checkout/'+target.id,undefined,guest),oldCsrf=field(await review.text(),'csrf');
    const policy=await(await call('/commerce/checkout-policy')).json() as any;
    assert.equal((await call('/commerce/checkout-policy',{expectedRevision:policy.revision,mode:'guest_allowed',fields:{...policy.fields,email:'required',deliveryNote:'optional'}},undefined,'PUT')).status,200);
    assert.equal((await call('/checkout/'+target.id+'/confirm',{csrf:oldCsrf},guest)).status,409);
    const needed=await call('/checkout/'+target.id+'/requirements',undefined,guest),neededCsrf=field(await needed.text(),'csrf');
    assert.equal((await call('/checkout/'+target.id+'/requirements',{csrf:neededCsrf,...syntheticRecipient},guest)).status,400);
    assert.equal((await call('/checkout/'+target.id+'/requirements',{csrf:neededCsrf,...syntheticRecipient,email:'bad'},guest)).status,400);
    assert.equal((await call('/checkout/'+target.id+'/requirements',{csrf:neededCsrf,...syntheticRecipient,email:'fixture@example.test',deliveryNote:'<script>unsafe()</script>'},guest)).status,303);
    const fresh=await call('/checkout/'+target.id,undefined,guest),freshHtml=await fresh.text();assert(freshHtml.includes('&lt;script&gt;unsafe()&lt;/script&gt;'));assert(!freshHtml.includes('<script>'));
    const current=await(await call('/commerce/checkout-policy')).json() as any;
    assert.equal((await call('/commerce/checkout-policy',{expectedRevision:current.revision,mode:'storefront_login_required',fields:current.fields},undefined,'PUT')).status,200);
    assert.equal((await call('/checkout/'+target.id+'/confirm',{csrf:field(freshHtml,'csrf')},guest)).status,403);
    const loginForm=await call('/checkout/'+target.id+'/requirements',undefined,guest),loginHtml=await loginForm.text(),loginCsrf=field(loginHtml,'csrf');assert(loginHtml.includes('/checkout/'+target.id+'/login'));
    const account='fixture-storefront',secret=randomUUID();await seedBuyer(f.checkoutDb!,account,secret);
    assert.equal((await call('/checkout/'+target.id+'/login',{csrf:loginCsrf,buyer:account,secret:randomUUID()},guest)).status,403);
    const login=await call('/checkout/'+target.id+'/login',{csrf:loginCsrf,buyer:account,secret},guest);assert.equal(login.status,303);assert.equal(login.headers.get('location'),'/checkout/'+target.id);
    const active=cookie(login);assert.notEqual(active,guest);assert.equal((await call('/checkout/'+target.id+'/confirm',{csrf:loginCsrf},guest)).status,401);
    assert.equal((await call(reference.pathname+reference.search)).status,404);
    assert.equal((await call('/checkout/'+target.id+'/confirm',{csrf:loginCsrf},active)).status,403);
    const accountReview=await call('/checkout/'+target.id,undefined,active),accountCsrf=field(await accountReview.text(),'csrf');
    const placed=await Promise.all([1,2].map(()=>call('/checkout/'+target.id+'/confirm',{csrf:accountCsrf},active)));assert(placed.every(response=>response.status===303));assert.equal(placed[0]!.headers.get('location'),placed[1]!.headers.get('location'));
    assert.equal((await f.checkoutDb!.query('SELECT count(*)::int AS n FROM orders')).rows[0].n,1);
    assert.equal((await call('/checkout/'+target.id+'/login',{csrf:accountCsrf,buyer:account,secret},active)).status,409);
    const before=(await f.checkoutDb!.query('SELECT * FROM orders')).rows[0];
    assert.equal((await call('/commerce/checkout-policy',{expectedRevision:3,mode:'guest_allowed',fields:defaultCheckoutPolicy.fields},undefined,'PUT')).status,200);
    assert.equal((await call('/checkout/'+target.id+'/confirm',{csrf:accountCsrf},active)).status,303);
    assert.deepEqual((await f.checkoutDb!.query('SELECT * FROM orders')).rows[0],before);
    assert.equal((await call(placed[0]!.headers.get('location')!,undefined,active)).status,200);
    const definition=await f.apiCall('/admin/checkout-policy');assert.equal(definition.body.state,'connected');assert(!JSON.stringify(definition.body).includes('fixture@example.test'));assert(!JSON.stringify(definition.body).includes(syntheticRecipient.address));
    const owner=(await f.checkoutDb!.query('SELECT owner_key FROM checkouts WHERE id=$1',[target.id])).rows[0].owner_key;
    const middlewareView=await(await call('/commerce/checkouts/'+target.id+'?ownerKey='+encodeURIComponent(owner))).json();
    for(const value of ['fixture@example.test',syntheticRecipient.address,account,secret])assert(!JSON.stringify(middlewareView).includes(value));
  }finally{await f.close();}
});

test('operator portal saves only retailer policy over fixed authenticated HTTP with scope, CSRF and revision guards',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');
  try{
    const headers={host:'operator.example'},signed=await f.portal!.inject({url:'/login',headers}),session=String(signed.headers['set-cookie']).split(';')[0]!;
    const page=await f.portal!.inject({url:'/checkout',headers:{...headers,cookie:session}});assert.equal(page.statusCode,200);assert(page.body.includes('Save checkout requirements'));
    const save=(csrf=f.csrf,expectedRevision='1',extras:Record<string,string>={})=>f.portal!.inject({method:'POST',url:'/actions/checkout-policy',headers:{...headers,cookie:session,origin:'https://operator.example','content-type':'application/x-www-form-urlencoded'},payload:new URLSearchParams({csrf,expectedRevision,mode:'guest_allowed',...defaultCheckoutPolicy.fields,email:'required',deliveryNote:'optional',...extras}).toString()});
    assert.equal((await save('forged')).statusCode,403);assert.equal((await save(f.csrf,'1',{source:'https://evil.example'})).statusCode,400);
    assert.equal((await save()).statusCode,302);assert.equal((await save()).statusCode,409);
    const after=await f.portal!.inject({url:'/checkout',headers:{...headers,cookie:session}});assert(after.body.includes('Revision 2'));
    const remote=retailerJourney(f.checkoutOrigin!,f.checkoutProof),policy=await(await remote.call('/commerce/checkout-policy')).json() as any;assert.equal(policy.fields.email,'required');assert.equal(policy.revision,2);
    const addr=f.api!.server.address();assert(addr&&typeof addr!=='string');const apiOrigin='http://127.0.0.1:'+addr.port;
    for(const proof of [f.foreignToken,f.readToken]){
      const denied=await fetch(apiOrigin+'/admin/checkout-policy',{method:'PUT',headers:{authorization:'Bearer '+proof,'content-type':'application/json'},body:JSON.stringify({expectedRevision:2,mode:policy.mode,fields:policy.fields})});assert.equal(denied.status,403);
    }
    assert.equal((await fetch(f.checkoutOrigin!+'/commerce/checkout-policy',{headers:{authorization:'Bearer wrong'}})).status,401);
    for(const secret of [f.checkoutProof,f.token,f.sourceToken,'postgres://'])assert(!after.body.includes(secret));
  }finally{await f.close();}
});

test('policy update and guest-session replacement fence concurrent confirmation under the shared lock order',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example'),db=await f.checkoutDb!.connect();
  try{
    const {call,checkout}=retailerJourney(f.checkoutOrigin!,f.checkoutProof);
    const guest=async()=>{const target=await checkout(),url=new URL(target.continueUrl),begin=await call(url.pathname+url.search),html=await begin.text(),bound=await call('/checkout/guest',{token:url.searchParams.get('token'),csrf:field(html,'csrf'),...syntheticRecipient},cookie(begin));assert.equal(bound.status,303);const session=cookie(bound),review=await call('/checkout/'+target.id,undefined,session);return{id:target.id,session,csrf:field(await review.text(),'csrf')};};
    const waitFor=async(fragment:string,count=1)=>{for(let i=0;i<100;i++){const waiting=await f.checkoutDb!.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE $1",['%'+fragment+'%']);if(waiting.rows[0].n>=count)return;await new Promise(resolve=>setTimeout(resolve,20));}throw new Error('expected lock wait not observed');};
    const first=await guest(),policy=await(await call('/commerce/checkout-policy')).json() as any;
    await db.query('BEGIN');await db.query('SELECT revision FROM checkout_policy WHERE singleton FOR UPDATE');
    const save=call('/commerce/checkout-policy',{expectedRevision:policy.revision,mode:'storefront_login_required',fields:policy.fields},undefined,'PUT');await waitFor('SELECT revision FROM checkout_policy WHERE singleton FOR UPDATE');
    const confirm=call('/checkout/'+first.id+'/confirm',{csrf:first.csrf},first.session);await waitFor('SELECT revision,mode,fields FROM checkout_policy');
    await db.query('COMMIT');assert.equal((await save).status,200);assert.equal((await confirm).status,403);
    assert.equal((await f.checkoutDb!.query('SELECT count(*)::int AS n FROM orders')).rows[0].n,0);
    await call('/commerce/checkout-policy',{expectedRevision:2,mode:'guest_allowed',fields:policy.fields},undefined,'PUT');
    const second=await guest(),buyer='race-storefront',secret=randomUUID();await seedBuyer(f.checkoutDb!,buyer,secret);
    await db.query('BEGIN');await db.query('SELECT id FROM checkouts WHERE id=$1 FOR UPDATE',[second.id]);
    const login=call('/checkout/'+second.id+'/login',{csrf:second.csrf,buyer,secret},second.session);await waitFor('SELECT id FROM checkouts WHERE id=');
    const stale=call('/checkout/'+second.id+'/confirm',{csrf:second.csrf},second.session);await waitFor('SELECT id FROM checkouts WHERE id=',2);
    await db.query('COMMIT');assert.equal((await login).status,303);assert.equal((await stale).status,401);
    assert.equal((await f.checkoutDb!.query('SELECT count(*)::int AS n FROM orders')).rows[0].n,0);
  }finally{await db.query('ROLLBACK');db.release();await f.close();}
});

test('mandatory retailer login rejects crafted guest entry and already-issued guest confirmation',{timeout:120000},async()=>{
  const pg=await localPostgres(),pool=database(pg.retailerUrl),proof=randomUUID(),app=retailerServer(pool,proof);
  try{
    await seedRetailer(pool);const origin=await app.listen({host:'127.0.0.1',port:0});
    const call=(route:string,body?:unknown,session?:string,method=body?'POST':'GET')=>fetch(origin+route,{method,redirect:'manual',headers:{origin:'https://retailer.example',...(session?{cookie:session}:{}),...(route.startsWith('/commerce/')?{authorization:'Bearer '+proof}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const operation=async(input:object)=>(await(await call('/commerce/operations',{operationId:randomUUID(),...input})).json() as any);
    const checkout=async()=>{const ownerKey=randomUUID(),cart=await operation({type:'create_cart',ownerKey,items:[{variantId:retailerItems[0]!.ma_bien_the,quantity:1}]});return(await operation({type:'create_checkout',ownerKey,cartId:cart.cart.id,expectedRevision:cart.cart.revision})).checkout;};
    const first=await checkout(),begin=await call('/checkout/continue'+new URL(first.continueUrl).search),csrf=field(await begin.text(),'csrf');
    const bound=await call('/checkout/guest',{token:new URL(first.continueUrl).searchParams.get('token'),csrf,name:'Test recipient',phone:'0900000000',address:'Synthetic test address'},cookie(begin));
    assert.equal(bound.status,303);const guest=cookie(bound),review=await call('/checkout/'+first.id,undefined,guest),reviewCsrf=field(await review.text(),'csrf');
    const policy=await(await call('/commerce/checkout-policy')).json() as any;
    assert.equal((await call('/commerce/checkout-policy',{expectedRevision:policy.revision,mode:'storefront_login_required',fields:policy.fields},undefined,'PUT')).status,200);
    const confirm=await call('/checkout/'+first.id+'/confirm',{csrf:reviewCsrf},guest);assert.equal(confirm.status,403);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM orders')).rows[0].n,0);
    const second=await checkout(),next=await call('/checkout/continue'+new URL(second.continueUrl).search),html=await next.text();
    assert(!html.includes('action="/checkout/guest"'));
    assert.equal((await call('/checkout/guest',{token:new URL(second.continueUrl).searchParams.get('token'),csrf:field(html,'csrf'),name:'Test recipient',phone:'0900000000',address:'Synthetic test address'},cookie(next))).status,403);
  }finally{await app.close();await pool.end();await pg.postgres.stop();}
});
