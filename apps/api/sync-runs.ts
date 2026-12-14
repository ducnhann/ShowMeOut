import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import type {Scope} from '../../packages/contracts/catalog.ts';
import {toCsv} from '../../packages/contracts/catalog-file.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {scoped} from './db.ts';
import {healthStates,sourceHealth,SourceHealthSchema} from './catalog-sources.ts';

// Written in the transaction that decides the attempt, so history and outcome never disagree.
export type RunResult={startedAt?:Date;outcome:'success'|'failed'|'partial'|'not_modified'|'rejected';importId?:string;
  total?:number;accepted?:number;quarantined?:number;errorCode?:string;observedAt?:Date|null;rowErrors?:RowError[]};
export type RowError={row?:number;field?:string;code:string;id?:string};
export const ROW_ERRORS=1000;
const RUNS=30,OFFERS=50;
export async function logRun(db:PoolClient,jobId:string,run:RunResult){
  await db.query(`INSERT INTO sync_runs(tenant_id,environment,seller_id,source_id,job_id,snapshot_ref,started_at,outcome,import_id,
      rows_total,rows_accepted,rows_quarantined,error_code,observed_at,row_errors)
    SELECT tenant_id,environment,seller_id,source_id,id,snapshot_ref,coalesce($2,now()),$3,$4,
      coalesce($5,(SELECT total FROM ingest_snapshots s WHERE s.id=jobs.snapshot_ref)),$6,$7,$8,$9,$10 FROM jobs WHERE id=$1`,
    [jobId,run.startedAt,run.outcome,run.importId,run.total,run.accepted,run.quarantined,run.errorCode,run.observedAt,
      run.rowErrors?.length?JSON.stringify(run.rowErrors.slice(0,ROW_ERRORS)):null]);
}
// Staged snapshots refused before any attempt was made.
export async function logRefused(db:PoolClient,snapshotIds:string[]){
  if(snapshotIds.length)await db.query(`INSERT INTO sync_runs(tenant_id,environment,seller_id,source_id,snapshot_ref,started_at,outcome,rows_total,error_code,observed_at)
    SELECT s.tenant_id,s.environment,c.seller_id,s.source_id,s.id,now(),'rejected',s.total,s.outcome_code,s.observed_at
    FROM ingest_snapshots s JOIN catalog_sources c ON c.id=s.source_id WHERE s.id=ANY($1::uuid[])`,[snapshotIds]);
}

export const SyncRunsSchema=z.strictObject({
  runs:z.array(z.strictObject({id:z.uuid(),startedAt:z.iso.datetime(),finishedAt:z.iso.datetime(),outcome:z.enum(['success','failed','partial','not_modified','rejected']),
    total:z.number().int().nullable(),accepted:z.number().int().nullable(),quarantined:z.number().int().nullable(),
    errorCode:z.string().max(120).nullable(),observedAt:z.iso.datetime().nullable(),hasRowErrors:z.boolean()})).max(RUNS),
  // The offers shoppers currently see without a price, or not at all.
  offers:z.array(z.strictObject({id:z.string(),title:z.string(),status:z.enum(['price_hidden','expired']),observedAt:z.iso.datetime().nullable()})).max(OFFERS)
});
export const RunErrorsSchema=z.strictObject({rows:z.array(z.strictObject({row:z.number().int().optional(),field:z.string().max(40).optional(),code:z.string().max(80),id:z.string().max(200).optional()})).max(10000)});
export const SyncHealthSchema=z.strictObject({shops:z.array(z.strictObject({sellerId:z.string(),name:z.string(),health:SourceHealthSchema}))});
export type SyncRuns=z.infer<typeof SyncRunsSchema>;
export type SyncHealth=z.infer<typeof SyncHealthSchema>;

export function registerSyncRuns(app:FastifyInstance,pool:Pool,scope:Scope,operator:(r:FastifyRequest)=>{seller:string},superAdmin:(r:FastifyRequest)=>unknown){
  const path='/admin/sync-runs';
  app.get(path,async req=>scoped(pool,scope,async db=>{
    const {seller}=operator(req);
    z.strictObject({}).parse(req.query);
    const runs=(await db.query(`SELECT id,started_at,finished_at,outcome,rows_total,rows_accepted,rows_quarantined,error_code,observed_at,
        row_errors IS NOT NULL OR rows_quarantined>0 AND import_id IS NOT NULL AS details
      FROM sync_runs WHERE seller_id=$1 ORDER BY started_at DESC,finished_at DESC LIMIT ${RUNS}`,[seller])).rows;
    const offers=(await db.query(`SELECT substr(source_id,length($1)+1) AS id,item->>'title' AS title,observed_at,descriptive_expires_at<=now() AS expired
      FROM variants WHERE starts_with(source_id,$1) AND tombstone_revision IS NULL AND (commercial_expires_at<=now() OR descriptive_expires_at<=now())
      ORDER BY expired DESC,observed_at NULLS FIRST,source_id LIMIT ${OFFERS}`,['shop:'+seller+':'])).rows;
    return SyncRunsSchema.parse({runs:runs.map(r=>({id:r.id,startedAt:r.started_at.toISOString(),finishedAt:r.finished_at.toISOString(),outcome:r.outcome,
      total:r.rows_total,accepted:r.rows_accepted,quarantined:r.rows_quarantined,errorCode:r.error_code,observedAt:r.observed_at?.toISOString()??null,hasRowErrors:!!r.details})),
    offers:offers.map(o=>({id:o.id,title:o.title,status:o.expired?'expired':'price_hidden',observedAt:o.observed_at?.toISOString()??null}))});
  }));
  // A feed names the row and column of each problem. Every other import knows the variant only.
  const errors=(req:FastifyRequest)=>scoped(pool,scope,async db=>{
    const {seller}=operator(req);
    const {id}=z.object({id:z.uuid()}).parse(req.params);
    const run=(await db.query('SELECT import_id,row_errors FROM sync_runs WHERE id=$1 AND seller_id=$2',[id,seller])).rows[0];
    if(!run)throw new AppError('run_not_found',404);
    const rows=run.row_errors??(await db.query('SELECT source_id,reason FROM quarantine WHERE import_id=$1 ORDER BY source_id LIMIT 10000',[run.import_id])).rows
      .map(q=>({id:q.source_id.slice(('shop:'+seller+':').length),code:q.reason}));
    return RunErrorsSchema.parse({rows});
  });
  app.get(path+'/:id/quarantine',errors);
  app.get(path+'/:id/quarantine.csv',async(req,reply)=>{
    const {rows}=await errors(req);
    return reply.type('text/csv; charset=utf-8').header('content-disposition','attachment; filename="quarantine.csv"')
      .send(toCsv([['variant_id','row','field','error'],...rows.map(r=>[r.id,r.row,r.field,r.code])]));
  });
  app.get('/admin/platform/sync-health',async req=>{
    superAdmin(req);
    const {status,sort}=z.strictObject({status:z.enum(['',...healthStates]).optional(),sort:z.enum(['name','stalest']).default('name')}).parse(req.query);
    return scoped(pool,scope,async db=>{
      const names=(await db.query("SELECT seller_id,name FROM shops WHERE state='active' ORDER BY name,seller_id LIMIT 1000")).rows;
      const health=await sourceHealth(db,names.map(s=>s.seller_id));
      const shops=names.map(s=>({sellerId:s.seller_id as string,name:s.name as string,health:health.get(s.seller_id)!})).filter(s=>!status||s.health.status===status);
      // The oldest observation first. A shop that never sent one comes before all others.
      if(sort==='stalest')shops.sort((a,b)=>(a.health.lastObservedAt??'')<(b.health.lastObservedAt??'')?-1:1);
      return SyncHealthSchema.parse({shops});
    });
  });
}
