import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {shopFixture} from './catalog-source.ts';

type Row=Record<string,unknown>;
type Manifest={mode?:string;revision:number;observed_at?:string;total?:number;tombstones?:string[]};

export async function pushFixture(t:TestContext){
  const f=await shopFixture(t);
  const host=new URL(f.apiOrigin).host;
  const created=await f.call(f.owner,'ingestion-keys','POST',{label:'POS'});
  // Raw HTTP through the same server, so authentication, body limits and parsers are the real ones.
  async function http(path:string,{key=created.key as string|undefined,method='POST',body,raw,idempotency,type}:{key?:string|null;method?:string;body?:unknown;raw?:string|Buffer;idempotency?:string;type?:string}={}){
    const res=await f.api!.inject({method:method as 'POST',url:'/ingest/v1/snapshots'+path,
      headers:{host,...(key?{authorization:'Bearer '+key}:{}),...(idempotency?{'idempotency-key':idempotency}:{}),
        ...(raw!==undefined?{'content-type':type??'application/x-ndjson'}:{})},payload:raw??body as object});
    return {status:res.statusCode,body:res.json() as Record<string,any>,headers:res.headers};
  }
  const rows=(revision:number,change:(row:Row,i:number)=>Row=row=>row):Row[]=>f.data.items.map((row,i)=>change({...row,revision},i));
  const ndjson=(items:unknown[])=>items.map(row=>JSON.stringify(row)).join('\n')+'\n';
  async function open(manifest:Manifest,idempotency:string=randomUUID(),key?:string){
    // The per-key admission has its own test.
    await f.sql('UPDATE ingestion_keys SET requests=0');
    return http('',{key,idempotency,body:{mode:'full_snapshot',observed_at:new Date().toISOString(),total:0,...manifest}});
  }
  async function upload(manifest:Manifest,items:unknown[]){
    const res=await open({total:items.length,...manifest});
    assert.equal(res.status,201,JSON.stringify(res.body));
    const id=res.body.snapshot_id as string;
    if(items.length)assert.equal((await http(`/${id}/parts/1`,{method:'PUT',raw:ndjson(items)})).status,200);
    return id;
  }
  const commit=(id:string,parts=1)=>http(`/${id}/commit`,{body:{parts}});
  async function push(manifest:Manifest,items:unknown[]){
    const id=await upload(manifest,items);
    const res=await commit(id,items.length?1:0);
    assert.equal(res.status,202,JSON.stringify(res.body));
    return id;
  }
  const status=async(id:string)=>(await http('/'+id,{method:'GET'})).body;
  const approve=(id:string,expected=200)=>f.call(f.owner,`ingest-snapshots/${id}/approve`,'POST',{},expected);
  async function baseline(revision=100){
    const id=await push({revision},rows(revision));
    await approve(id);await f.worker();
    return id;
  }
  const drain=async()=>{
    for(let i=0;i<20;i++){
      await f.sql("UPDATE jobs SET available_at=now() WHERE state='pending'");
      if(await f.worker().catch(()=>true)===null)return;
    }
    throw new Error('queue did not drain');
  };
  const prices=()=>f.sql(`SELECT split_part(source_id,':',3) AS id,(item->>'priceMinor')::int AS price,tombstone_revision IS NOT NULL AS removed
    FROM variants WHERE starts_with(source_id,'shop:') ORDER BY source_id`);
  return {...f,key:created.key as string,keyId:created.id as string,sourceId:created.source_id as string,
    http,rows,ndjson,open,upload,commit,push,status,approve,baseline,drain,prices};
}
