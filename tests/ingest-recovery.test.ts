import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from '../apps/api/db.ts';
import {defaultMapping} from '../packages/contracts/catalog.ts';
import {pushFixture} from './fixtures/ingest.ts';

type Fixture=Awaited<ReturnType<typeof pushFixture>>;
const price=(value:string)=>(row:Record<string,unknown>)=>({...row,gia_ban:value});
const block=async(f:Fixture,id:string)=>{
  await f.sql("UPDATE ingest_snapshots SET state='blocked',outcome_code='source_or_validation_failure' WHERE id=$1",[id]);
  await f.sql("UPDATE jobs SET state='dead',attempts=3 WHERE snapshot_ref=$1",[id]);
};
const skip=(f:Fixture,id:string)=>f.call(f.owner,`ingest-snapshots/${id}/skip`,'POST',{confirm:true,reason:'test'});
const outcome=async(f:Fixture,id:string)=>{const s=await f.status(id);return [s.state,s.outcome_code]};

test('a full snapshot older than a skipped revision neither keeps its dependents nor replaces the missing change',async t=>{
  const f=await pushFixture(t);
  await f.baseline(100);
  const older=await f.upload({revision:102},f.rows(102,price('102000')));
  const lost=await f.push({revision:103,mode:'partial'},f.rows(103,price('103000')).slice(0,1));
  await block(f,lost);
  const dependent=await f.push({revision:104,mode:'partial'},f.rows(104).slice(1));
  assert.equal((await f.commit(older)).status,202);
  await skip(f,lost);
  assert.deepEqual(await outcome(f,dependent),['rejected','missing_predecessor']);
  await f.drain();
  assert.deepEqual(await outcome(f,older),['active','activated']);
  assert.equal((await f.open({revision:105,mode:'partial'})).body.error,'full_baseline_required');
  // A full snapshot above the gap contains everything, and partials above that one continue at once.
  const full=await f.push({revision:106},f.rows(106,price('106000')));
  const next=await f.push({revision:107,mode:'partial'},f.rows(107,price('107000')).slice(0,1));
  await f.drain();
  assert.equal((await f.status(full)).state,'active');assert.equal((await f.status(next)).state,'active');
  assert.equal((await f.prices()).filter(p=>p.price===107000).length,1);
});

test('a rejected push still requires a full snapshot after an older full snapshot activates',async t=>{
  const f=await pushFixture(t);
  await f.baseline(100);
  const older=await f.upload({revision:101},f.rows(101));
  const late=await f.push({revision:102,mode:'partial',observed_at:new Date(Date.now()-600000).toISOString()},f.rows(102).slice(0,1));
  await assert.rejects(f.worker(),{code:'older_observation'});
  assert.equal((await f.status(late)).state,'rejected');
  assert.equal((await f.commit(older)).status,202);await f.drain();
  assert.equal((await f.status(older)).state,'active');
  assert.equal((await f.open({revision:103,mode:'partial'})).body.error,'full_baseline_required');
});

test('skipping a revision keeps valid work below it',async t=>{
  const f=await pushFixture(t);
  await f.baseline(100);
  const lower=await f.upload({revision:110,mode:'partial'},f.rows(110,price('110000')));
  const higher=await f.push({revision:111,mode:'partial'},f.rows(111));
  await block(f,higher);
  assert.equal((await f.commit(lower)).status,202);
  await skip(f,higher);
  assert.equal((await f.status(lower)).state,'queued');
  await f.drain();
  assert.equal((await f.status(lower)).state,'active');
});

test('one shop waiting for its own import leaves the API to everyone else',async t=>{
  const f=await pushFixture(t);
  await f.baseline(100);
  const id=await f.upload({revision:101},f.rows(101));
  const other=database(f.pg.databaseUrl),holder=await other.connect();
  await holder.query('BEGIN');
  await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[[f.scope.tenant,f.scope.environment,f.seller].join('|')]);
  const waiting=Array.from({length:8},()=>f.commit(id));
  await new Promise(resolve=>setTimeout(resolve,500));
  const ready=await f.api!.inject({url:'/ready',headers:{host:new URL(f.apiOrigin).host}});
  assert.equal(ready.statusCode,200);
  const first=await Promise.race(waiting);
  assert.deepEqual([first.status,first.body.error,first.headers['retry-after']],[503,'shop_busy','5']);
  await holder.query('ROLLBACK');holder.release();await other.end();
  const rest=await Promise.all(waiting);
  assert(rest.every(r=>r.status===503||r.status===202)&&rest.some(r=>r.status===202));
  await f.drain();
  assert.equal((await f.status(id)).state,'active');
});

test('every route that needs the shop gives up its connection while an import holds the shop',async t=>{
  const f=await pushFixture(t);
  const {source,mappingId}=await f.draft('adapter');
  const other=database(f.pg.databaseUrl),holder=await other.connect();
  await holder.query('BEGIN');
  // An import also holds the row of the person who approved it.
  await holder.query("SELECT set_config('app.tenant',$1,true),set_config('app.environment',$2,true)",[f.scope.tenant,f.scope.environment]);
  assert.equal((await holder.query("SELECT FROM operators WHERE subject='owner' FOR SHARE")).rowCount,1);
  await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[[f.scope.tenant,f.scope.environment,f.seller].join('|')]);
  const routes:[string,string,'POST'|'PUT',object][]=[
    [f.owner,'ingestion-keys','POST',{label:'x'}],[f.owner,'mappings?sourceId='+source.id,'POST',defaultMapping],
    [f.owner,'imports','POST',{mappingId}],[f.owner,'onboarding-requests','POST',{system:'excel',catalogSize:'under_100',contact:'0901234567'}],
    [f.boss,f.route,'PUT',{kind:'retailer_rest',config:source.config}],[f.boss,'operators','PUT',{subject:'owner',state:'revoked'}],
    [f.owner,'catalog-source','PUT',{kind:'retailer_rest',origin:'https://adapter.example'}],
    [f.boss,f.route+'/confirm?sourceId='+source.id,'POST',{previewId:crypto.randomUUID(),acknowledgeRemovals:true}]];
  for(const [token,path,method,body] of routes){
    const waiting=Array.from({length:6},()=>f.api!.inject({method,url:'/admin/'+path,payload:body,headers:{host:new URL(f.apiOrigin).host,authorization:'Bearer '+token}}));
    await new Promise(resolve=>setTimeout(resolve,200));
    const ready=await f.api!.inject({url:'/ready',headers:{host:new URL(f.apiOrigin).host}});
    assert.equal(ready.statusCode,200,path);
    for(const res of await Promise.all(waiting))assert.deepEqual([res.statusCode,res.json().error],[503,'shop_busy'],path+res.body);
  }
  await holder.query('ROLLBACK');holder.release();await other.end();
  for(const label of ['a\ud800b','\udfff'])assert.equal((await f.call(f.owner,'ingestion-keys','POST',{label},400)).error,'invalid_input');
  assert.equal((await f.api!.inject({method:'POST',url:'/admin/ingestion-keys',headers:{host:new URL(f.apiOrigin).host,authorization:'Bearer '+f.owner,'content-type':'application/json'},payload:'['.repeat(30000)+']'.repeat(30000)})).statusCode,400);
  assert.equal((await f.call(f.owner,'ingestion-keys','POST',{label:'a\u0000b'},400)).error,'invalid_input');
});

test('a push key leaves a working adapter alone, and replacing it needs the adapter paused first',async t=>{
  const f=await pushFixture(t);
  const {source,mappingId}=await f.draft('adapter');
  await f.call(f.owner,'imports','POST',{mappingId});await f.worker();
  assert.equal((await f.call(f.owner,'source')).state,'connected');
  await f.call(f.owner,'source/preview','POST',{mapping:defaultMapping});
  const portal=f.portalFor(f.owner);
  assert.match(await portal.page('/catalog'),/href="\/catalog\?method=fields"/);
  assert.match(await portal.page('/catalog?method=fields'),/action="\/actions\/preview"/);

  const refresh=async()=>{f.data.observed_at=new Date().toISOString();await f.call(f.owner,'imports','POST',{mappingId});await f.worker()};
  const verify=(id:string,status=200)=>f.call(f.boss,`platform/shops/${f.seller}/ingest-snapshots/${id}/verify`,'POST',{},status);
  const confirm=(previewId:string,status=200)=>f.call(f.boss,f.route+'/confirm?sourceId='+f.sourceId,'POST',{previewId,acknowledgeRemovals:true},status);
  const stale=await f.push({revision:1},f.rows(1));
  await f.approve(stale);
  await refresh();
  // The refresh is newer than the pushed data. Nobody is asked to confirm something the worker must refuse.
  assert.equal((await verify(stale,409)).error,'older_observation');
  await skip(f,stale);
  // Documented order: pause the current source, push again, then approve, compare and confirm.
  await f.call(f.boss,f.route+'?sourceId='+source.id,'PUT',{kind:'retailer_rest',config:source.config,state:'paused'});
  const id=await f.push({revision:2},f.rows(2));
  await f.approve(id);
  const review=await verify(id);
  await confirm(review.previewId);
  await f.worker();
  assert.equal((await f.status(id)).state,'active');
  assert.equal((await f.registry.activeSource(f.seller))!.kind,'push_api');
});

test('text the database cannot store, a fast database clock and an expired upload have their documented answers',async t=>{
  const f=await pushFixture(t);
  await f.baseline(100);
  const id=(await f.open({revision:101,total:1})).body.snapshot_id as string,row=f.rows(101)[0]!;
  for(const ten of ['a\u0000b','a\ud800b']){
    const res=await f.http(`/${id}/parts/1`,{method:'PUT',raw:f.ndjson([{...row,ten}])});
    assert.deepEqual([res.status,res.body.error],[400,'invalid_part']);
  }
  const tombstone=await f.open({revision:102,mode:'partial',tombstones:['a\u0000b']});
  assert.deepEqual([tombstone.status,tombstone.body.error],[400,'invalid_input']);
  await f.sql("UPDATE ingest_snapshots SET state='expired',terminal_at=now(),outcome_code='upload_expired' WHERE id=$1",[id]);
  const expired=await f.commit(id,0);
  assert.deepEqual([expired.status,expired.body.error],[409,'upload_expired']);
  const ahead=await f.push({revision:105,mode:'partial'},f.rows(105));
  await f.sql("UPDATE ingest_snapshots SET created_at=clock_timestamp()+interval '1500 milliseconds' WHERE id=$1",[ahead]);
  await f.worker();
  assert.equal((await f.status(ahead)).state,'active');
});
