import { database, scoped } from '../apps/api/db.ts';
import { approveMapping } from '../apps/api/catalog.ts';
import { defaultMapping, ScopeSchema } from '../packages/contracts/catalog.ts';
const scope = ScopeSchema.parse({ tenant: process.env.TENANT_ID, environment: process.env.APP_ENVIRONMENT });
const url = process.env.DATABASE_URL;
if (!url || scope.environment === 'production' || !['127.0.0.1','localhost'].includes(new URL(url).hostname)) throw new Error('Bootstrap is for a local synthetic tenant only');
const pool = database(url);
try {
  // Every deployment runs this again and keeps the mapping it approved before.
  const kept = await scoped(pool, scope, async db => (await db.query(`SELECT id FROM mappings WHERE seller_id IS NULL AND approved_by='local-operator-bootstrap'
    AND definition=$1 ORDER BY approved_at DESC LIMIT 1`, [defaultMapping])).rows[0]?.id as string | undefined);
  const id = kept ?? await approveMapping(pool, scope, defaultMapping, 'local-operator-bootstrap');
  console.log(`Approved the documented retailer-rest-v1 mapping. Set MAPPING_ID=${id} in this deployment's env file.`);
} finally { await pool.end(); }
