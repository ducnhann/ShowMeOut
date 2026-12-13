import test from 'node:test';
import assert from 'node:assert/strict';
import {pushFixture} from './fixtures/ingest.ts';
import {scoped,database} from '../apps/api/db.ts';
import {cleanupStaging} from '../apps/worker/staged.ts';
import {runSourceJob} from '../apps/worker/jobs.ts';

const price=(value:string)=>(row:Record<string,unknown>)=>({...row,gia_ban:value});

test('concurrent workers apply 100, 101 and 102 in order and a late revision is refused',async t=>{
  const f=await pushFixture(t);
  const {push,rows,worker,status,sql,drain}=f;
  await f.baseline(99);
  const late=await f.upload({revision:100,mode:'partial'},rows(100,price('100000')));
  const ids=[] as string[];
  for(const revision of [101,102,103])ids.push(await push({revision,mode:'partial'},rows(revision,price(revision+'000'))));
  assert.deepEqual((await sql("SELECT snapshot_ref FROM jobs WHERE state='pending' ORDER BY id")).map(r=>r.snapshot_ref).sort(),[...ids].sort());
  // Nothing newer may be claimed while the lowest revision is running, whatever the number of workers.
  await sql("UPDATE jobs SET state='running',lease=gen_random_uuid(),lease_until=now()+interval '1 minute' WHERE snapshot_ref=$1",[ids[0]]);
  assert.deepEqual(await Promise.all([worker(),worker(),worker()]),[null,null,null]);
  await sql("UPDATE jobs SET state='pending',lease=NULL,lease_until=NULL WHERE snapshot_ref=$1",[ids[0]]);
  await Promise.all([worker(),worker(),worker()]);
  await drain();
  assert.deepEqual(await Promise.all(ids.map(async id=>(await status(id)).state)),['active','active','active']);
  const order=await sql('SELECT source_revision::int AS revision FROM imports WHERE seller_id=$1 ORDER BY generation',[f.seller]);
  assert.deepEqual(order.map(r=>r.revision),[99,101,102,103]);
  assert((await f.prices()).every(row=>row.price===103000));
  assert.deepEqual([(await f.commit(late)).status,(await f.commit(late)).body.error],[409,'stale_revision']);
});

test('an older revision committed while a newer one is running still goes first, without spending an attempt',async t=>{
  const f=await pushFixture(t);
  const {push,rows,status,sql,drain,pool,scope,registry}=f;
  await f.baseline(99);
  const first=await f.upload({revision:100,mode:'partial'},rows(100,price('100000')));
  const second=await push({revision:101,mode:'partial'},rows(101,price('101000')));
  await sql('UPDATE jobs SET attempts=2 WHERE snapshot_ref=$1',[second]);
  let committed=false;
  // Commit 100 after the worker has claimed 101 and before it activates.
  const during=new Proxy(pool,{get(target,key){
    if(key!=='connect')return Reflect.get(target,key);
    return async()=>{
      if(!committed&&(await sql("SELECT FROM jobs WHERE snapshot_ref=$1 AND state='running'",[second])).length){
        committed=true;
        assert.equal((await f.commit(first)).body.state,'queued');
      }
      return pool.connect();
    };
  }});
  await assert.rejects(runSourceJob(during,scope,{registry}),/snapshot_out_of_order/);
  assert.equal((await status(second)).state,'queued');
  await drain();
  assert.deepEqual([(await status(first)).state,(await status(second)).state],['active','active']);
  assert((await f.prices()).every(row=>row.price===101000));
});

test('a blocked revision keeps its parts and its dependents until the shop retries or skips it',async t=>{
  const f=await pushFixture(t);
  const {push,rows,worker,status,sql,call,owner,boss,scope,pool,drain}=f;
  await f.baseline(100);
  // A transient storage failure, only in this test's disposable database.
  const alter=async(change:string)=>{
    const admin=database(f.pg.adminUrl.replace(/postgres$/,'showmeout'));
    try{await admin.query('ALTER TABLE imports '+change)}finally{await admin.end()}
  };
  await alter('ADD CONSTRAINT broken CHECK (source_revision<>101) NOT VALID');
  const one=await push({revision:101,mode:'partial'},rows(101,price('101000')));
  const two=await push({revision:102,mode:'partial'},rows(102,price('102000')));
  for(let attempt=1;attempt<=3;attempt++){
    assert.equal((await status(one)).state,'queued');
    await assert.rejects(worker(),/source_or_validation_failure/);
    await sql("UPDATE jobs SET available_at=now() WHERE state='pending'");
  }
  assert.equal((await status(one)).state,'blocked');
  assert.equal(await worker(),null);
  await sql("UPDATE ingest_snapshots SET expires_at=now()-interval '9 days' WHERE id=ANY($1)",[[one,two]]);
  await scoped(pool,scope,cleanupStaging);
  assert.equal((await sql('SELECT FROM ingest_parts WHERE snapshot_id=ANY($1)',[[one,two]])).length,2);
  const [blocked]=(await call(owner,'ingest-snapshots')).snapshots;
  assert.deepEqual([blocked.id,blocked.state,blocked.outcome_code,blocked.waiting],[one,'blocked','source_or_validation_failure',1]);

  const action=(id:string,name:string,body:unknown,code=200,auth=owner)=>call(auth,`ingest-snapshots/${id}/${name}`,'POST',body,code);
  const rival=await f.issueFor('rival');
  await call(rival,'access/request','POST',{shopCode:'other-shop',shopName:'Other',contactName:'Rival',email:'rival@example.com',phone:'0901234568',acceptTerms:true});
  await call(boss,'platform/shops','PUT',{sellerId:'other-shop',state:'active'});
  for(const name of ['retry','skip']){
    await action(one,name,{confirm:true,reason:'x'},404,rival);
    await action(one,name,{confirm:true,reason:'x'},403,boss);
  }
  await action(one,'skip',{reason:'x'},400);
  await action(one,'skip',{confirm:true},400);
  await action(two,'skip',{confirm:true,reason:'x'},409);
  assert.equal((await status(one)).state,'blocked');

  await Promise.all([action(one,'retry',{}),action(one,'retry',{})]);
  assert.equal((await sql('SELECT FROM jobs WHERE snapshot_ref=$1',[one])).length,1);
  await alter('DROP CONSTRAINT broken');
  await drain();
  assert.deepEqual([(await status(one)).state,(await status(two)).state],['active','active']);
  await action(one,'retry',{},409);
  assert((await f.prices()).every(row=>row.price===102000));
  assert.equal((await sql('SELECT FROM imports WHERE source_revision IN (101,102)')).length,2);

  // Skipping loses a change, so dependents stop until a full baseline restores the whole catalog.
  await alter('ADD CONSTRAINT broken CHECK (source_revision<>103) NOT VALID');
  const skipped=await push({revision:103,mode:'partial'},rows(103,price('103000')).slice(0,1));
  const dependent=await push({revision:104,mode:'partial'},rows(104,price('104000')).slice(1));
  await drain();
  await action(skipped,'skip',{confirm:true,reason:'supplier sent the wrong file'});
  assert.deepEqual([(await status(skipped)).state,(await status(dependent)).state,(await status(dependent)).outcome_code],['skipped','rejected','missing_predecessor']);
  const [{history}]=await sql('SELECT history FROM ingest_snapshots WHERE id=$1',[skipped]);
  const decision=history.at(-1);
  assert.deepEqual([decision.action,decision.reason,decision.actor.length],['skip','supplier sent the wrong file',64]);
  assert.equal(await worker(),null);
  assert((await f.prices()).every(row=>row.price===102000));
  assert.equal((await f.open({revision:105,mode:'partial'})).body.error,'full_baseline_required');
  await push({revision:105},rows(105,price('105000')));
  await drain();
  const resumed=await push({revision:106,mode:'partial'},rows(106,price('106000')).slice(0,1));
  await drain();
  assert.equal((await status(resumed)).state,'active');
  assert.deepEqual((await f.prices()).map(row=>row.price).sort(),[105000,106000]);

  // Parts go a day after the decision. The decision itself stays.
  await sql("UPDATE ingest_snapshots SET terminal_at=now()-interval '25 hours' WHERE id=$1",[skipped]);
  await scoped(pool,scope,cleanupStaging);
  assert.equal((await sql('SELECT FROM ingest_parts WHERE snapshot_id=$1',[skipped])).length,0);
  assert.equal((await status(skipped)).state,'skipped');
});

test('a lost acknowledgement or a restarted worker never applies a snapshot twice',async t=>{
  const f=await pushFixture(t);
  const {push,rows,worker,status,sql,pool,scope,registry}=f;
  await f.baseline(100);
  const id=await push({revision:101,mode:'partial'},rows(101,price('101000')));
  // The worker dies after claiming. Its lease expires and another worker takes over.
  await sql("UPDATE jobs SET state='running',lease=gen_random_uuid(),lease_until=now()-interval '1 second' WHERE snapshot_ref=$1",[id]);
  let dropped=false;
  const connection=new Proxy(pool,{get(target,key){
    if(key!=='connect')return Reflect.get(target,key);
    return async()=>{
      const client=await pool.connect();
      let activating=false;
      return new Proxy(client,{get(db,method){
        if(method!=='query')return Reflect.get(db,method);
        return async(text:string,args?:unknown[])=>{
          if(text.includes('INSERT INTO imports'))activating=true;
          const result=await db.query(text,args);
          if(activating&&text==='COMMIT'){dropped=true;throw Error('acknowledgement lost')}
          return result;
        };
      }});
    };
  }});
  await runSourceJob(connection,scope,{registry});
  assert(dropped);
  assert.equal((await status(id)).state,'active');
  assert.equal((await f.commit(id)).body.state,'active');
  assert.equal(await worker(),null);
  assert.equal((await sql('SELECT FROM imports WHERE source_revision=101')).length,1);
});

test('changing the source after a commit rejects the queued work and asks for a new baseline',async t=>{
  const f=await pushFixture(t);
  const {push,rows,worker,status,registry,seller}=f;
  await f.baseline(100);
  const id=await push({revision:101,mode:'partial'},rows(101));
  const active=(await registry.activeSource(seller))!;
  await registry.updateSource(active,{kind:'push_api',config:{descriptiveDays:3}},'boss');
  await assert.rejects(worker(),/source_superseded/);
  assert.deepEqual([(await status(id)).state,(await status(id)).outcome_code],['rejected','source_superseded']);
  assert.equal((await f.open({revision:102,mode:'partial'})).body.error,'full_baseline_required');
  await push({revision:102},rows(102));
  await worker();
  assert.equal((await registry.activeSource(seller))!.lastRevision,'102');
});
