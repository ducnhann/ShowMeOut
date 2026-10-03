import { database } from '../apps/api/db.ts';
import { approveMapping } from '../apps/api/catalog.ts';
import { defaultMapping, ScopeSchema } from '../packages/contracts/catalog.ts';
const scope = ScopeSchema.parse({ tenant: process.env.TENANT_ID, environment: process.env.APP_ENVIRONMENT });
const url = process.env.DATABASE_URL;
if (!url || scope.environment === 'production' || !['127.0.0.1','localhost'].includes(new URL(url).hostname)) throw new Error('Bootstrap is for a local synthetic tenant only');
const pool = database(url);
try {
  const id = await approveMapping(pool, scope, defaultMapping, 'local-operator-bootstrap');
  console.log(`Approved the documented retailer-rest-v1 mapping. Set MAPPING_ID=${id} in .env.`);
} finally { await pool.end(); }
