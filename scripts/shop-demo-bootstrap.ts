import type {Pool} from 'pg';
import {randomUUID} from 'node:crypto';
import {apiServer,type ApiConfig} from '../apps/api/server.ts';
import {scoped} from '../apps/api/db.ts';
import {enableDemoChannels} from './demo-readiness.ts';
import {enqueueImport} from '../apps/worker/jobs.ts';
import {profiles,csvFor} from '../packages/contracts/shop-demo-data.ts';
import {adapterMapping,type shopSources} from './shop-demo-sources.ts';

// Bootstrap only the pre-approved shops. This private Fastify instance never listens on a port.
export async function bootstrapShops(pool:Pool,config:Pick<ApiConfig,'scope'|'sourceKeys'|'storePolicies'|'sourceRead'|'feedRead'|'codOrders'> & {mcpEnabled?:boolean},
  shops:Awaited<ReturnType<typeof shopSources>>,mode:string,origin:string,token:string,worker:()=>Promise<unknown>){
  if(config.scope.environment!=='demo')throw Error('Requires a demo tenant');
  const existing=await scoped(pool,config.scope,async db=>{
    const args=[config.scope.tenant,config.scope.environment];
    await db.query('INSERT INTO tenants VALUES ($1,$2) ON CONFLICT DO NOTHING',args);
    await db.query('INSERT INTO catalogs(tenant_id,environment) VALUES ($1,$2) ON CONFLICT DO NOTHING',args);
    return (await db.query(`SELECT seller_id,state,visibility,owner_subject,hosted_ready,EXISTS (
      SELECT FROM variants WHERE starts_with(source_id,'shop:'||shops.seller_id||':') AND tombstone_revision IS NULL
      AND item->>'imageUrl' LIKE '%.jpg' AND commercial_expires_at > now()+interval '5 minutes') AS fresh FROM shops`)).rows;
  });
  await enableDemoChannels(pool,config.scope,{web_agent:true,claude:mode==='ready' && config.mcpEnabled===true});
  console.table(existing,['seller_id','state','visibility','fresh']);
  const pending=profiles.filter(p=>mode!=='all' && mode!==p.code && !existing.some(s=>s.seller_id===p.code&&s.fresh&&s.visibility==='live'&&(s.hosted_ready||!config.codOrders)));
  if(!pending.length)return;
  const host='bootstrap.example',boss='demo:admin';
  const app=apiServer(pool,{...config,origin:'https://'+host,issuer:'https://identity.example/',superAdminSubjects:[boss],
    authenticate:async auth=>({subject:auth!.slice(7),client:'bootstrap',scopes:['catalog:read','catalog:write']})});
  try{
    for(const p of pending){
      const owner='demo:'+p.code;
      async function call(path:string,payload?:unknown,method:'POST'|'GET'|'PUT'=payload===undefined?'GET':'POST',actor=owner,headers:Record<string,string>={}){
        const result=await app.inject({method,url:path.startsWith('/')?path:'/admin/'+path,headers:{host,authorization:'Bearer '+actor,...headers},payload:payload as object});
        if(result.statusCode>=300)throw Error(p.code+' '+path+' '+result.statusCode+' '+result.json().error);
        return result.json();
      }
      const previous=existing.find(s=>s.seller_id===p.code);
      // Its delivery settings come with the demo (seedShopSettings). Reading them tells the catalog that buyers can order here.
      if(previous&&config.codOrders)await call('shop-checkout');
      if(previous){
        if(previous.owner_subject!==owner||previous.state!=='active'||previous.visibility!=='live')
          throw Error('Incomplete fixture '+p.code+'. Reset only this demo mode: pnpm demo:shops:reset -- '+mode);
        if(p.kind==='adapter'||p.kind==='feed'){
          const mapping=(await call('mappings')).mappings[0];
          await enqueueImport(pool,config.scope,mapping.id,p.code);
          await worker();
          continue;
        }
      }else{
        await call('access/request',{shopCode:p.code,shopName:p.name,contactName:'Demo Owner',email:p.code+'@example.com',phone:'0901234567',acceptTerms:true});
        await call('platform/shops',{sellerId:p.code,state:'active'},'PUT',boss);
        if(config.codOrders)await call('shop-checkout');
      }
      const items=(await shops.catalogs[p.code]!.items())!;
      if(p.kind==='csv'||p.kind==='feed'){
        let id:string;
        if(p.kind==='csv'){
          id=(await call('catalog-file?mode=partial&exported_at='+encodeURIComponent(new Date().toISOString()),csvFor(items),'POST',owner,{'content-type':'text/csv'})).id;
        }else{
          await call('catalog-feed',{url:origin+'/demo-feed.json',mode:'full_snapshot',refreshSeconds:900},'PUT');
          const checked=await call('catalog-feed/check',{});
          if(!checked.ok)throw Error('Feed: '+checked.errorCode);
          id=checked.file.id;
        }
        const path='catalog-file/'+id;
        const preview=await call(path+'/preview');
        await call(path+'/approve-mapping',{});
        // Only the synthetic shop may attest its own fresh SELECT and CSV export above.
        await call(path+'/confirm',{previewId:preview.previewId,...(previous?{attestNewExport:true}:{}),...(preview.mode==='full_snapshot'?{acknowledgeRemovals:0}:{})});
      }else if(p.kind==='push'){
        const {key,id:keyId}=await call('ingestion-keys',{label:'TechZone'});
        const path='/ingest/v1/snapshots';
        const revision=Date.now();
        try{
          const {snapshot_id:id}=await call(path,{mode:'full_snapshot',revision,observed_at:new Date(revision).toISOString(),total:items.length},'POST',key,{'idempotency-key':randomUUID()});
          await call(path+'/'+id+'/parts/1',items.map(row=>JSON.stringify({...row,revision})).join('\n'),'PUT',key,{'content-type':'application/x-ndjson'});
          await call(path+'/'+id+'/commit',{parts:1},'POST',key);
          if(!previous)await call('ingest-snapshots/'+id+'/approve',{});
        }finally{await call('ingestion-keys/'+keyId+'/revoke',{})}
      }else{
        await call('catalog-source',{kind:'retailer_rest',origin,token},'PUT');
        const verified=await call('catalog-source/verify',{mapping:adapterMapping});
        if(!verified.ok)throw Error('Adapter: '+verified.errorCode);
        const mapping=await call('mappings',adapterMapping);
        await call('imports',{mappingId:mapping.id});
      }
      const job=await worker();
      if(previous)continue;
      const review=(await call('platform/review?shop='+p.code,undefined,'GET',boss)).selected;
      if(!review?.meeting)throw Error('No products ready for '+p.code+' '+JSON.stringify(job));
      await call('platform/review',{shop:p.code,digest:review.digest},'POST',boss);
      const before=await call('store-policies');
      await call('store-policies',{expectedRevision:before.policies.revision,shipping:p.name+' giao trong 2 ngày',returns:'Đổi trả trong 7 ngày',contact:p.code+'@example.com',faq:[]},'PUT');
      await call('shop-visibility',{state:'live',products:review.meeting});
    }
  }finally{await app.close()}
}
