import {createHash,randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {MappingSchema,mapItem,sourceIdentity} from '../../packages/contracts/catalog.ts';
import type {Scope} from '../../packages/contracts/catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import type {CompleteSnapshot} from './catalog.ts';
import {scoped} from './db.ts';
import {lockShop,type CatalogSourceRecord} from './catalog-sources.ts';

type Decision={
  id:string; mode:'first'|'switch'|'update'; actor:string;
  sourceId:string;version:number; mappingId:string; generation:number;
  incumbent:string|null; incumbentVersion:number|null; snapshot:CompleteSnapshot; removals:string[];
  // A replacement is a super admin's decision unless the shop's own operator made it (P2-05).
  role?:'operator'; counts?:{total:number;matched:number;added:number};
};
export type Approval=Decision & {digest:string};

// JSONB can reorder keys.
export const stable=(value:unknown)=>JSON.stringify(value,(_,v)=>
  v && typeof v==='object' && !Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)??'';
// Include the complete snapshot and exact removals in the decision.
export function pin(scope:Scope,seller:string,decision:Decision):Approval{
  const serialized=stable([scope.tenant,scope.environment,seller,decision]);
  return {...decision,digest:createHash('sha256').update(serialized).digest('hex')};
}

export async function lockedCatalog(db:PoolClient,scope:Scope,seller:string,sourceId:string,wait=false){
  const shop=await lockShop(db,scope,seller,wait);
  const catalog=(await db.query("SELECT * FROM shop_catalogs WHERE seller_id=$1 FOR UPDATE",[seller])).rows[0];
  if(!catalog)throw new AppError('catalog_not_initialized',409);
  const sources=(await db.query(`SELECT id,kind,config,state,authoritative,config_version,last_revision,last_hash,last_observed_at,last_reported_at,review
    FROM catalog_sources WHERE seller_id=$1 AND (authoritative OR id=$2) ORDER BY id FOR UPDATE`,[seller,sourceId])).rows;
  const source=sources.find(s=>s.id===sourceId),incumbent=sources.find(s=>s.authoritative);
  if(!source)throw new AppError('source_superseded',409);
  return {shop,catalog,source,incumbent};
}
export function validateApproval(scope:Scope,locked:Awaited<ReturnType<typeof lockedCatalog>>,a:Approval){
  const {source,catalog,incumbent}=locked;
  const {digest,...decision}=a;
  if(digest!==pin(scope,locked.shop.id,decision).digest||!['first','switch','update'].includes(a.mode))
    throw new AppError('preview_outdated',409);
  if(source.id!==a.sourceId||source.config_version!==a.version||!['draft','active'].includes(source.state))throw new AppError('source_superseded',409);
  if(catalog.generation!==a.generation||a.incumbent!==(incumbent?.id??null)||a.incumbentVersion!==(incumbent?.config_version??null))
    throw new AppError('preview_outdated',409);
  if(a.mode==='first' && (incumbent||catalog.generation!==0||source.state!=='draft'||a.snapshot.mode==='delta'&&!['file_upload','file_feed'].includes(source.kind)) ||
    a.mode==='switch' && (!incumbent||source.state!=='draft'||a.snapshot.mode==='delta') ||
    a.mode==='update' && (source.id!==incumbent?.id||source.state!=='active'))throw new AppError('source_superseded',409);
  // The source being replaced may have refreshed meanwhile. Say so before anyone confirms, not in the worker.
  const observed=a.snapshot.reportedAt??a.snapshot.observedAt;
  if(a.mode==='switch' && observed && [catalog.last_observed_at,catalog.last_reported_at].some(time=>time&&(source.kind==='file_upload'?Date.parse(observed)<=time.getTime():Date.parse(observed)<time.getTime())))
    throw new AppError('older_observation',409);
}
export async function checkActor(db:PoolClient,seller:string,a:Decision){
  const role=a.mode==='switch'?a.role??'super_admin':'operator';
  const valid=await db.query(`SELECT FROM operators WHERE subject=$1 AND state='approved' AND role=$2 AND ($2='super_admin' OR seller_id=$3) FOR SHARE`,[a.actor,role,seller]);
  if(!valid.rowCount)throw new AppError('approval_revoked',403);
}
export async function queueApproval(db:PoolClient,scope:Scope,seller:string,decision:Decision|Approval){
  const a='digest' in decision?decision:pin(scope,seller,decision);
  await checkActor(db,seller,a);
  const job=await db.query(`INSERT INTO jobs(tenant_id,environment,seller_id,mapping_id,source_id,source_config_version,snapshot_ref,reviewed_generation,approval)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,[scope.tenant,scope.environment,seller,a.mappingId,a.sourceId,a.version,a.id,a.generation,a]);
  return job.rows[0].id as string;
}

export async function reviewPull(pool:Pool,scope:Scope,record:CatalogSourceRecord,mappingId:string,actor:string,
  snapshot:CompleteSnapshot,generation:number,removals:string[],incumbent?:CatalogSourceRecord,own:Pick<Decision,'role'|'counts'>={}){
  return scoped(pool,scope,async db=>{
    const locked=await lockedCatalog(db,scope,record.sellerId,record.id);
    const mapping=await db.query('SELECT definition FROM mappings WHERE id=$1 AND source_id=$2 AND seller_id=$3',[mappingId,record.id,record.sellerId]);
    if(!mapping.rowCount)throw new AppError('mapping_not_found',404);
    // Persist only the approved fields. An invalid identifiable row needs just its ID for quarantine.
    const definition=MappingSchema.parse(mapping.rows[0].definition);
    const keep=Object.values(definition.fields).filter(key=>key!==undefined);
    snapshot={...snapshot,items:snapshot.items.map(row=>{
      const id=sourceIdentity(row,definition);
      try {mapItem(row,definition)}catch{return {[definition.fields.variantId]:id}}
      return definition.version===1?row:Object.fromEntries(keep.filter(key=>(row as Record<string,unknown>)[key]!==undefined).map(key=>[key,(row as Record<string,unknown>)[key]]));
    })};
    const approval=pin(scope,record.sellerId,{id:randomUUID(),sourceId:record.id,version:record.configVersion,mappingId,generation,actor,
      mode:incumbent?'switch':'first',snapshot,incumbent:incumbent?.id??null,incumbentVersion:incumbent?.configVersion??null,removals,...own});
    validateApproval(scope,locked,approval);
    if(!incumbent)return {id:await queueApproval(db,scope,record.sellerId,approval)};
    await checkActor(db,record.sellerId,approval);
    await db.query('UPDATE catalog_sources SET review=$2 WHERE id=$1',[record.id,approval]);
    return {previewId:approval.id,removals};
  });
}
// A shop states how many products it agrees to remove.
export async function confirmSwitch(pool:Pool,scope:Scope,seller:string,id:string,previewId:string,actor:string,agreed?:number){
  return scoped(pool,scope,async db=>{
    const locked=await lockedCatalog(db,scope,seller,id);
    const approval=locked.source.review as Approval|null;
    if(!approval||approval.mode!=='switch'||approval.id!==previewId||approval.actor!==actor)throw new AppError('preview_outdated',409);
    validateApproval(scope,locked,approval);
    if(agreed!==undefined&&agreed!==approval.removals.length)throw new AppError('acknowledge_removals_required',409);
    const jobId=await queueApproval(db,scope,seller,approval);
    if(locked.source.kind==='push_api'){
      const result=await db.query("UPDATE ingest_snapshots SET state='queued',outcome_code=NULL WHERE id=$1 AND source_id=$2 AND state='staged'",[approval.id,id]);
      if(!result.rowCount)throw new AppError('preview_outdated',409);
    }
    await db.query('UPDATE catalog_sources SET review=NULL WHERE id=$1',[id]);
    return {id:jobId};
  });
}
// What this operator compared and has not confirmed. Nobody else may confirm it, so nobody else is shown it.
export async function pendingSwitch(pool:Pool,scope:Scope,seller:string,actor:string){
  return scoped(pool,scope,async db=>{
    const row=(await db.query(`SELECT c.id AS "sourceId",c.kind,c.review->>'id' AS "previewId",c.review->>'mappingId' AS "mappingId",c.review->'counts' AS counts,c.review->'removals' AS removals,
        (c.review->'generation')=to_jsonb(s.generation) AND (c.review->'version')=to_jsonb(c.config_version)
          AND (c.review->>'incumbent')=i.id::text AND (c.review->'incumbentVersion')=to_jsonb(i.config_version) AS current
      FROM catalog_sources c JOIN shop_catalogs s ON s.seller_id=c.seller_id JOIN catalog_sources i ON i.seller_id=c.seller_id AND i.authoritative
      WHERE c.seller_id=$1 AND c.state='draft' AND c.review->>'role'='operator' AND c.review->>'actor'=$2 ORDER BY c.updated_at DESC,c.id LIMIT 1`,[seller,actor])).rows[0];
    if(!row)return null;
    const {removals,...review}=row as {sourceId:string;kind:string;previewId:string;mappingId:string;current:boolean;counts:{total:number;matched:number;added:number};removals:string[]};
    const examples=(await db.query(`SELECT substr(source_id,$2) AS id,item->>'title' AS title FROM variants WHERE source_id=ANY($1) ORDER BY source_id`,
      [removals.slice(0,50).map(id=>'shop:'+seller+':'+id),`shop:${seller}:`.length+1])).rows as {id:string;title:string}[];
    return {...review,removals,examples};
  });
}
