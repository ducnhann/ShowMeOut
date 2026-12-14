import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {defaultMapping,MappingSchema,sourceIdentity,SourcePageSchema,type Scope,type Mapping} from '../../packages/contracts/catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {briefLocks,scoped} from './db.ts';
import {confirmSwitch,reviewPull} from './source-approval.ts';
import {currentGeneration,preview,shopOfferId,shopSourcePrefix,type CompleteSnapshot} from './catalog.ts';
import {SourceInput,sourceAudit,type Registry} from './catalog-sources.ts';
import {readJson,fetchSnapshot} from './retailer.ts';
import type {Principal} from './auth.ts';

const route='/admin/platform/shops/:shop/catalog-source';
const params=z.strictObject({shop:z.string().regex(/^[a-z0-9][a-z0-9-]{2,39}$/)});
const query=z.strictObject({sourceId:z.uuid().optional()});

export const compareSnapshot=(pool:Pool,scope:Scope,seller:string,data:CompleteSnapshot,mapping:Mapping)=>scoped(pool,scope,db=>compareRows(db,seller,data,mapping));
export async function compareRows(db:PoolClient,seller:string,data:Pick<CompleteSnapshot,'items'|'revision'>,mapping:Mapping){
  const prefix=shopSourcePrefix(seller);
  const known=new Map((await db.query("SELECT source_id,item->>'productId' AS product,tombstone_revision IS NOT NULL AS gone FROM variants WHERE starts_with(source_id,$1)",[prefix])).rows
    .map(row=>[row.source_id as string,row as {product:string;gone:boolean}]));
  const current=new Set([...known].filter(([,row])=>!row.gone).map(([id])=>id));
  const incoming=new Set<string>(),errors:{row:number;code:string}[]=[];
  let invalid=0,matched=0;
  // The whole snapshot is refused for these, while any other bad row is only quarantined.
  let refusal:string|undefined;
  const rows=preview(data.items,mapping);
  for(const [i,row] of rows.entries()){
    let code=row.issue;
    try {
      const id=prefix+sourceIdentity(data.items[i],mapping);
      if(incoming.has(id))code='duplicate_variant';
      else {
        incoming.add(id);
        if(current.has(id))matched++;
        const before=known.get(id);
        if(row.item&&before?.gone)code='deleted_identifier';
        else if(row.item&&before&&before.product!==shopOfferId(row.item.productId,seller))code='product_changed';
      }
    } catch {code='unidentifiable_record'}
    if(row.item && row.item.sourceRevision>data.revision)code='inconsistent_revision';
    if(code&&['duplicate_variant','unidentifiable_record','inconsistent_revision','deleted_identifier','product_changed'].includes(code))refusal??=code;
    if(code){invalid++;if(errors.length<20)errors.push({row:i+1,code})}
  }
  const removals=[...current].filter(id=>!incoming.has(id)).map(id=>id.slice(prefix.length)).sort();
  if(invalid===rows.length)refusal??='no_valid_rows';
  return {removals,refusal,ok:!invalid&&!refusal,valid:rows.length-invalid,invalid,errors,matched,only_in_current:current.size-matched,only_in_new:incoming.size-matched};
}

export function registerPlatformSources(app:FastifyInstance,pool:Pool,scope:Scope,superAdmin:(r:FastifyRequest)=>Principal,
  registry?:Registry,read=readJson) {
  function context(request:FastifyRequest){
    const p=superAdmin(request);
    const {shop}=params.parse(request.params),{sourceId}=query.parse(request.query);
    if(!registry)throw new AppError('source_registry_unavailable',503);
    return {shop,sourceId,actor:p.client+':'+p.subject,registry};
  }
  app.get(route,async request=>{
    const {shop,sourceId,registry}=context(request);
    const source=await registry.getSource(shop,sourceId);
    if(!source)throw new AppError('source_not_found',404);
    return source;
  });
  app.put(route,async request=>{
    const {shop,sourceId,actor,registry}=context(request);
    const input=SourceInput.parse(request.body);
    // Only an explicit ID may change an existing draft or its secret.
    if(!sourceId)return registry.createSource(shop,input,actor);
    const source=await registry.getSource(shop,sourceId);
    if(!source)throw new AppError('source_not_found',404);
    return registry.updateSource(source,input,actor);
  });
  app.post(route+'/confirm',async request=>{
    const {shop,sourceId}=context(request);
    const {previewId,acknowledgeRemovals}=z.strictObject({previewId:z.uuid(),acknowledgeRemovals:z.literal(true)}).parse(request.body);
    if(!sourceId||!acknowledgeRemovals)throw new AppError('invalid_input');
    return confirmSwitch(pool,scope,shop,sourceId,previewId,superAdmin(request).subject);
  });
  for(const action of ['test','verify'] as const)app.post(route+'/'+action,async request=>{
    const {shop,sourceId,actor,registry}=context(request);
    const {mapping,mappingId}=z.strictObject({mapping:MappingSchema.optional(),mappingId:z.uuid().optional()}).parse(request.body??{});
    const source=await registry.getSource(shop,sourceId);
    if(!source)throw new AppError('source_not_found',404);
    const run=async()=>{
      const from=await registry.resolveSource(source.id,shop,source.configVersion);
      if(from.kind!=='retailer_rest')throw new AppError('unsupported_source_kind');
      if(!from.secret)throw new AppError('source_credentials_missing');
      const {origin}=from.config,{token}=from.secret;
      if(action==='test'){
        const page=SourcePageSchema.parse(await read(new URL('/catalog/snapshot',origin),token,!!from.localDemo));
        const fields=[...new Set(page.items.flatMap(x=>x && typeof x==='object'?Object.keys(x):[]))]
          .filter(k=>/^[a-zA-Z_][a-zA-Z_0-9]{0,63}$/.test(k)&&!k.includes(token)).slice(0,100);
        return {ok:true,total:page.total,fields};
      }
      const generation=await currentGeneration(pool,scope,shop);
      const incumbent=await registry.incumbent(shop);
      const approved=mappingId?await scoped(pool,scope,async db=>(await db.query('SELECT definition FROM mappings WHERE id=$1 AND seller_id=$2 AND source_id=$3',[mappingId,shop,source.id])).rows[0]):undefined;
      if(mappingId&&!approved)throw new AppError('mapping_not_found',404);
      const data=await fetchSnapshot(origin,token,!!from.localDemo,read);
      const comparison=await compareSnapshot(pool,scope,shop,data,approved?MappingSchema.parse(approved.definition):mapping??defaultMapping);
      if(!mappingId||!comparison.ok||generation===undefined||source.authoritative||!incumbent)return comparison;
      const receipt=await reviewPull(pool,scope,source,mappingId,superAdmin(request).subject,data,generation,comparison.removals,incumbent);
      return {...comparison,...receipt};
    };
    const result=await run().catch((e:unknown)=>({ok:false,errorCode:e instanceof AppError?e.code:'invalid_snapshot'}));
    await scoped(pool,scope,async db=>{
      await briefLocks(db);
      const valid=await db.query('SELECT FROM catalog_sources WHERE seller_id=$1 AND id=$2 AND config_version=$3 FOR SHARE',[shop,source.id,source.configVersion]);
      if(!valid.rowCount)throw new AppError('source_superseded',409);
      await sourceAudit(db,scope,source,actor,action+(result.ok?'_ok':'_failed'));
    });
    return result;
  });
}
