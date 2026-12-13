import type {Pool} from 'pg';
import type {Scope} from '../../packages/contracts/catalog.ts';
import type {Registry} from '../api/catalog-sources.ts';
import {scoped} from '../api/db.ts';
import {queuePull} from './jobs.ts';
import {cleanupStaging} from './staged.ts';

export async function scheduleDue(pool:Pool,scope:Scope,registry:Registry,now=new Date(),random=Math.random){
  await scoped(pool,scope,cleanupStaging);
  const due=await registry.dueSources(now,100);
  let queued=0;
  for(const rec of due){
    const added=await scoped(pool,scope,async db=>{
      const claimed=await db.query(`UPDATE catalog_sources SET next_run_at=$3::timestamptz + refresh_seconds*$4::float8*interval '1 second'
        WHERE id=$1 AND config_version=$2 AND authoritative AND state='active' AND refresh_seconds IS NOT NULL
        AND EXISTS(SELECT FROM shops s WHERE s.seller_id=catalog_sources.seller_id AND s.state='active')
        AND coalesce(next_run_at,'-infinity')<=$3 RETURNING id`,[rec.id,rec.configVersion,now,1+random()*0.1]);
      if(!claimed.rowCount)return false;
      if(rec.kind!=='retailer_rest'){
        await db.query("UPDATE catalog_sources SET last_error_code='unsupported_source_kind' WHERE id=$1",[rec.id]);
        return false;
      }
      const mapping=(await db.query('SELECT id FROM mappings WHERE source_id=$1 AND seller_id=$2 ORDER BY approved_at DESC,id DESC LIMIT 1',[rec.id,rec.sellerId])).rows[0];
      if(!mapping){
        await db.query("UPDATE catalog_sources SET last_error_code='mapping_not_approved' WHERE id=$1",[rec.id]);
        return false;
      }
      await queuePull(db,scope,mapping.id,rec.sellerId);
      return true;
    });
    if(added)queued++;
  }
  return queued;
}
