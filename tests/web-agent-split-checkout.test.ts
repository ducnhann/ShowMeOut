import {approveFixtureMapping as approveMapping} from './fixtures/channels.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {rm,mkdtemp} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {request as httpRequest} from 'node:http';
import {searchCatalog,activate} from '../apps/api/catalog.ts';
import {marketplaceRetailerItems} from '../packages/contracts/retailer-fixture.ts';
import {businessProfile} from '../apps/api/ucp.ts';
import {defaultMapping} from '../packages/contracts/catalog.ts';
import {portalFixture} from './fixtures/retailer-portal.ts';
import {setChannelPolicy} from '../apps/api/retailer-settings.ts';
import {seedRetailer} from '../apps/mock-retailer/server.ts';
import {demoClient} from '../apps/demo-client/main.ts';

// The web agent (UCP) pays one shop at a time, like the MCP view: one checkout button per shop, and pressing one creates
// that shop's checkout only. The other shop's lines stay in the open cart with no checkout and no retailer link.
test('web agent: checkout of one shop in a two-shop cart creates only that shop\'s checkout',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');let client:Awaited<ReturnType<typeof demoClient>>|undefined;
  const directory=await mkdtemp(path.join(tmpdir(),'web-agent-split-'));
  try{
    const items=marketplaceRetailerItems();await seedRetailer(f.checkoutDb!,items,3);const mapping=await approveMapping(f.pool,f.scope,defaultMapping,'web-agent-split');
    await activate(f.pool,f.scope,mapping,0,{revision:3,items,complete:true,total:items.length});
    const current=(await f.apiCall('/admin/channels')).body;await setChannelPolicy(f.pool,f.scope,{expectedRevision:current.revision,channels:{claude:true,web_agent:true}},'web-agent-split');
    const shirts=await searchCatalog(f.pool,f.scope,'ao thun xanh',10);
    const official=shirts.find(row=>row.seller?.id==='smo-official'&&row.options?.size==='M')!,pho=shirts.find(row=>row.seller?.id==='tiem-ao-pho'&&row.options?.size==='M')!;
    assert(official&&pho);
    const wire=async(origin:string,uri:string,method:string,headers:Record<string,string>={},body?:unknown)=>new Promise<{status:number;body:any;etag?:string;cookie?:string}>((resolve,reject)=>{
      const bytes=body===undefined?undefined:Buffer.from(JSON.stringify(body));
      const sent=httpRequest(origin+uri,{method,headers:{...headers,...(bytes?{'content-type':'application/json','content-length':String(bytes.length)}:{})}},response=>{
        const chunks:Buffer[]=[];response.on('data',(chunk:Buffer)=>chunks.push(chunk));response.on('end',()=>{try{const text=Buffer.concat(chunks).toString();
          resolve({status:response.statusCode!,body:String(response.headers['content-type']).includes('application/json')?JSON.parse(text):text,...(response.headers.etag?{etag:String(response.headers.etag)}:{}),...(response.headers['set-cookie']?{cookie:response.headers['set-cookie'][0]!.split(';')[0]}:{})});}catch(error){reject(error);}});response.on('error',reject);});
      sent.on('error',reject);sent.end(bytes);
    });
    const options={origin:'https://platform.example',businessProfileUrl:'https://business.example/.well-known/ucp',guestShopping:true,journalPath:path.join(directory,'journal.sqlite'),
      remote:{loadProfile:async()=>businessProfile('https://business.example',true),transport:async(address:string,method:'GET'|'POST'|'PUT',headers:Record<string,string>={},body?:unknown)=>{
        const url=new URL(address);return wire(f.apiOrigin,url.pathname+url.search,method,headers,body);}}};
    client=await demoClient(options);const origin=await client.listen({host:'127.0.0.1',port:0});
    const landing=await wire(origin,'/','GET',{host:'platform.example'}),cookie=landing.cookie!,csrf=(landing.body as string).match(/data-csrf="([^"]+)"/)![1]!;
    const headers={host:'platform.example',origin:'https://platform.example',cookie,'x-shopping-action':'json'};
    const action=(input:object)=>wire(origin,'/commerce/action','POST',headers,{csrf,...input});
    const added=await action({action:'create',key:randomUUID(),items:[{variantId:official.id,quantity:1},{variantId:pho.id,quantity:2}]});assert.equal(added.body.state,'confirmed',JSON.stringify(added.body));
    let page=(await wire(origin,'/','GET',headers)).body as string;
    assert(page.includes('value="checkout:smo-official"'));assert(page.includes('value="checkout:tiem-ao-pho"'));
    assert(!page.includes('value="checkout">'),'a two-shop cart has no single all-shops checkout button');
    const id=page.match(/data-kind="cart" data-id="([^"]+)"/)![1]!,revision=Number(page.match(/data-kind="cart"[^>]+data-revision="(\d+)"/)![1]);
    const made=await action({action:'checkout',sellerId:'tiem-ao-pho',kind:'cart',id,key:randomUUID(),expectedRevision:revision});assert.equal(made.body.state,'confirmed',JSON.stringify(made.body));
    assert.equal((await f.checkoutDb!.query('SELECT count(*)::int AS n FROM checkouts')).rows[0].n,1,'only the chosen shop has a checkout');
    assert.deepEqual((await f.checkoutDb!.query('SELECT seller_id FROM checkouts')).rows,[{seller_id:'tiem-ao-pho'}]);
    page=(await wire(origin,'/','GET',headers)).body as string;
    assert.equal((page.match(/\/shopping\/handoff\//g)??[]).length,1,'one retailer link, for the shop being paid');
    assert(page.includes('name="action" value="checkout"'),'the other shop stays in the open cart and is paid on its own');
    assert(!page.includes('Open ShowMeOut Official'),'no retailer link for the shop not yet paid');
  }finally{await client?.close();await f.close();await rm(directory,{recursive:true,force:true});}
});
