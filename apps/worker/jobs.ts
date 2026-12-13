import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { Scope } from '../../packages/contracts/catalog.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { scoped } from '../api/db.ts';
import { activate, currentGeneration } from '../api/catalog.ts';
import { fetchSnapshot, type CatalogSource, type readFeed, type readJson } from '../api/retailer.ts';
import { staticResolver, type Registry } from '../api/catalog-sources.ts';
import {failedStage,noPredecessor,pushSnapshot} from './staged.ts';
import {logRun,type RowError} from '../api/sync-runs.ts';
import {runFeed} from './connectors/file-feed.ts';

// ADR 0011. Static credentials are limited to deployment fixtures and the shared feed.
type WorkerSources = {
  jobId?: string;
  registry?: Registry;
  shared?: CatalogSource;
  fixtures?: Record<string,CatalogSource>;
  allowLocal?: boolean;
  read?: typeof readJson;
  readFeed?: typeof readFeed;
};
// shop: the registered shop asking; it may only import its own mapping. The job carries the mapping's shop, so the worker reads
// that shop's source.
export async function enqueueImport(pool: Pool, scope: Scope, mappingId: string, shop?: string) {
  return scoped(pool,scope,db=>queuePull(db,scope,mappingId,shop));
}
export async function queuePull(db:PoolClient,scope:Scope,mappingId:string,shop?:string){
  const m=(await db.query('SELECT id,seller_id,source_id FROM mappings WHERE id=$1',[mappingId])).rows[0];
  if(!m||(m.seller_id??undefined)!==shop)throw new AppError('mapping_not_found',404);
  let version:number|undefined;
  if(shop){
    version=(await db.query(`SELECT config_version FROM catalog_sources WHERE id=$1 AND seller_id=$2
      AND authoritative AND state='active' AND kind IN ('retailer_rest','file_feed') FOR UPDATE`,[m.source_id,shop])).rows[0]?.config_version;
    if(!version)throw new AppError('source_superseded',409);
    const ended=await db.query(`WITH old AS (SELECT id,state FROM jobs
        WHERE mapping_id=$1 AND source_config_version<>$2 AND state IN ('pending','running') AND snapshot_ref IS NULL FOR UPDATE)
      UPDATE jobs SET state='dead',lease=NULL,lease_until=NULL,error_code='source_superseded' FROM old WHERE jobs.id=old.id RETURNING jobs.id,old.state`,[mappingId,version]);
    // The worker of a running one no longer holds it and will not report. A waiting one never began this attempt.
    for(const {id,state} of ended.rows)if(state==='running')await logRun(db,id,{outcome:'rejected',errorCode:'source_superseded'});
  }
  const job=await db.query(`INSERT INTO jobs(tenant_id,environment,mapping_id,seller_id,source_id,source_config_version) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(tenant_id,environment,mapping_id) WHERE state IN ('pending','running') AND snapshot_ref IS NULL
    DO UPDATE SET mapping_id=excluded.mapping_id RETURNING id`,[scope.tenant,scope.environment,mappingId,shop,m.source_id,version]);
  return job.rows[0].id as string;
}
// Shop prices expire like the shared feed's (15 minutes), so each active shop's latest mapping is re-imported on the same refresh
// as the shared feed. Only shops whose source is configured are queued; a queued job is reused while it is pending.
export async function enqueueShopRefreshes(pool: Pool, scope: Scope, shops: Record<string,CatalogSource>) {
  const mappings = await scoped(pool, scope, async db => (await db.query(`SELECT DISTINCT ON (m.seller_id) m.id,m.seller_id FROM mappings m
    JOIN catalog_sources c ON c.id=m.source_id AND c.authoritative AND c.state='active' AND c.created_by='static-fixture'
    JOIN shops s ON s.seller_id=m.seller_id AND s.state='active' WHERE m.seller_id=ANY($1::text[]) ORDER BY m.seller_id,m.approved_at DESC`, [Object.keys(shops)])).rows as { id: string; seller_id: string }[]);
  for (const mapping of mappings) await enqueueImport(pool, scope, mapping.id, mapping.seller_id);
  return mappings.length;
}
// Keep the existing shared-feed entry point for local tools and fixtures.
export function runImportJob(pool: Pool, scope: Scope, origin: string, token: string, allowLocal = false, fixtures?: Record<string,CatalogSource>) {
  return runSourceJob(pool,scope,{shared:{origin,token},allowLocal,fixtures});
}

export async function runSourceJob(pool:Pool,scope:Scope,{shared,fixtures,registry,allowLocal=false,read,readFeed,jobId}:WorkerSources) {
  const lease = randomUUID();
  const job = await scoped(pool, scope, async db => {
    const result = await db.query(`WITH candidate AS (
      SELECT id,CASE WHEN state='running' THEN lease_until-interval '10 minutes' END AS lost FROM jobs WHERE (seller_id IS NOT NULL OR $2) AND ($3::uuid IS NULL OR id=$3) AND ${noPredecessor} AND
        ((state='pending' AND available_at<=now()) OR (state='running' AND lease_until<now()))
      ORDER BY available_at,id FOR UPDATE SKIP LOCKED LIMIT 1
    ) UPDATE jobs SET state='running',lease=$1,lease_until=now()+interval '10 minutes',attempts=attempts+1
      FROM candidate WHERE jobs.id=candidate.id RETURNING jobs.*,lost,now() AS started_at`, [lease,!!shared,jobId]);
    const claimed=result.rows[0];
    if(claimed?.snapshot_ref)await db.query(`UPDATE ingest_snapshots SET history=history||
      jsonb_build_object('at',now(),'attempt',$2::int,'event','claimed') WHERE id=$1`,[claimed.snapshot_ref,claimed.attempts]);
    return claimed;
  });
  if (!job) return null;
  const seller = job.seller_id ?? undefined;
  // Lock the source before the job when deciding a retry. The pre-fetch transaction releases it before I/O.
  const currentSource=async(db:PoolClient)=>(await db.query(`SELECT created_by FROM catalog_sources
    WHERE seller_id=$1 AND id=$2 AND config_version=$3 AND ($4 OR (authoritative AND state='active'))
    FOR SHARE`,[seller,job.source_id,job.source_config_version,!!job.approval])).rows[0];
  let generation:number|undefined;
  try {
    // The worker before this one died or ran out of time without a word. In its own transaction: the history row needs the source,
    // and the source is always locked before the job.
    if(job.lost)await scoped(pool,scope,db=>logRun(db,job.id,{startedAt:job.lost,outcome:'failed',errorCode:'worker_lost'}));
    const from=seller?await scoped(pool,scope,currentSource):undefined;
    if(seller&&!from)throw new AppError('source_superseded',409);
    const shop = seller ? await scoped(pool, scope, async db => (await db.query("SELECT seller_id AS id,name FROM shops WHERE seller_id=$1 AND state='active'", [seller])).rows[0] as { id: string; name: string } | undefined) : undefined;
    if (seller && !shop) throw new AppError('shop_not_active');
    generation = job.reviewed_generation??await currentGeneration(pool, scope, seller);
    if (generation === undefined) throw new AppError('catalog_not_initialized');
    let snapshot=job.approval?.snapshot;
    if(job.snapshot_ref&&!job.approval)snapshot=await scoped(pool,scope,db=>pushSnapshot(db,job.snapshot_ref));
    if(!!job.snapshot_ref!==!!snapshot)throw new AppError('preview_outdated',409);
    if(!snapshot){
      const deployed=!seller||from.created_by==='static-fixture';
      const resolver=deployed?staticResolver(shared,fixtures):registry;
      if(!resolver)throw new AppError('source_registry_unavailable');
      const source=await resolver.resolveSource(job.source_id??'shared',seller??'',job.source_config_version);
      if(source.kind==='file_feed')return await runFeed(pool,scope,Object.assign(job,{lease}),source,generation,shop!,readFeed);
      if(source.kind!=='retailer_rest'||!source.secret)throw new AppError('source_not_configured');
      snapshot=await fetchSnapshot(source.config.origin,source.secret.token,(deployed||!!source.localDemo)&&allowLocal,read);
      job.total=snapshot!.total;
    }
    return await activate(pool,scope,job.mapping_id,generation,snapshot,{jobId:job.id,token:lease,startedAt:job.started_at},shop);
  } catch (error) {
    const {code,owned}=await scoped(pool,scope,async db=>{
      // The source before the job, in the same order as the admin routes. Staged outcomes may also update it.
      if(job.source_id)await db.query(`SELECT FROM catalog_sources WHERE id=$1 FOR ${job.snapshot_ref?'UPDATE':'SHARE'}`,[job.source_id]);
      const superseded=seller && !await currentSource(db);
      const code=superseded?'source_superseded':error instanceof AppError?error.code:'source_or_validation_failure';
      const terminal=['source_superseded','preview_outdated','approval_revoked','invalid_replacement','tombstoned_identifier',
        'variant_parent_changed','older_snapshot','older_item_revision','older_observation','undated_replay','same_revision_conflict',
        'same_item_revision_conflict','invalid_observation','stale_revision','full_baseline_required','duplicate_variant',
        'unidentifiable_record','standard_mapping_required','no_valid_rows','unidentified_rows','columns_required','observed_column_missing','inconsistent_observation','full_needs_total','older_tombstone','inconsistent_revision','catalog_too_large'].includes(code);
      // An older revision was committed while this one ran. Waiting for it is not a failed attempt.
      const exhausted=job.attempts>=3&&code!=='snapshot_out_of_order';
      const failed=await db.query(`UPDATE jobs SET state=$1,error_code=$2,available_at=now()+($3*interval '1 second'),lease_until=NULL,
        attempts=attempts-CASE WHEN $2='snapshot_out_of_order' THEN 1 ELSE 0 END
        WHERE id=$4 AND lease=$5 AND state='running' AND lease_until>clock_timestamp()`,
        [terminal||exhausted ? 'dead' : 'pending',code,Math.min(60,2 ** job.attempts)+Math.random(),job.id,lease]);
      if(failed.rowCount&&job.snapshot_ref)await failedStage(db,job.snapshot_ref,code,terminal,exhausted);
      // Waiting for an older revision is not an attempt.
      if(failed.rowCount&&code!=='snapshot_out_of_order')await logRun(db,job.id,{startedAt:job.started_at,outcome:terminal?'rejected':'failed',errorCode:code,total:job.total,rowErrors:(error as {rowErrors?:RowError[]}).rowErrors});
      return {code,owned:failed.rowCount===1};
    });
    if(!owned && generation!==undefined){
      // COMMIT may have succeeded before the connection dropped. A different lease cannot claim its result.
      const committed=await scoped(pool,scope,async db=>(await db.query(`SELECT i.id AS "importId",i.generation,i.accepted,i.quarantined
        FROM jobs j JOIN imports i ON i.mapping_id=j.mapping_id AND i.generation=$3
        WHERE j.id=$1 AND j.lease=$2 AND j.state='succeeded'`,[job.id,lease,generation!+1])).rows[0]);
      if(committed)return committed as Awaited<ReturnType<typeof activate>>;
    }
    if(owned && registry && job.source_id && code!=='source_superseded' && code!=='job_lease_lost'){
      await registry.recordRun(job.source_id,{ok:false,version:job.source_config_version,startedAt:job.started_at,errorCode:code});
    }
    throw new AppError(code, 502);
  }
}

