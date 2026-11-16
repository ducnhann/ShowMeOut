import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {localPostgres} from '../scripts/local-postgres.ts';
import {database} from '../apps/api/db.ts';
import {retailerServer,seedRetailer} from '../apps/mock-retailer/server.ts';
import {channelPolicy,setChannelPolicy} from '../apps/api/retailer-settings.ts';
import {portalFixture} from './fixtures/retailer-portal.ts';
import {policySummary} from '../apps/mock-retailer/hosted.ts';
import {sellerStorePolicies} from '../apps/mock-retailer/store-policies.ts';

const write=(policies:{revision:number;shipping:string;returns:string;contact:string;faq:{question:string;answer:string}[]},changes:Record<string,unknown>={})=>{
  const {revision,...rest}=policies;return {expectedRevision:revision,...rest,...changes};
};

test('the confirm page block shows what the shop wrote, escapes it, and disappears when the shop wrote nothing',()=>{
  const block=policySummary({shipping:'Ships in 2 days',returns:'',contact:'<script>alert(1)</script>',faq:[{question:'Gift wrap?',answer:'Yes & free'}]},'Street <b>Style</b>');
  assert.match(block,/<details class="shop-policies">/);
  // The shop is named on the block and its name is escaped like every other value.
  assert.match(block,/<summary>Street &lt;b&gt;Style&lt;\/b&gt;’s terms<\/summary>/);
  assert.match(block,/<h3>Delivery<\/h3><p>Ships in 2 days<\/p>/);
  assert(!block.includes('<h3>Returns</h3>'),'a fact the shop left empty is left out');
  assert(!block.includes('<script>'));assert.match(block,/&lt;script&gt;/);
  assert.match(block,/<details><summary>Gift wrap\?<\/summary><p>Yes &amp; free<\/p><\/details>/);
  assert.equal(policySummary({shipping:' ',returns:'',contact:'',faq:[]}),'','nothing written means nothing shown');
});

test('each shop has its own terms, and a shop with none falls back to the marketplace text',{timeout:120000},async()=>{
  const pg=await localPostgres();const db=database(pg.retailerUrl);
  try{
    const street=await sellerStorePolicies(db,'street-style'),depot=await sellerStorePolicies(db,'depot-24h');
    assert.equal(street.own,true);assert.equal(depot.own,true);
    assert.match(street.policies.shipping,/Tuesdays and Fridays/);assert.match(depot.policies.shipping,/free on every order/);
    assert.notEqual(street.policies.returns,depot.policies.returns);
    assert(street.policies.faq.length&&depot.policies.faq.length);
    assert.notEqual(street.policies.faq[0]!.question,depot.policies.faq[0]!.question);
    // Six synthetic shops, six different delivery texts.
    const all=await Promise.all(['smo-official','street-style','depot-24h','urban-outlet','sneaker-hub','saigon-basics'].map(id=>sellerStorePolicies(db,id)));
    assert.equal(new Set(all.map(entry=>entry.policies.shipping)).size,6);
    assert(all.every(entry=>entry.own));
    // A shop that has published nothing reads the marketplace text instead of showing a blank page.
    const unknown=await sellerStorePolicies(db,'no-such-shop');
    assert.equal(unknown.own,false);assert.equal(unknown.policies.revision>0,true);
    assert.deepEqual(unknown.policies,(await sellerStorePolicies(db,null)).policies);
  }finally{await db.end();await pg.postgres.stop();}
});

test('retailer owns revisioned plain-text store policies behind its bearer token with enforced limits',{timeout:120000},async()=>{
  const pg=await localPostgres(),pool=database(pg.retailerUrl),token=randomUUID(),app=retailerServer(pool,token);
  try{
    await seedRetailer(pool);const origin=await app.listen({host:'127.0.0.1',port:0});
    const call=(method='GET',body?:unknown,proof:string=token)=>fetch(origin+'/commerce/store-policies',{method,headers:{authorization:'Bearer '+proof,...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
    assert.equal((await fetch(origin+'/commerce/store-policies')).status,401);
    assert.equal((await call('GET',undefined,'wrong'.repeat(8))).status,401);
    assert.equal((await call('PUT',{expectedRevision:1,shipping:'',returns:'',contact:'',faq:[]},randomUUID())).status,401);
    const seeded=await(await call()).json() as any;
    assert.equal(seeded.revision,1);assert.match(seeded.returns,/Returns within 7 days/);assert(seeded.faq.length>0&&seeded.faq.length<=10);assert.match(seeded.contact,/\.example/);
    for(const invalid of [{shipping:'x'.repeat(2001)},{returns:'x'.repeat(2001)},{contact:'x'.repeat(501)},{faq:Array.from({length:11},()=>({question:'Q',answer:'A'}))},
      {faq:[{question:'x'.repeat(201),answer:'A'}]},{faq:[{question:'Q',answer:'x'.repeat(801)}]},{faq:[{question:' ',answer:'A'}]},{faq:[{question:'Q',answer:'A',html:'<b>'}]},
      {shipping:'bell\u0007'},{extra:'field'}])
      assert.equal((await call('PUT',write(seeded,invalid))).status,400,JSON.stringify(invalid).slice(0,80));
    const update=write(seeded,{shipping:'Delivery in 2–4 days.\r\nFree from 500,000 VND.',returns:'x'.repeat(2000),contact:'<b>support@shop.example</b>',faq:Array.from({length:10},(_,index)=>({question:'Question '+index,answer:'Answer '+index}))});
    const saved=await call('PUT',update);assert.equal(saved.status,200);
    const after=await saved.json() as any;assert.equal(after.revision,2);assert.equal(after.shipping,'Delivery in 2–4 days.\nFree from 500,000 VND.');assert.equal(after.contact,'<b>support@shop.example</b>');assert.equal(after.faq.length,10);
    const stale=await call('PUT',update);assert.equal(stale.status,409);assert.deepEqual(await stale.json(),{error:'store_policies_conflict'});
    const adminUrl=new URL(pg.adminUrl);adminUrl.pathname='/showmeout_retailer';const admin=database(adminUrl.href);
    try{const migration=await readFile(new URL('../migrations/007-retailer-store-policies.sql',import.meta.url),'utf8');await admin.query(migration);await admin.query(migration);}finally{await admin.end();}
    assert.deepEqual(await(await call()).json(),after);
  }finally{await app.close();await pool.end();await pg.postgres.stop();}
});

test('admin store policies need a bound operator with read or write scope and report not_configured without a retailer',{timeout:120000},async()=>{
  const f=await portalFixture();
  try{
    const put=(proof:string)=>fetch(f.apiOrigin+'/admin/store-policies',{method:'PUT',headers:{authorization:'Bearer '+proof,'content-type':'application/json'},body:JSON.stringify({expectedRevision:1,shipping:'',returns:'',contact:'',faq:[]})});
    assert.deepEqual((await f.apiCall('/admin/store-policies')).body,{state:'not_configured'});
    assert.deepEqual((await f.apiCall('/admin/store-policies',undefined,f.readToken)).body,{state:'not_configured'});
    assert.equal((await f.apiCall('/admin/store-policies',undefined,f.foreignToken)).status,403);
    assert.equal((await fetch(f.apiOrigin+'/admin/store-policies')).status,401);
    assert.equal((await put(f.readToken)).status,403);assert.equal((await put(f.foreignToken)).status,403);
    const missing=await put(f.token);assert.equal(missing.status,409);assert.deepEqual(await missing.json(),{error:'store_policies_not_configured'});
    const login=await f.portal!.inject({url:'/login',headers:{host:'operator.example'}}),cookie=String(login.headers['set-cookie']).split(';')[0]!;
    const page=await f.portal!.inject({url:'/policies',headers:{host:'operator.example',cookie}});
    assert.equal(page.statusCode,200);assert.match(page.body,/Retailer store policies not configured/);assert(!page.body.includes('Save store policies'));
    assert.match(page.body,/<a href="\/policies" aria-current="page">Store policies<\/a>/);
  }finally{await f.close();}
});

test('operator edits store policies in the portal with CSRF, revision and escaping; Claude reads them through get_store_policies',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');const client=new Client({name:'store-policies',version:'1'});
  try{
    const put=(proof:string,body:unknown)=>fetch(f.apiOrigin+'/admin/store-policies',{method:'PUT',headers:{authorization:'Bearer '+proof,'content-type':'application/json'},body:JSON.stringify(body)});
    const first=await f.apiCall('/admin/store-policies',undefined,f.readToken);assert.equal(first.status,200);assert.equal(first.body.state,'connected');assert.equal(first.body.policies.revision,1);
    const hostile='<script>alert(1)</script> "quoted" & \'single\'';
    assert.equal((await put(f.readToken,write(first.body.policies,{contact:hostile}))).status,403);
    const saved=await put(f.token,write(first.body.policies,{contact:hostile,faq:[{question:'</textarea><img src=x>',answer:'Answer'}]}));assert.equal(saved.status,200);
    const savedBody=await saved.json() as any;assert.equal(savedBody.policies.revision,2);
    assert.equal((await put(f.token,write(first.body.policies))).status,409);

    const headers={host:'operator.example'},login=await f.portal!.inject({url:'/login',headers}),cookie=String(login.headers['set-cookie']).split(';')[0]!;
    const page=await f.portal!.inject({url:'/policies',headers:{...headers,cookie}});
    assert.equal(page.statusCode,200);assert.match(page.body,/Save store policies/);assert.match(page.body,/Revision 2/);assert.match(page.body,/name="expectedRevision" value="2"/);
    assert(!page.body.includes('<script>alert'));assert(page.body.includes('&lt;script&gt;alert(1)&lt;/script&gt; &quot;quoted&quot; &amp; &#39;single&#39;'));
    assert(!page.body.includes('</textarea><img'));assert(page.body.includes('value="&lt;/textarea&gt;&lt;img src=x&gt;"'));
    for(const secret of [f.checkoutProof,f.token,f.sourceToken])assert(!page.body.includes(secret));

    const form=(fields:Record<string,string>,csrf=f.csrf)=>f.portal!.inject({method:'POST',url:'/actions/store-policies',headers:{...headers,cookie,origin:'https://operator.example','content-type':'application/x-www-form-urlencoded'},payload:new URLSearchParams({csrf,...fields}).toString()});
    const longText='Free returns within 7 days. '.repeat(64).slice(0,2000);
    const valid={expectedRevision:'2',shipping:'Delivery in 2–4 days.\r\nFee set by each seller.',returns:longText,contact:'support@demo-shop.example',question0:'Do you deliver to my door?',answer0:'Yes, nationwide.',question1:'',answer1:'',question3:'Can I change the size?',answer3:'Within 7 days.'};
    assert.equal((await form(valid,'forged')).statusCode,403);
    assert.equal((await form({...valid,source:'https://evil.example'})).statusCode,400);
    assert.equal((await form({...valid,question10:'Q',answer10:'A'})).statusCode,400);
    const half=await form({...valid,question2:'Only a question'});assert.equal(half.statusCode,400);assert.match(half.body,/Reload store policies/);
    assert.equal((await form({...valid,contact:'x'.repeat(501)})).statusCode,400);
    const ok=await form(valid);assert.equal(ok.statusCode,302);assert.equal(ok.headers.location,'/policies#store-policies');
    const conflict=await form(valid);assert.equal(conflict.statusCode,409);assert.match(conflict.body,/store_policies_conflict/);assert.match(conflict.body,/this response does not confirm a save/);
    const stored=await(await fetch(f.checkoutOrigin+'/commerce/store-policies',{headers:{authorization:'Bearer '+f.checkoutProof}})).json() as any;
    assert.deepEqual(stored,{revision:3,shipping:'Delivery in 2–4 days.\nFee set by each seller.',returns:longText,contact:'support@demo-shop.example',faq:[{question:'Do you deliver to my door?',answer:'Yes, nationwide.'},{question:'Can I change the size?',answer:'Within 7 days.'}]});

    await client.connect(new StreamableHTTPClientTransport(new URL(f.apiOrigin+'/mcp')));
    assert.match(client.getInstructions()??'',/get_store_policies/);
    const listed=(await client.listTools()).tools.find(tool=>tool.name==='get_store_policies');
    assert(listed);assert.equal(listed.annotations?.readOnlyHint,true);assert(listed.inputSchema.properties?.shoppingSession);assert.equal(listed._meta,undefined);
    const call=async(args:Record<string,unknown>={})=>client.callTool({name:'get_store_policies',arguments:args});
    // A new scope starts with the Claude channel closed: nothing is exposed until the retailer opens it.
    const closed=await call();assert.equal(closed.isError,true);assert.equal((closed.content as {text:string}[])[0]!.text,'channel_disabled');
    await setChannelPolicy(f.pool,f.scope,{expectedRevision:(await channelPolicy(f.pool,f.scope)).revision,channels:{claude:true,web_agent:false}},'store-policies-test');
    const open=await call();assert(!open.isError,JSON.stringify(open));
    assert.deepEqual(open.structuredContent,stored);
    const texts=(open.content as {text:string}[]).map(entry=>entry.text);assert.deepEqual(JSON.parse(texts[0]!),stored);assert.match(texts[1]!,/revision 3/);
    assert.equal((await call({shoppingSession:'P'.repeat(43)})).isError,true);
    const session=JSON.parse(((await client.callTool({name:'start_shopping_session',arguments:{}})).content as {text:string}[])[0]!.text).shoppingSession;
    assert.deepEqual((await call({shoppingSession:session})).structuredContent,stored);
  }finally{await client.close();await f.close();}
});

test('the web agent reads the same store policies over the UCP endpoint, behind the platform and web agent channel gates',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');
  try{
    const {storePoliciesCall}=await import('../apps/demo-client/ucp.ts');
    const platformProfileUrl='https://platform.example/.well-known/ucp',agent={'ucp-agent':`profile="${platformProfileUrl}"`,'request-id':randomUUID()};
    const get=(headers:Record<string,string>,query='')=>fetch(f.apiOrigin+'/ucp/store-policies'+query,{headers});
    const stored=await(await fetch(f.checkoutOrigin+'/commerce/store-policies',{headers:{authorization:'Bearer '+f.checkoutProof}})).json() as any;
    // A new scope starts with the web agent channel closed.
    const closed=await get(agent);assert.equal(closed.status,403);assert.match(await closed.text(),/channel_disabled/);
    await setChannelPolicy(f.pool,f.scope,{expectedRevision:(await channelPolicy(f.pool,f.scope)).revision,channels:{claude:false,web_agent:true}},'store-policies-ucp');
    const open=await get(agent);assert.equal(open.status,200);assert.equal(open.headers.get('cache-control'),'no-store');assert.deepEqual(await open.json(),stored);
    assert.equal((await get({...agent,'ucp-agent':'profile="https://evil.example/.well-known/ucp"'})).status,400);
    assert.equal((await get({'ucp-agent':agent['ucp-agent']})).status,400);
    assert.equal((await get(agent,'?revision=1')).status,400);
    // The client negotiates the endpoint from the business profile, then validates the policy text it gets back.
    const transport=async(url:string,method:string,headers:Record<string,string>)=>{const response=await fetch(url,{method,headers});return {status:response.status,body:await response.json()};};
    const loadProfile=async()=>(await fetch(f.apiOrigin+'/.well-known/ucp')).json();
    const read=await storePoliciesCall({businessProfileUrl:f.apiOrigin+'/.well-known/ucp',platformProfileUrl,transport:transport as any,loadProfile:loadProfile as any});
    assert.deepEqual(read,stored);
  }finally{await f.close();}
});
