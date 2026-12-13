import {createHash,randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {defaultMapping,mapItem,observationSchema,type CatalogItem,type Scope} from '../../packages/contracts/catalog.ts';
import {FileColumnsSchema,fileLimits,mapFileRow,mapJsonRow,parseCsv,templateColumns,type FileColumns,type FileError,type FileRow} from '../../packages/contracts/catalog-file.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {scoped} from './db.ts';
import {reading,sourceAudit} from './catalog-sources.ts';
import {lockedCatalog,pin,queueApproval,stable,validateApproval} from './source-approval.ts';
import {shopOfferId,shopSourcePrefix,type CompleteSnapshot,type FeedState} from './catalog.ts';
import {manualSource} from './ingest.ts';
import {missingBaseline} from '../worker/staged.ts';
import {standardMapping} from './ingest-admin.ts';
import {logRefused,ROW_ERRORS} from './sync-runs.ts';

const digest=(value:unknown)=>createHash('sha256').update(stable(value)).digest('hex');
const EXAMPLES=50;
type Locked=Awaited<ReturnType<typeof lockedCatalog>>;
type Staged=Record<string,any>;
type Example={id:string;title:string;price:number|null;url?:string;was?:number|null};

// Columns the shop saved, or the template's own when the file uses them.
function columnsFor(saved:unknown,headers:string[]):FileColumns|undefined{
  const fits=(map:FileColumns)=>Object.values(map.columns).every(name=>name===undefined||headers.includes(name));
  const own=FileColumnsSchema.safeParse(saved);
  if(own.success&&fits(own.data))return own.data;
  const names=Object.entries(templateColumns.columns).filter(([,name])=>headers.includes(name!));
  const template=FileColumnsSchema.safeParse({...templateColumns,columns:Object.fromEntries(names)});
  return template.success?template.data:undefined;
}
const facts=(item:CatalogItem)=>{const {productId:_,variantId:__,seller:___,sourceRevision:____,...rest}=item;return rest};

// What the file would change, against the catalog as it is under the caller's lock. The worker's own checks still decide.
export async function compareFile(db:PoolClient,locked:Locked,s:Staged){
  const {shop,source,catalog,incumbent}=locked;
  const columns=columnsFor(source.config.fileColumns,s.file.headers);
  if(!columns)throw new AppError('columns_required',409);
  const prefix=shopSourcePrefix(shop.id),full=s.mode==='full_snapshot';
  const current=new Map((await db.query('SELECT source_id,item,tombstone_revision FROM variants WHERE starts_with(source_id,$1)',[prefix])).rows
    .map(row=>[row.source_id.slice(prefix.length) as string,row as {item:CatalogItem;tombstone_revision:string|null}]));
  // A scheduled feed brings its rows along. An upload, and the first preview of a feed, were stored.
  const raw=(s.rows??(await db.query('SELECT rows FROM ingest_parts WHERE snapshot_id=$1 ORDER BY n',[s.id])).rows.flatMap(part=>part.rows)) as [number,...string[]][];
  const errors:FileError[]=[...s.file.errors],mapped=raw.map(([row,...cells])=>({row,...(s.file.format==='json'?mapJsonRow(cells[0]):mapFileRow(s.file.headers,cells,columns))}));
  // What the file itself says, whatever the catalog makes of it.
  const rows=digest([mapped.map(m=>stable(m.item??{id:m.id??null})).sort(),s.file.errors.length]);
  const times=new Map<string,number>();
  for(const {id} of mapped)if(id)times.set(id,(times.get(id)??0)+1);
  const items=new Map<string,FileRow|{ma_bien_the:string}>(),invalid=new Set<string>();
  let invalidRows=s.file.errors.length,unidentified=s.file.errors.length;
  const groups={new:[] as Example[],updated:[] as Example[],unchanged:[] as Example[]};
  for(const {row,id,item,errors:found} of mapped){
    const known=id===undefined?undefined:current.get(id);
    const problems=[...found];
    if(id&&times.get(id)!>1)problems.push({field:'ma_bien_the',code:'duplicate_variant'});
    if(known&&known.tombstone_revision!==null)problems.push({field:'ma_bien_the',code:'deleted_identifier'});
    else if(known&&item&&known.item.productId!==shopOfferId(item.ma_san_pham,shop.id))problems.push({field:'ma_san_pham',code:'product_changed'});
    if(!id)unidentified++;
    if(problems.length){
      invalidRows++;
      for(const p of problems)errors.push({row,...(p.field?{field:p.field}:{}),code:p.code});
      // Quarantined: counted as present, so a full replacement does not remove it and its last accepted facts stay.
      if(id){items.set(id,{ma_bien_the:id});invalid.add(id)}
      continue;
    }
    items.set(id!,item!);
    const next=facts(mapItem({...item!,revision:0})),before=known&&facts(known.item);
    // An undated file cannot change price or stock of a known variant.
    if(!s.observed_at&&before)Object.assign(next,{priceMinor:before.priceMinor,availability:before.availability},before.delivery?{delivery:before.delivery}:{});
    const group=!before?'new':stable(before)===stable(next)?'unchanged':'updated';
    groups[group].push({id:id!,title:next.title.slice(0,80),...(!s.observed_at&&!before?{price:null,url:next.url}:{price:next.priceMinor}),...(group==='updated'?{was:before!.priceMinor}:{})});
  }
  const live=[...current].filter(([,row])=>row.tombstone_revision===null);
  const removed=full?live.filter(([id])=>!items.has(id)).sort(([a],[b])=>a<b?-1:1):[];
  const removals=removed.map(([id])=>id);
  const valid=items.size-invalid.size;
  const content=digest([s.mode,[...items.values()].sort((a,b)=>a.ma_bien_the<b.ma_bien_the?-1:1)]);
  const accepted=(await db.query(`SELECT p.content_hash,p.observed_at FROM ingest_snapshots p JOIN catalog_sources c ON c.id=p.source_id
    WHERE c.seller_id=$1 AND p.origin IN ('file_upload','file_feed') AND p.state='active' ORDER BY p.terminal_at DESC`,[shop.id])).rows;
  const repeats=accepted.filter(row=>row.content_hash===content);
  const last=[catalog.last_observed_at,source.last_observed_at,catalog.last_reported_at,source.last_reported_at].filter(Boolean).map(Number);
  const blockers:string[]=[];
  if(!valid)blockers.push('no_valid_rows');
  // Their variants cannot be named, so a replacement could remove one of them by mistake.
  if(full&&unidentified)blockers.push('unidentified_rows');
  if(live.length-removed.length+groups.new.length>fileLimits.rows)blockers.push('catalog_too_large');
  if(s.observed_at&&last.some(time=>source.kind==='file_upload'?s.observed_at.getTime()<=time:s.observed_at.getTime()<time))blockers.push('older_observation');
  if(!s.observed_at&&repeats.length)blockers.push('undated_replay');
  if(!full&&await missingBaseline(db,source.id))blockers.push('full_baseline_required');
  // Only a whole uploaded file can be compared and switched to by a super admin.
  if(incumbent&&incumbent.id!==source.id&&source.kind==='file_feed')blockers.push('replacement_required');
  else if(incumbent&&incumbent.id!==source.id){
    if(!full)blockers.push('full_file_required_to_replace');
    if(invalidRows)blockers.push('invalid_replacement');
  }
  // The shop must say that an identical file really is a new export. The system cannot check that.
  // Any accepted file counts, not only the last one: an old price list sent again is still old.
  const repeated=source.kind==='file_upload'&&s.observed_at&&repeats[0]?{observedAt:repeats[0].observed_at?.toISOString()??null}:null;
  const binding=digest([shop.id,s.id,s.mode,s.observed_at,columns,source.id,source.config_version,catalog.generation,incumbent?.id,content,
    groups.new.map(e=>e.id),groups.updated.map(e=>e.id),removals,blockers,repeated]);
  errors.sort((a,b)=>a.row-b.row);
  const ids=new Map(mapped.map(m=>[m.row,m.id]));
  return {items:[...items.values()],rows,content,binding,removals,errors,
    // For the import history, which is read long after the file is gone.
    rowErrors:errors.slice(0,ROW_ERRORS).map(e=>{const id=ids.get(e.row);return id===undefined?e:{...e,id}}),blockers,repeated,
    counts:{rows:s.total,valid,existing:groups.updated.length+groups.unchanged.length,new:groups.new.length,updated:groups.updated.length,
      unchanged:groups.unchanged.length,removed:removals.length,invalid:invalidRows},
    examples:{new:groups.new.slice(0,EXAMPLES),updated:groups.updated.slice(0,EXAMPLES),unchanged:groups.unchanged.slice(0,EXAMPLES),
      removed:removed.slice(0,EXAMPLES).map(([id,row])=>({id,title:row.item.title.slice(0,80),price:row.item.priceMinor}))}};
}
export function fileSnapshot(s:Staged,items:Awaited<ReturnType<typeof compareFile>>['items'],revision:number,feed?:FeedState):CompleteSnapshot{
  const data={family:'manual' as const,...(feed?{feed}:{}),complete:true as const,total:items.length,revision,receivedAt:s.created_at.toISOString() as string,
    ...(s.observed_at?{observedAt:s.observed_at.toISOString() as string}:{}),items:items.map(item=>({...item,revision}))};
  return s.mode==='partial'?{...data,mode:'delta',tombstones:[]}:{...data,mode:'full_snapshot'};
}

const approved=async(db:PoolClient,source:Staged)=>(await db.query('SELECT id FROM mappings WHERE source_id=$1 AND seller_id=$2 AND definition=$3::jsonb ORDER BY approved_at DESC LIMIT 1',
  [source.id,source.seller_id,defaultMapping])).rows[0]?.id as string|undefined;
const event=(actor:string,action:string,extra:object={})=>JSON.stringify({action,at:new Date().toISOString(),actor:createHash('sha256').update(actor).digest('hex'),...extra});
export async function describeFile(db:PoolClient,s:Staged){
  const source=(await db.query('SELECT * FROM catalog_sources WHERE id=$1',[s.source_id])).rows[0] as Staged;
  return {id:s.id,state:s.state,outcomeCode:s.outcome_code,mode:s.mode,exportedAt:s.observed_at,uploadedAt:s.created_at,total:s.total,
    headers:s.file.headers,columns:columnsFor(source.config.fileColumns,s.file.headers)??null,errorCount:s.file.errors.length,errors:s.file.errors.slice(0,EXAMPLES),
    mappingApproved:!!await approved(db,source),fixedColumns:s.file.format==='json'};
}
// A confirmed file is bound to the catalog it was compared with. Finish it before starting another.
async function idle(db:PoolClient,sourceId:string){
  if((await db.query("SELECT FROM ingest_snapshots WHERE source_id=$1 AND state IN ('queued','blocked')",[sourceId])).rowCount)
    throw new AppError('import_in_progress',409);
}
// Keeps a file that was read but not yet confirmed, in place of an earlier one. The caller holds the shop lock.
export async function stageFile(db:PoolClient,scope:Scope,source:Staged,f:{origin:'file_upload'|'file_feed';mode:string;observed:Date|null;total:number;rows:unknown[][];hash:string;
  file:object;actor:string;receivedAt?:Date}){
  await idle(db,source.id);
  await logRefused(db,(await db.query(`UPDATE ingest_snapshots SET state='rejected',outcome_code='replaced_by_upload',terminal_at=now()
    WHERE source_id=$1 AND origin=$2 AND state IN ('staged','previewed','confirmed') RETURNING id`,[source.id,f.origin])).rows.map(r=>r.id));
  const s=(await db.query(`INSERT INTO ingest_snapshots(tenant_id,environment,source_id,source_config_version,origin,idempotency_key,request_hash,
    mode,observed_at,total,state,file,history,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'staged',$11,$12,coalesce($13,clock_timestamp())) RETURNING *`,
    [scope.tenant,scope.environment,source.id,source.config_version,f.origin,randomUUID(),f.hash,f.mode,f.observed,f.total,
      JSON.stringify(f.file),'['+event(f.actor,f.origin==='file_feed'?'fetch':'upload',{exportTime:f.observed?'declared':'unknown'})+']',f.receivedAt])).rows[0] as Staged;
  for(let n=0;n*1000<f.rows.length;n++){
    const rows=JSON.stringify(f.rows.slice(n*1000,(n+1)*1000));
    await db.query('INSERT INTO ingest_parts VALUES($1,$2,$3,$4,$5,$6)',[scope.tenant,scope.environment,s.id,n+1,createHash('sha256').update(rows).digest('hex'),rows]);
  }
  return s;
}

export function registerCatalogFile(app:FastifyInstance,pool:Pool,scope:Scope,operator:(r:FastifyRequest)=>{seller:string;actor:string}){
  const path='/admin/catalog-file';
  app.addContentTypeParser('text/csv',{parseAs:'buffer'},(_req,body,done)=>done(null,body));
  // The Portal's outbound client speaks JSON only, so the same text is also accepted as one JSON string. Escaping can double its size.
  app.post(path,{bodyLimit:2*fileLimits.bytes+2},async(req,reply)=>{
    const {seller,actor}=operator(req);
    const {mode,exported_at}=z.strictObject({mode:z.enum(['partial','full_snapshot']).default('partial'),
      // Required and never assumed: the price of every row depends on it.
      exported_at:z.union([z.literal('unknown'),observationSchema])}).parse(req.query);
    const observed=exported_at==='unknown'?null:new Date(exported_at);
    if(observed&&observed.getTime()>Date.now())throw new AppError('export_time_in_future');
    if(typeof req.body!=='string'&&!Buffer.isBuffer(req.body))throw new AppError('csv_required',415);
    const file=parseCsv(req.body),hash=createHash('sha256').update(req.body).digest('hex');
    return scoped(pool,scope,async db=>{
      const source=await manualSource(db,scope,seller,'file_upload',actor);
      const s=await stageFile(db,scope,source,{origin:'file_upload',mode,observed,total:file.rows.length+file.errors.length,rows:file.rows.map(r=>[r.row,...r.cells]),hash,
        file:{headers:file.headers,errors:file.errors},actor});
      reply.code(201);
      return describeFile(db,s);
    });
  });
  app.get(path,async req=>scoped(pool,scope,async db=>{
    const {seller}=operator(req);
    const s=(await db.query(`SELECT s.* FROM ingest_snapshots s JOIN catalog_sources c ON c.id=s.source_id
      WHERE c.seller_id=$1 AND s.origin='file_upload' ORDER BY s.created_at DESC LIMIT 1`,[seller])).rows[0];
    if(!s)return {file:null};
    return {file:await describeFile(db,s)};
  }));

  async function open(db:PoolClient,req:FastifyRequest,states=['staged','previewed']){
    const {seller,actor}=operator(req);
    const {id}=z.object({id:z.uuid()}).parse(req.params);
    const found=(await db.query(`SELECT s.source_id FROM ingest_snapshots s JOIN catalog_sources c ON c.id=s.source_id
      WHERE s.id=$1 AND c.seller_id=$2 AND s.origin IN ('file_upload','file_feed')`,[id,seller])).rows[0];
    if(!found)throw new AppError('file_not_found',404);
    const locked=await lockedCatalog(db,scope,seller,found.source_id);
    const s=(await db.query('SELECT *,expires_at<=now() AS expired FROM ingest_snapshots WHERE id=$1 FOR UPDATE',[id])).rows[0] as Staged;
    if(states.includes(s.state)){
      if(s.expired&&s.state!=='confirmed')throw new AppError('upload_expired',409);
      if(s.source_config_version!==locked.source.config_version)throw new AppError('source_superseded',409);
    }
    return {s,locked,seller,actor};
  }
  const editable=(s:Staged)=>{if(!['staged','previewed'].includes(s.state))throw new AppError('file_already_decided',409)};

  app.put(path+'/:id/columns',async req=>scoped(pool,scope,async db=>{
    const {s,locked,seller,actor}=await open(db,req);
    editable(s);
    const columns=FileColumnsSchema.parse(req.body),names=Object.values(columns.columns).filter(n=>n!==undefined);
    if(names.some(name=>!s.file.headers.includes(name)))throw new AppError('missing_columns');
    if(stable(locked.source.config.fileColumns)===stable(columns))return {saved:true};
    await idle(db,locked.source.id);
    const version=(await db.query(`UPDATE catalog_sources SET config=jsonb_set(config,'{fileColumns}',$2),config_version=config_version+1,updated_at=now()
      WHERE id=$1 RETURNING config_version`,[locked.source.id,JSON.stringify(columns)])).rows[0].config_version;
    // This file follows its own column change. The old preview does not.
    await db.query("UPDATE ingest_snapshots SET source_config_version=$2,state='staged',preview=NULL WHERE id=$1",[s.id,version]);
    await sourceAudit(db,scope,{id:locked.source.id,sellerId:seller,state:locked.source.state},actor,'columns');
    return {saved:true};
  }));
  app.post(path+'/:id/approve-mapping',async req=>scoped(pool,scope,async db=>{
    const {s,locked,seller,actor}=await open(db,req);
    editable(s);
    if(s.state!=='previewed')throw new AppError('preview_required',409);
    return {mappingId:await standardMapping(db,scope,seller,locked.source.id,actor)};
  }));
  app.get(path+'/:id/preview',async req=>scoped(pool,scope,async db=>{
    const {s,locked}=await open(db,req);
    editable(s);
    const {items:_,...result}=await compareFile(db,locked,s);
    const id=s.state==='previewed'&&s.preview?.binding===result.binding?s.preview.id as string:randomUUID();
    await db.query("UPDATE ingest_snapshots SET state='previewed',content_hash=$2,preview=$3 WHERE id=$1",[s.id,result.content,
      JSON.stringify({id,binding:result.binding,removals:result.removals,errors:result.errors,rowErrors:result.rowErrors})]);
    return {previewId:id,mode:s.mode,exportedAt:s.observed_at,counts:result.counts,examples:result.examples,errors:result.errors.slice(0,EXAMPLES),
      errorCount:result.errors.length,blockers:result.blockers,repeated:result.repeated,replaces:!!locked.incumbent&&locked.incumbent.id!==locked.source.id};
  }));
  // The complete list behind the preview, in one answer: pages would spend the request limit every shop's Portal shares.
  app.get(path+'/:id/rows',async req=>scoped(pool,scope,async db=>{
    const {seller}=operator(req);
    const {id}=z.object({id:z.uuid()}).parse(req.params);
    const {list}=z.strictObject({list:z.enum(['errors','removals'])}).parse(req.query);
    const row=(await db.query(`SELECT s.preview->'id' AS preview,s.preview->$3 AS list FROM ingest_snapshots s JOIN catalog_sources c ON c.id=s.source_id
      WHERE s.id=$1 AND c.seller_id=$2 AND s.origin IN ('file_upload','file_feed')`,[id,seller,list])).rows[0];
    if(!row)throw new AppError('file_not_found',404);
    if(!row.list)throw new AppError('preview_required',409);
    return {previewId:row.preview,rows:row.list};
  }));
  app.post(path+'/:id/confirm',async req=>scoped(pool,scope,async db=>{
    const {s,locked,seller,actor}=await open(db,req);
    const body=z.strictObject({previewId:z.uuid(),acknowledgeRemovals:z.int().min(0).optional(),attestNewExport:z.literal(true).optional()}).parse(req.body);
    const {source,incumbent,catalog}=locked;
    if(s.preview?.id===body.previewId&&['confirmed','queued','blocked','active'].includes(s.state))return {state:s.state};
    if(!['staged','previewed'].includes(s.state))throw new AppError('file_already_decided',409);
    if(s.state!=='previewed')throw new AppError('preview_required',409);
    const result=await compareFile(db,locked,s);
    if(s.preview.id!==body.previewId||s.preview.binding!==result.binding)throw new AppError('preview_outdated',409);
    if(result.blockers.length)throw new AppError(result.blockers[0]!,409);
    if(s.mode==='full_snapshot'&&body.acknowledgeRemovals!==result.removals.length)throw new AppError('acknowledge_removals_required',409);
    if(result.repeated&&!body.attestNewExport)throw new AppError('attestation_required',409);
    const mappingId=await approved(db,{...source,seller_id:seller});
    if(!mappingId)throw new AppError('mapping_not_approved',409);
    const highest=(await db.query('SELECT max(revision) AS n FROM ingest_snapshots WHERE source_id=$1',[source.id])).rows[0].n;
    // Orders this source's files. It says nothing about how fresh they are.
    const revision=Math.max(Number(source.last_revision??0),Number(highest??0))+1;
    const replaces=!!incumbent&&incumbent.id!==source.id,state=replaces?'confirmed':'queued';
    if(!replaces){
      const approval=pin(scope,seller,{id:s.id,sourceId:source.id,version:source.config_version,mappingId,generation:catalog.generation,actor,
        mode:incumbent?'update':'first',snapshot:fileSnapshot(s,result.items,revision,s.file.feed&&{...s.file.feed,rows:result.rows,observedAt:s.observed_at?.toISOString()??null,reading:reading(source.config)}),incumbent:incumbent?.id??null,
        incumbentVersion:incumbent?.config_version??null,removals:result.removals});
      validateApproval(scope,locked,approval);
      await queueApproval(db,scope,seller,approval);
    }
    await db.query('UPDATE ingest_snapshots SET state=$2,outcome_code=$3,revision=$4,history=history||$5::jsonb WHERE id=$1',
      [s.id,state,replaces?'awaiting_switch':null,revision,event(actor,'confirm',{removals:result.removals.length,...(result.repeated?{attestedNewExport:true}:{})})]);
    return {state};
  }));
}
