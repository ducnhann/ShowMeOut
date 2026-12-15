import test from 'node:test';
import assert from 'node:assert/strict';
import {shopFixture} from './fixtures/catalog-source.ts';
import {fileFixture} from './fixtures/catalog-file.ts';
import {scheduleDue,watchHealth} from '../apps/worker/scheduler.ts';
import {cleanupStaging} from '../apps/worker/staged.ts';
import {scoped} from '../apps/api/db.ts';

test('stopping a source turns its health to failing and raises one alert, which ends when reading works again',async t=>{
  const f=await shopFixture(t);
  const health=()=>f.call(f.owner,'source-health');
  const lines:string[]=[],watch=()=>watchHealth(f.pool,f.scope,line=>lines.push(line));
  assert.equal((await health()).status,null);
  const {source,mappingId}=await f.draft('ready');
  assert.equal((await health()).status,'never_synced');
  const start=()=>f.call(f.owner,'imports','POST',{mappingId});
  await start();await f.worker();
  assert.equal((await health()).status,'healthy');
  await watch();assert.deepEqual(lines,[]);

  f.use(async()=>{throw new Error('offline')});
  await start();
  for(let attempt=1;attempt<=3;attempt++){
    await assert.rejects(f.worker());
    const now=await health();
    assert.equal(now.failedAttempts,attempt);assert.equal(now.status,attempt<3?'healthy':'failing');
    await f.sql("UPDATE jobs SET available_at=now() WHERE state='pending'");
  }
  // Reading fails, yet the prices already shown are still within their time.
  assert.equal((await health()).offers.commercialFresh,2);
  assert.equal((await health()).alert,null);
  await Promise.all([watch(),watch()]);await watch();
  assert.deepEqual(lines.map(line=>JSON.parse(line)),[{event:'catalog_source_alert',seller:f.seller,status:'failing'}]);
  const raised=await health();
  assert.equal(raised.alert.status,'failing');
  const portal=f.portalFor(f.owner);
  for(const page of ['/','/catalog','/imports'])assert.equal((await portal.page(page)).split('id="source-alert"').length,2,page);
  assert.doesNotMatch(await portal.page('/orders'),/id="source-alert"/);

  const {runs}=await f.call(f.owner,'sync-runs');
  assert.deepEqual(runs.map((r:{outcome:string})=>r.outcome),['failed','failed','failed','success']);
  assert.deepEqual([runs[3].total,runs[3].accepted,runs[3].quarantined],[2,2,0]);
  assert.equal(runs[0].errorCode,'source_or_validation_failure');

  f.use(undefined);f.data.observed_at=new Date().toISOString();
  await start();await f.worker();
  assert.deepEqual([(await health()).status,(await health()).alert],['healthy',null]);
  await watch();
  assert.doesNotMatch(await portal.page('/imports'),/id="source-alert"/);
  assert.equal(lines.length,1);
  // A worker that died while reading leaves a failed attempt, recorded by the next one.
  await start();
  await f.sql("UPDATE jobs SET state='running',attempts=1,lease=gen_random_uuid(),lease_until=now()-interval '1 second' WHERE state='pending'");
  f.data.observed_at=new Date().toISOString();await f.worker();
  const lost=(await f.call(f.owner,'sync-runs')).runs.filter((r:{errorCode:string})=>r.errorCode==='worker_lost');
  assert.deepEqual(lost.map((r:{outcome:string})=>r.outcome),['failed']);
  // Work cancelled by another decision is not a failure of the source.
  await start();await f.call(f.boss,f.route+'?sourceId='+source.id,'PUT',{kind:'retailer_rest',config:{origin:'https://ready.example'}});
  await f.worker().catch(()=>undefined);
  assert.equal((await health()).failedAttempts,0);
});

test('price and description expiry decide between degraded, stale and expired, and an empty catalog is neither',async t=>{
  const f=await shopFixture(t);
  const {source,mappingId}=await f.draft('ready');
  await f.call(f.owner,'imports','POST',{mappingId});await f.worker();
  const status=async()=>(await f.call(f.owner,'source-health')).status;
  const lines:string[]=[],watch=()=>watchHealth(f.pool,f.scope,line=>lines.push(JSON.parse(line).status));
  const ids=(await f.sql('SELECT source_id FROM variants ORDER BY source_id')).map(r=>r.source_id);
  assert.equal(ids.length,2);
  const expire=(column:string,id:string[])=>f.sql(`UPDATE variants SET ${column}=now()-interval '1 second' WHERE source_id=ANY($1)`,[id]);
  await expire('commercial_expires_at',ids.slice(0,1));
  // Exactly half is not the majority.
  assert.equal(await status(),'degraded');await watch();
  await expire('commercial_expires_at',ids);assert.equal(await status(),'stale');await watch();await watch();
  await expire('descriptive_expires_at',ids.slice(0,1));assert.equal(await status(),'stale');
  const {offers}=await f.call(f.owner,'sync-runs');
  assert.deepEqual(offers.map((o:{status:string})=>o.status),['expired','price_hidden']);
  await expire('descriptive_expires_at',ids);assert.equal(await status(),'expired');await watch();
  assert.deepEqual(lines,['stale','expired']);
  await f.sql('UPDATE variants SET tombstone_revision=999');
  assert.equal(await status(),'healthy');
  await f.sql("UPDATE catalog_sources SET last_success_at=now()-interval '11 minutes' WHERE id=$1",[source.id]);
  assert.deepEqual([await status(),(await f.call(f.owner,'source-health')).overdue],['degraded',true]);
  // A file or a push is expected about once a week.
  await f.sql("UPDATE catalog_sources SET kind='file_upload',refresh_seconds=NULL,next_run_at=NULL WHERE id=$1",[source.id]);
  assert.equal(await status(),'healthy');
  await f.sql("UPDATE catalog_sources SET last_success_at=now()-interval '169 hours' WHERE id=$1",[source.id]);
  assert.equal(await status(),'degraded');
  await f.sql("UPDATE catalog_sources SET state='paused' WHERE id=$1",[source.id]);assert.equal(await status(),'paused');

  const list=async(query:string)=>(await f.call(f.boss,'platform/sync-health'+query)).shops.map((s:{sellerId:string})=>s.sellerId);
  await f.sql(`INSERT INTO shops(tenant_id,environment,seller_id,name,contact_name,email,phone,owner_subject,terms_version,state)
    SELECT tenant_id,environment,'another-shop','A shop','AA','a@b','1234567','o2','1','active' FROM tenants`);
  assert.deepEqual(await list(''),['another-shop',f.seller]);
  assert.deepEqual(await list('?status=paused&sort=stalest'),[f.seller]);assert.deepEqual(await list('?status=failing'),[]);
  await f.call(f.boss,'platform/sync-health?status=unknown','GET',undefined,400);
  await f.call(f.owner,'platform/sync-health','GET',undefined,403);await f.call(f.boss,'sync-runs','GET',undefined,403);
  assert.match(await f.portalFor(f.boss).page('/platform?sync=paused'),/Fashion Store/);
});

test('every import and every refused file leaves one run, with its bad rows as a safe CSV',async t=>{
  const f=await fileFixture(t);
  const first=await f.accept([f.row(1),f.row(2,{ma_bien_the:'=HYPERLINK(1)',gia_ban:'1.5'}),f.row(3,{ma_bien_the:''}),{...f.row(4),ten:'x'.repeat(9000)}]);
  await f.worker();
  await f.upload([f.row(3)]);await f.upload([f.row(4)]);
  const {runs}=await f.call(f.owner,'sync-runs');
  assert.deepEqual(runs.map((r:Record<string,unknown>)=>[r.outcome,r.errorCode,r.total,r.quarantined]),[['rejected','replaced_by_upload',1,null],['partial',null,4,3]]);
  assert.equal((await f.sql('SELECT snapshot_ref FROM sync_runs WHERE job_id IS NOT NULL'))[0]!.snapshot_ref,first.id);
  // A file replaced before anyone confirmed it is not a failed attempt.
  assert.equal((await f.call(f.owner,'source-health')).failedAttempts,0);
  const path='sync-runs/'+runs[1].id+'/quarantine';
  assert.deepEqual((await f.call(f.owner,path)).rows,[{row:3,field:'gia_ban',code:'invalid_price',id:'=HYPERLINK(1)'},{row:4,field:'ma_bien_the',code:'missing_value'},{row:5,code:'row_too_long'}]);
  const csv=await f.api!.inject({url:'/admin/'+path+'.csv',headers:{host:new URL(f.apiOrigin).host,authorization:'Bearer '+f.owner}});
  assert.match(csv.headers['content-type'] as string,/text\/csv/);assert.match(csv.body,/\r\n'=HYPERLINK\(1\),3,gia_ban,invalid_price/);
  const portal=f.portalFor(f.owner);
  assert.match(await portal.page('/imports'),new RegExp('/imports/'+runs[1].id+'/quarantine.csv'));
  assert.match(await portal.page('/imports/'+runs[1].id+'/quarantine.csv'),/'=HYPERLINK/);
  const other=await f.issueFor('someone-else');
  await f.call(other,path,'GET',undefined,403);
  await f.sql("INSERT INTO sync_runs(tenant_id,environment,started_at,outcome) SELECT tenant_id,environment,now()-interval '91 days','success' FROM tenants");

  // The application removes old history only, and rewrites none.
  await assert.rejects(f.sql("UPDATE sync_runs SET outcome='success'"),/permission denied/);
  assert.equal((await f.sql('SELECT FROM sync_runs')).length,3);
  await f.sql('DELETE FROM sync_runs');
  assert.equal((await f.sql('SELECT FROM sync_runs')).length,2);
  await scoped(f.pool,f.scope,cleanupStaging);
  assert.equal((await scoped(f.pool,{...f.scope,environment:f.scope.environment==='test'?'demo':'test'},async db=>(await db.query('SELECT FROM sync_runs')).rowCount)),0);
  assert.equal(await scheduleDue(f.pool,f.scope,f.registry),0);
});
