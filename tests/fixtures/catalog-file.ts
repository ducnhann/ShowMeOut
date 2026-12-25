import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {shopFixture} from './catalog-source.ts';
import type {ApiConfig} from '../../apps/api/server.ts';
import {fileFields} from '../../packages/contracts/catalog-file.ts';

export type Cells=Partial<Record<typeof fileFields[number],string>>;
export async function fileFixture(t:TestContext,apiOptions?:Partial<ApiConfig>){
  const f=await shopFixture(t,undefined,apiOptions);
  const host=new URL(f.apiOrigin).host;
  const row=(n:number,change:Cells={}):Cells=>({ma_san_pham:'P'+n,ma_bien_the:'V'+n,ten:'Áo thun '+n,gia_ban:String(100000+n),ton_kho:'con_hang',
    url:'https://shop.example/p'+n,anh:'https://shop.example/p'+n+'.jpg',...change});
  const csv=(rows:Cells[])=>[fileFields.join(','),...rows.map(r=>fileFields.map(name=>{const v=r[name]??'';return v.includes(',')?'"'+v+'"':v}).join(','))].join('\r\n')+'\r\n';
  const ago=(minutes:number)=>new Date(Date.now()-minutes*60000).toISOString();
  async function send(body:string|Buffer,{mode='partial',at=ago(1) as string|undefined,type='text/csv',auth=f.owner}={}){
    const query=new URLSearchParams({mode,...(at?{exported_at:at}:{})});
    const res=await f.api!.inject({method:'POST',url:'/admin/catalog-file?'+query,headers:{host,authorization:'Bearer '+auth,'content-type':type},payload:body});
    return {status:res.statusCode,body:res.json() as Record<string,any>};
  }
  async function upload(rows:Cells[]|string,options?:Parameters<typeof send>[1]){
    const res=await send(typeof rows==='string'?rows:csv(rows),options);
    assert.equal(res.status,201,JSON.stringify(res.body));
    return res.body.id as string;
  }
  const preview=(id:string,status=200)=>f.call(f.owner,`catalog-file/${id}/preview`,'GET',undefined,status);
  const approve=(id:string,status=200)=>f.call(f.owner,`catalog-file/${id}/approve-mapping`,'POST',{},status);
  const confirm=(id:string,body:object,status=200)=>f.call(f.owner,`catalog-file/${id}/confirm`,'POST',body,status);
  // The whole path a shop takes, without the worker.
  async function accept(rows:Cells[]|string,options?:Parameters<typeof send>[1],extra:object={}){
    const id=await upload(rows,options),p=await preview(id);
    await approve(id);
    const done=await confirm(id,{previewId:p.previewId,...(options?.mode==='full_snapshot'?{acknowledgeRemovals:p.counts.removed}:{}),...extra});
    return {id,preview:p,state:done.state as string};
  }
  const snapshot=async(id:string)=>(await f.sql('SELECT state,outcome_code,revision,history FROM ingest_snapshots WHERE id=$1',[id]))[0] as Record<string,any>;
  const variants=()=>f.sql(`SELECT split_part(source_id,':',3) AS id,(item->>'priceMinor')::int AS price,item->>'title' AS title,item->>'availability' AS stock,
    tombstone_revision IS NOT NULL AS removed,observed_at,commercial_expires_at,descriptive_expires_at FROM variants WHERE starts_with(source_id,'shop:') ORDER BY source_id`);
  return {...f,row,csv,ago,send,upload,preview,approve,confirm,accept,snapshot,variants};
}
