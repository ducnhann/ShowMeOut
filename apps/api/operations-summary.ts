import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import type {Scope} from '../../packages/contracts/catalog.ts';
import {OperationsSummarySchema,REQUEST_LIMIT_PER_MINUTE} from '../../packages/contracts/operations.ts';
import {scoped} from './db.ts';

// Each request past the per-minute limit still increments its window before being rejected, so requests above the limit in a
// retained window are exactly the rejected ones. The admission hook deletes older windows, so this covers the current and previous minute.
export async function operationsSummary(pool:Pool,scope:Scope){
  return scoped(pool,scope,async db=>{
    const events=(await db.query('SELECT capability,writes_enabled,changed_by,changed_at FROM commerce_control_events ORDER BY changed_at DESC,id LIMIT 20')).rows;
    const limits=(await db.query(`SELECT count(DISTINCT client_key)::int AS clients,count(DISTINCT client_key) FILTER(WHERE requests>$1)::int AS limited,
      COALESCE(sum(requests-$1) FILTER(WHERE requests>$1),0)::int AS rejected FROM request_limits WHERE window_start>=date_trunc('minute',now())-interval '1 minute'`,[REQUEST_LIMIT_PER_MINUTE])).rows[0];
    return OperationsSummarySchema.parse({commerceControlEvents:events.map(row=>({capability:row.capability,writesEnabled:row.writes_enabled,actor:createHash('sha256').update(String(row.changed_by)).digest('hex').slice(0,8),changedAt:new Date(row.changed_at).toISOString()})),
      requestLimits:{windowMinutes:2,limitPerMinute:REQUEST_LIMIT_PER_MINUTE,clients:limits.clients,limitedClients:limits.limited,rejectedRequests:limits.rejected}});
  });
}
