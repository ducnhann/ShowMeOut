import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduleDue} from '../apps/worker/scheduler.ts';
import {shopFixture} from './fixtures/catalog-source.ts';
import {approveMapping} from '../apps/api/catalog.ts';
import {defaultMapping} from '../packages/contracts/catalog.ts';
import {runSourceJob} from '../apps/worker/jobs.ts';

test('scheduler isolates twenty shops with bounded jitter, missing approvals, pause and failure',async t=>{
  const {pool,scope,sql,registry,worker,data}=await shopFixture(t);
  const now=new Date(Date.now()-1200000);
  data.observed_at=now.toISOString();
  await sql(`INSERT INTO shops(tenant_id,environment,seller_id,name,contact_name,email,phone,owner_subject,terms_version,state)
    SELECT tenant_id,environment,'shop-'||i,'Shop','AA','a@b','1234567','owner-'||i,'1','active' FROM tenants CROSS JOIN generate_series(1,23) i`);
  for(let i=1;i<=23;i++){
    const seller='shop-'+i;
    const s=await registry.createSource(seller,i===22?{kind:'file_upload',config:{}}:{
      kind:'retailer_rest',config:{origin:'https://adapter.example'},secret:{token:i===1?'offline':'ready'}},'boss');
    if(i!==23)await approveMapping(pool,scope,defaultMapping,'actor',seller,s.id);
    await sql("UPDATE catalog_sources SET state=$1,authoritative=true WHERE id=$2",[i===21?'paused':'active',s.id]);
  }
  const active=(await registry.activeSource('shop-2'))!;
  const latest=await approveMapping(pool,scope,defaultMapping,'actor','shop-2',active.id);
  const draft=await registry.createSource('shop-2',{kind:'file_upload',config:{}},'boss');
  await approveMapping(pool,scope,defaultMapping,'actor','shop-2',draft.id);
  const tick=()=>scheduleDue(pool,scope,registry,now,()=>0.5);
  assert.equal((await Promise.all([tick(),tick()])).reduce((a,b)=>a+b),20);
  assert.equal((await sql("SELECT FROM jobs")).length,20);
  assert.equal((await sql("SELECT mapping_id FROM jobs WHERE seller_id='shop-2'"))[0].mapping_id,latest);
  const due=await sql("SELECT next_run_at,last_error_code FROM catalog_sources WHERE next_run_at IS NOT NULL");
  assert(due.every(row=>row.next_run_at.getTime()-now.getTime()===315000));
  assert.equal(due.filter(row=>row.last_error_code==='mapping_not_approved').length,1);
  for(let i=0;i<5;i++)await Promise.allSettled(Array.from({length:4},()=>worker()));
  assert.equal((await sql("SELECT FROM jobs WHERE state='succeeded'")).length,19);
  assert.equal((await sql("SELECT FROM jobs WHERE state='pending' AND error_code IS NOT NULL")).length,1);
  assert.equal((await sql(`SELECT FROM jobs j JOIN catalog_sources s ON s.id=j.source_id
    WHERE j.seller_id='shop-1' AND j.attempts=1 AND j.available_at>=s.last_run_at+interval '2 seconds'`)).length,1);
  await sql("UPDATE jobs SET available_at=now()+interval '1 hour' WHERE seller_id='shop-1'");
  // Advance the source observation and scheduler together beyond the original commercial TTL.
  for(let cycle=1;cycle<=3;cycle++){
    const at=new Date(now.getTime()+cycle*330000);
    assert.equal((await sql("SELECT FROM variants WHERE commercial_expires_at>$1",[at])).length,38);
    data.observed_at=at.toISOString();
    await scheduleDue(pool,scope,registry,at,()=>1);
    for(let i=0;i<5;i++)await Promise.all(Array.from({length:4},()=>worker()));
    assert.equal((await sql("SELECT FROM variants WHERE observed_at=$1",[at])).length,38);
  }
  assert.equal((await sql("SELECT FROM catalog_sources WHERE last_revision IS NOT NULL")).length,19);
});

for(const change of ['pause','edit'] as const)test(`a failed fetch after source ${change} is terminal on the first attempt`,async t=>{
  const {pool,scope,sql,registry,draft,call,owner,worker,seller}=await shopFixture(t);
  const {mappingId}=await draft('fetch-test');
  const queue=()=>call(owner,'imports','POST',{mappingId});
  await queue();await worker();
  const before=(await registry.activeSource(seller))!;
  const job=await queue();
  await assert.rejects(runSourceJob(pool,scope,{registry,read:async()=>{
    if(change==='pause')await registry.setState(before,'paused','boss');
    else await registry.updateSource(before,{kind:before.kind,config:before.config,refreshSeconds:240},'boss');
    throw Error('fetch failed');
  }}),/source_superseded/);
  const [failed]=await sql('SELECT state,error_code,attempts FROM jobs WHERE id=$1',[job.id]);
  assert.deepEqual(failed,{state:'dead',error_code:'source_superseded',attempts:1});
  await sql("UPDATE jobs SET available_at=now()-interval '1 minute' WHERE id=$1",[job.id]);
  assert.equal(await worker(),null);
  const after=(await registry.getSource(seller,before.id))!;
  assert.equal(after.configVersion,before.configVersion+1);
  assert.equal(after.lastErrorCode,null);
  assert.deepEqual(after.lastRunAt,before.lastRunAt);
  assert.equal((await sql('SELECT generation FROM shop_catalogs'))[0].generation,1);
});

test('late failures cannot overwrite the new lease or its source health',async t=>{
  const {pool,scope,sql,registry,draft,call,owner,worker,seller}=await shopFixture(t);
  const {mappingId}=await draft('lease-test');
  const queue=()=>call(owner,'imports','POST',{mappingId});
  await queue();await worker();
  const job=await queue();
  const before=await registry.activeSource(seller);
  await assert.rejects(runSourceJob(pool,scope,{registry,read:async()=>{
    await sql("UPDATE jobs SET lease=gen_random_uuid() WHERE id=$1",[job.id]);
    throw Error('late');
  }}),/source_or_validation_failure/);
  assert.deepEqual(await registry.activeSource(seller),before);
  assert.equal((await sql('SELECT state FROM jobs WHERE id=$1',[job.id]))[0].state,'running');
  await sql("UPDATE jobs SET lease_until=now()-interval '1 second' WHERE id=$1",[job.id]);
  await assert.rejects(runSourceJob(pool,scope,{registry,read:async()=>{
    await registry.setState(before!,'paused','boss');
    return {snapshot_id:'late',items:[],total:0,revision:106,next_cursor:null,complete:true};
  }}),/source_superseded/);
  assert.equal((await sql('SELECT error_code FROM jobs WHERE id=$1',[job.id]))[0].error_code,'source_superseded');
  assert.equal((await sql('SELECT generation FROM shop_catalogs'))[0].generation,1);
});
