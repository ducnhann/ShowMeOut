import type {Pool} from 'pg';
import {defaultMapping,type Scope} from '../../packages/contracts/catalog.ts';
import {alertStates,healthRows,type Registry} from '../api/catalog-sources.ts';
import {briefLocks,scoped} from '../api/db.ts';
import {queuePull} from './jobs.ts';
import {cleanupStaging} from './staged.ts';

// One line for each change into a state that needs someone. The Portal shows its banner from the same stored state.
export async function watchHealth(pool:Pool,scope:Scope,log=(line:string)=>console.log(line)){
  const rows=await scoped(pool,scope,async db=>healthRows(db,(await db.query("SELECT seller_id FROM shops WHERE state='active'")).rows.map(s=>s.seller_id)));
  for(const {seller,sourceId,watched,status,stored} of rows)if(watched&&status!==stored){
    // Each source in its own transaction, so this never holds one shop while waiting for another. A busy shop waits for the next round.
    const changed=await scoped(pool,scope,async db=>{
      await briefLocks(db);
      return (await db.query('UPDATE catalog_sources SET health_status=$2,health_since=now() WHERE id=$1 AND authoritative AND health_status IS NOT DISTINCT FROM $3',
        [sourceId,status,stored])).rowCount;
    }).catch(()=>0);
    if(changed&&status&&alertStates.includes(status))log(JSON.stringify({event:'catalog_source_alert',seller,status}));
  }
}

export async function scheduleDue(pool:Pool,scope:Scope,registry:Registry,now=new Date(),random=Math.random){
  await scoped(pool,scope,cleanupStaging);
  const due=await registry.dueSources(now,100);
  let queued=0;
  for(const rec of due){
    const added=await scoped(pool,scope,async db=>{
      await briefLocks(db);
      const claimed=await db.query(`UPDATE catalog_sources SET next_run_at=$3::timestamptz + refresh_seconds*$4::float8*interval '1 second'
        WHERE id=$1 AND config_version=$2 AND authoritative AND state='active' AND refresh_seconds IS NOT NULL
        AND EXISTS(SELECT FROM shops s WHERE s.seller_id=catalog_sources.seller_id AND s.state='active')
        AND coalesce(next_run_at,'-infinity')<=$3 RETURNING id`,[rec.id,rec.configVersion,now,1+random()*0.1]);
      if(!claimed.rowCount)return false;
      if(!['retailer_rest','file_feed'].includes(rec.kind)){
        await db.query("UPDATE catalog_sources SET last_error_code='unsupported_source_kind' WHERE id=$1",[rec.id]);
        return false;
      }
      const mapping=(await db.query('SELECT id FROM mappings WHERE source_id=$1 AND seller_id=$2 AND ($3::jsonb IS NULL OR definition=$3) ORDER BY approved_at DESC,id DESC LIMIT 1',
        [rec.id,rec.sellerId,rec.kind==='file_feed'?defaultMapping:null])).rows[0];
      if(!mapping){
        await db.query("UPDATE catalog_sources SET last_error_code='mapping_not_approved' WHERE id=$1",[rec.id]);
        return false;
      }
      await queuePull(db,scope,mapping.id,rec.sellerId);
      return true;
      // One busy shop does not hold up the others. Its turn was rolled back, so the next round takes it.
    }).catch(()=>{console.error('schedule_failed');return false});
    if(added)queued++;
  }
  await watchHealth(pool,scope);
  return queued;
}
