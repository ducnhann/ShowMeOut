import {createHash,randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {portalFixture} from './retailer-portal.ts';
import type {ApiConfig} from '../../apps/api/server.ts';
import {loadSecretsKey} from '../../apps/api/source-secrets.ts';
import {registryResolver} from '../../apps/api/catalog-sources.ts';
import {runSourceJob} from '../../apps/worker/jobs.ts';
import {scoped} from '../../apps/api/db.ts';
import {retailerItems} from '../../packages/contracts/retailer-fixture.ts';
import {defaultMapping} from '../../packages/contracts/catalog.ts';
import type {FeedAnswer} from '../../apps/api/retailer.ts';
import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';

export async function shopFixture(t:TestContext,project:(row:typeof retailerItems[number])=>unknown=row=>row,apiOptions:Partial<ApiConfig>={}){
  const keys=loadSecretsKey({SOURCE_SECRETS_KEY:randomBytes(32).toString('base64')});
  const data={items:structuredClone(retailerItems),revision:105,observed_at:new Date().toISOString()};
  const reads:string[]=[];
  // Reads another source, such as a real adapter, in place of the fixture's rows.
  let other:((url:URL,token:string)=>Promise<unknown>)|undefined;
  const read=async (url:URL,token:string,local?:boolean)=>{
    assert.equal(local,false);
    reads.push(token);
    if(other)return other(url,token);
    if(token==='offline')throw Error('offline');
    return {...data,items:data.items.map(project),total:data.items.length,complete:true,next_cursor:null,snapshot_id:'test'};
  };
  // What the shop's scheduled file answers. Every request it got is kept.
  const feed={requests:[] as {url:string;authorization?:string;etag?:string;lastModified?:string;timeout?:number}[],answer:async():Promise<FeedAnswer>=>{throw new Error('offline')}};
  const feedRead=async(url:URL,headers:{authorization?:string;etag?:string;lastModified?:string}={},timeout?:number,local?:boolean)=>{
    assert(!local);
    feed.requests.push({url:url.href,...headers,timeout});
    return feed.answer();
  };
  const f=await portalFixture('https://operator.example',undefined,{sourceKeys:keys,sourceRead:read,feedRead,superAdminSubjects:['boss'],...apiOptions});
  // What a test opened on this fixture's PostgreSQL closes before the server stops.
  const closing:(()=>Promise<unknown>)[]=[];
  let stopped:Promise<void>|undefined;
  const close=()=>stopped??=f.close();
  t.after(async()=>{for(const end of closing)await end();await close()});
  const boss=await f.issueFor('boss'),owner=await f.issueFor('owner');
  const call=async(auth:string,path:string,method='GET',body?:unknown,status=200)=>{
    const res=await f.api!.inject({url:'/admin/'+path,headers:{host:new URL(f.apiOrigin).host,authorization:'Bearer '+auth},method:method as 'GET'|'PUT'|'POST',payload:body as object});
    assert.equal(res.statusCode,status,res.body);return res.json();
  };
  const seller='my-fashion-store',route='platform/shops/'+seller+'/catalog-source';
  await call(owner,'access/request','POST',{shopCode:seller,shopName:'Fashion Store',contactName:'Owner',email:'owner@example.com',phone:'0901234567',acceptTerms:true});
  await call(boss,'platform/shops','PUT',{sellerId:seller,state:'active'});
  // Setup only: most tests are about a shop that is already shown. The switch itself is tested in shop-visibility.test.ts.
  await scoped(f.pool,f.scope,db=>db.query("UPDATE shops SET visibility='live' WHERE seller_id=$1",[seller]));
  const registry=registryResolver(f.pool,f.scope,keys);
  const worker=()=>runSourceJob(f.pool,f.scope,{registry,read,readFeed:feedRead});
  const sql=(text:string,args:unknown[]=[])=>scoped(f.pool,f.scope,async db=>(await db.query(text,args)).rows);
  async function draft(token:string){
    const source=await call(boss,route,'PUT',{kind:'retailer_rest',config:{origin:'https://'+token+'.example'},secret:{token}});
    const mapping=await call(owner,'mappings?sourceId='+source.id,'POST',defaultMapping);
    return {source,mappingId:mapping.id};
  }
  // A Portal session for anyone, as the sign-in page would leave it. Forms are posted exactly as a browser sends them.
  function portalFor(token:string){
    const raw=randomBytes(32).toString('base64url'),csrf='csrf-'+raw.slice(0,8);
    const journal=new DatabaseSync(f.journalPath);
    journal.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires,account) VALUES(?,?,?,?,?,?)')
      .run(createHash('sha256').update(raw).digest('hex'),raw,token,csrf,Date.now()+1800000,'Synthetic shop owner');
    journal.close();
    const headers={host:'operator.example',cookie:'__Host-smo_operator='+raw};
    return {
      csrf,
      raw:async(url:string,payload:Buffer,type:string)=>f.portal!.inject({method:'POST',url,headers:{...headers,origin:'https://operator.example','content-type':type},payload}),
      page:async(url:string)=>(await f.portal!.inject({url,headers})).body,
      get:async(url:string)=>f.portal!.inject({url,headers}),
      send:async(action:string,fields:Record<string,string>,proof=csrf)=>f.portal!.inject({method:'POST',url:'/actions/'+action,
        headers:{...headers,origin:'https://operator.example','content-type':'application/x-www-form-urlencoded'},payload:new URLSearchParams({csrf:proof,...fields}).toString()})
    };
  }
  return {...f,close,keys,portalFor,registry,worker,sql,seller,route,boss,owner,call,draft,data,reads,feed,closing,use:(source:typeof other)=>{other=source}};
}
