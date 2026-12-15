import {setTimeout} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {demoRows} from './demo-catalog.ts';
import type {SourceItem} from '../packages/contracts/catalog.ts';

// A shop's own program that sends its catalog, as docs/INGESTION_API.md describes.
//   DEMO_PUSH_KEY=... PUBLIC_ORIGIN=https://... RETAILER_HOSTED_ORIGIN=https://... node --import tsx scripts/demo-push.ts full
//   ... node --import tsx scripts/demo-push.ts price <variant> <whole VND>
export async function pushCatalog(send:typeof fetch,options:{origin:string;key:string;imageOrigin:string;items?:SourceItem[];change?:{variant:string;price:number}},wait=2000){
  const revision=Date.now(),{change}=options;
  const all=options.items??demoRows('push',options.imageOrigin).map(({kich_co,mau,...r})=>({...r,tien_te:'VND',thuoc_tinh:{kich_co,mau}}));
  const rows=(change?all.filter(r=>r.ma_bien_the===change.variant).map(r=>({...r,gia_ban:String(change.price)})):all)
    .map(r=>({...r,revision}));
  if(!rows.length)throw new Error('Unknown variant. One of: '+all.map(r=>r.ma_bien_the).join(', '));
  const call=async(method:string,path:string,body?:string,type='application/json')=>{
    const res=await send(new URL('/ingest/v1/snapshots'+path,options.origin),{method,body,redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{authorization:'Bearer '+options.key,...(body===undefined?{}:{'content-type':type}),...(path?{}:{'idempotency-key':'demo-'+revision})}});
    const answer=await res.json() as Record<string,unknown>;
    if(!res.ok)throw new Error(`${method} ${path||'/'} answered ${res.status} ${String(answer.error)}`);
    return answer;
  };
  const {snapshot_id:id}=await call('POST','',JSON.stringify({mode:change?'partial':'full_snapshot',revision,observed_at:new Date(revision).toISOString(),total:rows.length}));
  await call('PUT',`/${id}/parts/1`,rows.map(r=>JSON.stringify(r)).join('\n'),'application/x-ndjson');
  let status=await call('POST',`/${id}/commit`,'{"parts":1}');
  for(let i=0;i<15&&status.state==='queued';i++){await setTimeout(wait);status=await call('GET','/'+id)}
  return status;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {DEMO_PUSH_KEY,PUBLIC_ORIGIN,RETAILER_HOSTED_ORIGIN}=process.env,[mode,variant,price]=process.argv.slice(2);
  if(!DEMO_PUSH_KEY||!PUBLIC_ORIGIN?.startsWith('https://')||!RETAILER_HOSTED_ORIGIN)throw new Error('DEMO_PUSH_KEY, PUBLIC_ORIGIN and RETAILER_HOSTED_ORIGIN are required');
  if(mode!=='full'&&!(mode==='price'&&variant&&/^\d{1,10}$/.test(price??'')))throw new Error('Use: full, or: price <variant> <whole VND>');
  console.log(JSON.stringify(await pushCatalog(fetch,{origin:PUBLIC_ORIGIN,key:DEMO_PUSH_KEY,imageOrigin:RETAILER_HOSTED_ORIGIN,
    ...(mode==='price'?{change:{variant:variant!,price:Number(price)}}:{})})));
}
