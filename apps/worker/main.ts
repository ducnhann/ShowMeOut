import { setTimeout } from 'node:timers/promises';
import { database } from '../api/db.ts';
import { ScopeSchema } from '../../packages/contracts/catalog.ts';
import { enqueueImport, runImportJob } from './jobs.ts';
import {catalogSource} from '../api/retailer.ts';
const scope = ScopeSchema.parse({ tenant: process.env.TENANT_ID, environment: process.env.APP_ENVIRONMENT });
const mapping = process.env.MAPPING_ID; const url = process.env.DATABASE_URL;
const source=catalogSource(process.env);const origin=source?.origin,token=source?.token;
if (!mapping || !url || !origin || !token) throw new Error('Worker configuration incomplete');
const pool = database(url); let running = true; let nextPoll = 0;
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { running = false; });
while (running) {
  if (Date.now() >= nextPoll) { await enqueueImport(pool, scope, mapping); nextPoll = Date.now() + 300000; }
  try { const result = await runImportJob(pool, scope, origin, token, scope.environment !== 'production'); if (result) console.log(JSON.stringify(result)); }
  catch (error) { console.error(error instanceof Error ? error.message : 'import_failed'); }
  await setTimeout(1000);
}
await pool.end();
