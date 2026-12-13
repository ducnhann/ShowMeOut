import {createHash} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {defaultMapping,sourceIdentity,type Scope} from '../../packages/contracts/catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {scoped} from './db.ts';
import {lockShop} from './catalog-sources.ts';
import {lockedCatalog,pin,queueApproval,validateApproval} from './source-approval.ts';
import {preview,shopSourcePrefix} from './catalog.ts';
import {compareFile,fileSnapshot} from './catalog-file.ts';
import {pushSnapshot,rejectDependents} from '../worker/staged.ts';

export async function standardMapping(db:PoolClient,scope:Scope,seller:string,sourceId:string,actor:string){
  const existing=await db.query('SELECT id FROM mappings WHERE seller_id=$1 AND source_id=$2 AND definition=$3::jsonb ORDER BY approved_at DESC LIMIT 1',
    [seller,sourceId,defaultMapping]);
  if(existing.rowCount)return existing.rows[0].id as string;
  return (await db.query(`INSERT INTO mappings(tenant_id,environment,seller_id,source_id,definition,approved_by)
    VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[scope.tenant,scope.environment,seller,sourceId,defaultMapping,actor])).rows[0].id as string;
}

export function registerIngestAdmin(app:FastifyInstance,pool:Pool,scope:Scope,
  operator:(r:FastifyRequest)=>{seller:string;actor:string},superActor:(r:FastifyRequest)=>string){
  const path='/admin/ingest-snapshots';
  app.get(path,async req=>scoped(pool,scope,async db=>{
    const {seller}=operator(req);
    const result=await db.query(`SELECT s.id,s.origin,s.revision::float8,s.mode,s.total,s.state,s.outcome_code,
      (SELECT count(*)::int FROM ingest_snapshots w WHERE w.source_id=s.source_id AND w.state='queued' AND w.revision>s.revision) AS waiting
      FROM ingest_snapshots s JOIN catalog_sources c ON c.id=s.source_id
      WHERE c.seller_id=$1 AND (s.state='blocked' OR s.state='staged' AND s.origin='push_api' AND c.config_version=s.source_config_version)
      ORDER BY s.created_at LIMIT 20`,[seller]);
    for(const row of result.rows)if(row.state==='staged'){
      const sample=(await db.query(`SELECT value FROM ingest_parts p CROSS JOIN LATERAL jsonb_array_elements(p.rows) WITH ORDINALITY
        WHERE snapshot_id=$1 ORDER BY p.n,ordinality LIMIT 10`,[row.id])).rows;
      row.sample=preview(sample.map(r=>r.value)).map(r=>r.item?{id:r.item.variantId,title:r.item.title,price:r.item.priceMinor}:null);
    }
    return {snapshots:result.rows};
  }));

  async function get(db:PoolClient,seller:string,req:FastifyRequest){
    const {id}=z.object({id:z.uuid()}).parse(req.params);
    await lockShop(db,scope,seller);
    const s=(await db.query(`SELECT s.* FROM ingest_snapshots s JOIN catalog_sources c ON s.source_id=c.id
      WHERE s.id=$1 AND c.seller_id=$2 FOR UPDATE OF c,s`,[id,seller])).rows[0];
    if(!s)throw new AppError('snapshot_not_found',404);
    return s;
  }

  const switchPath='/admin/platform/shops/:shop/ingest-snapshots/:id/verify';
  for(const replacement of [false,true]){
    app.post(replacement?switchPath:path+'/:id/approve',async req=>scoped(pool,scope,async db=>{
      const {seller,actor}=replacement?{seller:z.object({shop:z.string()}).parse(req.params).shop,actor:superActor(req)}:operator(req);
      const s=await get(db,seller,req);
      const file=replacement&&s.origin==='file_upload';
      if(s.state!==(file?'confirmed':'staged')||!file&&s.origin!=='push_api'||s.mode!=='full_snapshot')throw new AppError('invalid_snapshot',409);
      const locked=await lockedCatalog(db,scope,seller,s.source_id);
      const {incumbent,source,catalog}=locked;
      if(source.config_version!==s.source_config_version||source.state!=='draft')throw new AppError('source_superseded',409);
      let snapshot;
      if(file){
        const result=await compareFile(db,locked,s);
        if(result.blockers.length)throw new AppError(result.blockers[0]!,409);
        // The shop acknowledged exact removals. A different list needs a new file and a new acknowledgement.
        if(JSON.stringify(result.removals)!==JSON.stringify(s.preview.removals))throw new AppError('preview_outdated',409);
        snapshot=fileSnapshot(s,result.items,Number(s.revision));
      }else snapshot=await pushSnapshot(db,s.id);
      const mappingId=await standardMapping(db,scope,seller,s.source_id,actor);
      if(!replacement&&incumbent){
        await db.query("UPDATE ingest_snapshots SET outcome_code='awaiting_switch' WHERE id=$1",[s.id]);
        return {mappingId,state:'staged',reason:'awaiting_switch'};
      }
      if(replacement&&(!incumbent||s.outcome_code!=='awaiting_switch'))throw new AppError('replacement_required',409);
      const prefix=shopSourcePrefix(seller);
      const ids=snapshot.items.map(row=>prefix+sourceIdentity(row));
      const removals=(await db.query(`SELECT source_id FROM variants WHERE starts_with(source_id,$1)
        AND tombstone_revision IS NULL AND NOT(source_id=ANY($2::text[]))`,[prefix,ids])).rows.map(r=>r.source_id.slice(prefix.length)).sort();
      if(replacement&&preview(snapshot.items).some(r=>r.issue))throw new AppError('invalid_replacement',409);
      // As with a file or an adapter, a first catalog without one usable row does not take over the shop.
      if(!replacement&&preview(snapshot.items).every(r=>r.issue))throw new AppError('no_valid_rows',409);
      const approval=pin(scope,seller,{id:s.id,sourceId:s.source_id,version:s.source_config_version,mappingId,
        generation:catalog.generation,actor,mode:replacement?'switch':'first',snapshot,incumbent:incumbent?.id??null,
        incumbentVersion:incumbent?.config_version??null,removals});
      validateApproval(scope,locked,approval);
      if(replacement){
        await db.query('UPDATE catalog_sources SET review=$2 WHERE id=$1',[s.source_id,approval]);
        return {previewId:s.id,removals,total:s.total};
      }
      await queueApproval(db,scope,seller,approval);
      await db.query("UPDATE ingest_snapshots SET state='queued',outcome_code=NULL WHERE id=$1",[s.id]);
      return {mappingId,state:'queued'};
    }));
  }

  for(const action of ['retry','skip'])app.post(path+'/:id/'+action,async req=>scoped(pool,scope,async db=>{
    const {seller,actor}=operator(req);
    const s=await get(db,seller,req);
    const skip=action==='skip';
    const reason=skip?z.strictObject({confirm:z.literal(true),reason:z.string().trim().min(1).max(200)}).parse(req.body).reason:undefined;
    if(!skip&&s.state==='queued')return {state:'queued'};
    // A baseline still waiting for approval has no job. Skipping discards it so the shop can send a corrected one.
    if(s.state!=='blocked'&&!(skip&&s.state==='staged'&&s.origin==='push_api'))throw new AppError('not_blocked',409);
    const state=skip?'skipped':'queued';
    const event={action,reason,actor:createHash('sha256').update(actor).digest('hex'),at:new Date().toISOString()};
    await db.query(`UPDATE ingest_snapshots SET state=$2,outcome_code=$3,history=history||$4::jsonb,
      terminal_at=CASE WHEN $2='skipped' THEN now() END WHERE id=$1`,[s.id,state,skip?'operator_skipped':null,JSON.stringify(event)]);
    if(skip)await rejectDependents(db,s.source_id);
    else await db.query(`UPDATE jobs SET state='pending',attempts=0,error_code=NULL,available_at=now(),lease=NULL,lease_until=NULL
      WHERE snapshot_ref=$1 AND state='dead'`,[s.id]);
    return {state};
  }));
}
