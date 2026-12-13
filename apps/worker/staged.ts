import type {PoolClient} from 'pg';
import {AppError} from '../../packages/contracts/errors.ts';
import type {CompleteSnapshot} from '../api/catalog.ts';
import {logRefused} from '../api/sync-runs.ts';

export async function cleanupStaging(db:PoolClient){
  await db.query(`UPDATE ingest_snapshots SET state='expired',terminal_at=now(),outcome_code='upload_expired'
    WHERE expires_at<=now() AND (state='open' OR origin IN ('file_upload','file_feed') AND state IN ('staged','previewed'))`);
  // Nobody can approve a baseline whose source settings changed since.
  await db.query(`UPDATE ingest_snapshots s SET state='expired',terminal_at=now(),outcome_code='source_superseded' FROM catalog_sources c
    WHERE c.id=s.source_id AND s.state='staged' AND s.origin='push_api' AND s.source_config_version<>c.config_version`);
  await db.query(`DELETE FROM ingest_parts p USING ingest_snapshots s
    WHERE p.snapshot_id=s.id AND s.terminal_at<=now()-interval '24 hours'`);
  await db.query("DELETE FROM sync_runs WHERE started_at<now()-interval '90 days'");
}

export async function pushSnapshot(db:PoolClient,id:string):Promise<CompleteSnapshot>{
  const s=(await db.query("SELECT * FROM ingest_snapshots WHERE id=$1 AND origin='push_api'",[id])).rows[0];
  if(!s)throw new AppError('snapshot_not_found',404);
  const parts=await db.query('SELECT rows FROM ingest_parts WHERE snapshot_id=$1 ORDER BY n',[id]);
  const data={family:'manual' as const,complete:true as const,total:s.total,revision:Number(s.revision),
    receivedAt:s.created_at.toISOString(),observedAt:s.observed_at.toISOString(),items:parts.rows.flatMap(p=>p.rows)};
  return s.mode==='partial'?{...data,mode:'delta',tombstones:s.tombstones}:{...data,mode:'full_snapshot'};
}

// Candidate selection avoids claiming dependents. Activation repeats the check under the source lock.
export const noPredecessor=`NOT EXISTS(
  SELECT FROM ingest_snapshots self JOIN ingest_snapshots older ON older.source_id=self.source_id AND older.revision<self.revision
  WHERE self.id=jobs.snapshot_ref AND older.state IN ('queued','blocked','confirmed'))`;

// A skipped revision, or a rejected push, leaves changes out. A partial above it must wait for a full snapshot that lies between them:
// an older full snapshot does not contain the missing change, whenever it is committed or activated.
// Every fetch of a feed is the whole file again, so nothing depends on a skipped one.
// This replaces catalog_sources.requires_baseline, which migration 018 still creates and nothing reads.
const gapBelow=(revision:string)=>`EXISTS(SELECT FROM ingest_snapshots gap WHERE gap.source_id=$1 AND gap.revision<${revision} AND gap.origin<>'file_feed'
  AND (gap.state='skipped' OR gap.state='rejected' AND gap.origin='push_api')
  AND NOT EXISTS(SELECT FROM ingest_snapshots f WHERE f.source_id=$1 AND f.mode='full_snapshot' AND f.state IN ('active','queued','blocked')
    AND f.revision>gap.revision AND f.revision<${revision}))`;
// Without a revision: the next one, above everything this source has.
export async function missingBaseline(db:PoolClient,sourceId:string,revision=Number.MAX_SAFE_INTEGER){
  return (await db.query(`SELECT ${gapBelow('$2::bigint')} AS missing`,[sourceId,revision])).rows[0].missing as boolean;
}

export async function stagedActivation(db:PoolClient,jobId:string,revision:number){
  const row=(await db.query(`SELECT s.*,c.last_revision,${noPredecessor} AS ready
    FROM jobs JOIN ingest_snapshots s ON s.id=jobs.snapshot_ref JOIN catalog_sources c ON c.id=s.source_id
    WHERE jobs.id=$1 AND jobs.source_id=s.source_id AND jobs.source_config_version=s.source_config_version FOR UPDATE OF s`,[jobId])).rows[0];
  if(!row)return false; // Pull approvals also carry an immutable reference.
  if(row.state!=='queued'||!row.ready||Number(row.revision)!==revision)throw new AppError('snapshot_out_of_order',409);
  if(row.last_revision!=null&&revision<=Number(row.last_revision))throw new AppError('stale_revision',409);
  if(row.mode!=='full_snapshot'&&await missingBaseline(db,row.source_id,revision))throw new AppError('full_baseline_required',409);
  return true;
}

export async function finishStage(db:PoolClient,id:string,quarantined:number){
  await db.query(`UPDATE ingest_snapshots SET state='active',outcome_code='activated',terminal_at=now(),rows_quarantined=$2,
    history=history||jsonb_build_object('at',now(),'result','active') WHERE id=$1 AND state='queued'`,[id,quarantined]);
}

// Called with the source locked, after a revision was skipped or rejected. Partials that depend on it are refused.
// Jobs are locked before snapshots, in the same order as a worker claiming one.
export async function rejectDependents(db:PoolClient,sourceId:string){
  await db.query(`SELECT FROM jobs WHERE snapshot_ref IN (SELECT id FROM ingest_snapshots WHERE source_id=$1 AND state='queued') ORDER BY id FOR UPDATE`,[sourceId]);
  const refused=await db.query(`WITH superseded AS (
    UPDATE ingest_snapshots s SET state='rejected',terminal_at=now(),outcome_code='missing_predecessor'
    WHERE source_id=$1 AND mode='partial' AND state='queued' AND ${gapBelow('s.revision')} RETURNING id), jobless AS (
    UPDATE jobs SET state='dead',error_code='missing_predecessor',lease_until=NULL,lease=NULL
    WHERE snapshot_ref IN (SELECT id FROM superseded))
    SELECT id FROM superseded`,[sourceId]);
  await logRefused(db,refused.rows.map(r=>r.id));
}

export async function failedStage(db:PoolClient,id:string,code:string,terminal:boolean,exhausted:boolean){
  const state=terminal?'rejected':exhausted?'blocked':'queued';
  const row=(await db.query(`UPDATE ingest_snapshots SET state=$2,outcome_code=$3,
    terminal_at=CASE WHEN $2='rejected' THEN now() END,
    history=history||jsonb_build_object('at',now(),'error',$3::text,'state',$2::text)
    WHERE id=$1 AND state='queued' RETURNING origin,source_id`,[id,state,code])).rows[0];
  if(terminal&&row?.origin==='push_api')await rejectDependents(db,row.source_id);
}
