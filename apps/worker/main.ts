import { setTimeout } from 'node:timers/promises';
import { database } from '../api/db.ts';
import { ScopeSchema } from '../../packages/contracts/catalog.ts';
import { enqueueImport, runSourceJob } from './jobs.ts';
import {catalogSource} from '../api/retailer.ts';
import {registryResolver} from '../api/catalog-sources.ts';
import {loadSecretsKey} from '../api/source-secrets.ts';
import {scheduleDue} from './scheduler.ts';
import {productionGate} from '../api/production-gate.ts';
const unmet=productionGate(process.env);
if(unmet.length)throw new Error(unmet.join(', '));
const scope = ScopeSchema.parse({ tenant: process.env.TENANT_ID, environment: process.env.APP_ENVIRONMENT });
const mapping = process.env.MAPPING_ID; const url = process.env.DATABASE_URL;
const source=catalogSource(process.env);
const allowLocal=scope.environment!=='production' && process.env.ALLOW_LOCAL_SOURCES==='true';
if(!url||mapping&&!source)throw new Error('Worker configuration incomplete');
const keys=loadSecretsKey(process.env);
const concurrency=Number(process.env.WORKER_CONCURRENCY??4);
if(!Number.isInteger(concurrency)||concurrency<1||concurrency>16)throw new Error('Invalid worker concurrency');
const pool=database(url),registry=registryResolver(pool,scope,keys);
let running=true,nextPoll=0,nextShared=0;
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,()=>{running=false});
const tasks=new Set<Promise<void>>();
while(running){
  try {
    if(Date.now()>=nextPoll){
      nextPoll=Date.now()+30000;
      await scheduleDue(pool,scope,registry);
    }
    if(mapping&&Date.now()>=nextShared){
      nextShared=Date.now()+300000;
      await enqueueImport(pool,scope,mapping);
    }
    while(tasks.size<concurrency){
      const task=runSourceJob(pool,scope,{shared:source,registry,allowLocal})
        .then(result=>{if(result)console.log(JSON.stringify(result))})
        .catch(()=>console.error('import_failed')).finally(()=>tasks.delete(task));
      tasks.add(task);
    }
  } catch {console.error('scheduler_failed')}
  await setTimeout(1000);
}
await Promise.all(tasks);
await pool.end();
