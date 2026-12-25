import test from 'node:test';
import assert from 'node:assert/strict';
import {pushFixture} from './fixtures/ingest.ts';
import {randomUUID} from 'node:crypto';

test('keys are shown once, stay inside their shop, and stop working when revoked or when the shop is not active',async t=>{
  const f=await pushFixture(t);
  const {call,owner,boss,sql,http,key,keyId,sourceId}=f;
  assert.match(key,/^smo_ing_[0-9a-f-]{36}_[A-Za-z0-9_-]{43}$/);
  const listed=await call(owner,'ingestion-keys');
  assert.equal(listed.keys.length,1);
  const secret=key.split('_').slice(3).join('_');
  assert(!JSON.stringify([listed,await sql('SELECT k.*,encode(key_hash,$1) AS hash FROM ingestion_keys k',['hex']),await sql('SELECT * FROM platform_events')]).includes(secret));
  const [source]=await sql('SELECT kind,state,authoritative,refresh_seconds FROM catalog_sources WHERE id=$1',[sourceId]);
  assert.deepEqual(source,{kind:'push_api',state:'draft',authoritative:false,refresh_seconds:null});
  assert.equal((await sql("SELECT FROM platform_events WHERE kind='source' AND reason='create' AND target=$1",[f.seller+'/'+sourceId])).length,1);
  const missing=await http('',{key:null,body:{}});
  assert.equal(missing.status,401);
  for(const bad of ['nope',key.slice(0,-1)+(key.endsWith('A')?'B':'A'),key.replace(keyId,randomUUID())]){
    const res=await http('',{key:bad,body:{}});
    assert.equal(res.status,401);
    assert.deepEqual(res.body,{error:'unauthorized'});
    assert.equal(res.headers['www-authenticate'],'Bearer realm="ingest"');
  }
  // An operator session is not an ingestion key, and an ingestion key is not an operator session.
  assert.equal((await http('',{key:owner,body:{}})).status,401);
  await call(key,'ingestion-keys','GET',undefined,401);
  await call(boss,'ingestion-keys','GET',undefined,403);

  const snapshot=(await f.open({revision:1})).body.snapshot_id;
  const rival=await f.issueFor('rival');
  await call(rival,'access/request','POST',{shopCode:'other-shop',shopName:'Other',contactName:'Rival',email:'rival@example.com',phone:'0901234568',acceptTerms:true});
  await call(boss,'platform/shops','PUT',{sellerId:'other-shop',state:'active'});
  const other=await call(rival,'ingestion-keys','POST',{label:'theirs'});
  assert.notEqual(other.source_id,sourceId);
  for(const [path,method,body] of [['/'+snapshot,'GET'],[`/${snapshot}/commit`,'POST',{parts:0}]] as const)
    assert.equal((await http(path,{key:other.key,method,body})).status,404);
  assert.equal((await http(`/${snapshot}/parts/1`,{key:other.key,method:'PUT',raw:f.ndjson(f.rows(1))})).status,404);
  await call(rival,'ingestion-keys','DELETE' as 'POST',{id:keyId},404);

  await sql("UPDATE shops SET state='rejected' WHERE seller_id=$1",[f.seller]);
  assert.equal((await http('/'+snapshot,{method:'GET'})).status,401);
  await sql("UPDATE shops SET state='active' WHERE seller_id=$1",[f.seller]);
  assert.equal((await http('/'+snapshot,{method:'GET'})).status,200);
  await call(owner,'ingestion-keys','DELETE' as 'POST',{id:keyId});
  assert.equal((await http('/'+snapshot,{method:'GET'})).status,401);
  assert((await call(owner,'ingestion-keys')).keys[0].revoked_at);
});

test('uploads are idempotent, immutable, ordered by revision and bounded',async t=>{
  const f=await pushFixture(t);
  const {http,open,rows,ndjson,commit,sql}=f;
  const at=new Date().toISOString();
  const first=await open({revision:10,observed_at:at,total:2},'same');
  assert.equal(first.status,201);assert.equal(first.body.state,'open');
  assert.deepEqual((await open({revision:10,observed_at:at,total:2},'same')).body,first.body);
  const conflict=await open({revision:11,observed_at:at,total:2},'same');
  assert.deepEqual([conflict.status,conflict.body.error],[409,'idempotency_conflict']);
  const id=first.body.snapshot_id;
  const put=(n:number|string,raw:string|Buffer,type?:string)=>http(`/${id}/parts/${n}`,{method:'PUT',raw,type});
  const [one,two]=rows(10);
  assert.equal((await put(1,ndjson([one]))).status,200);
  assert.equal((await put(1,ndjson([one]))).status,200);
  const changed=await put(1,ndjson([two]));
  assert.deepEqual([changed.status,changed.body.error],[409,'part_conflict']);
  assert.equal((await commit(id,1)).body.error,'count_mismatch');
  assert.equal((await put(3,ndjson([two]))).status,200);
  assert.equal((await commit(id,2)).body.error,'parts_not_contiguous');
  assert.equal((await put(2,ndjson([two]))).body.error,'count_mismatch');
  assert.equal((await put(0,ndjson([two]))).status,400);
  assert.equal((await put(4,'{"ma_bien_the":')).body.error,'invalid_part');
  assert.equal((await put(4,ndjson([{ten:'no identity'}]))).body.error,'invalid_part');
  assert.equal((await put(4,Buffer.from([0x22,0xff,0x22]))).body.error,'invalid_part');
  assert.equal((await put(4,ndjson(Array(1001).fill(two)))).body.error,'invalid_part');
  assert.equal((await put(4,ndjson([{...two,revision:11}]))).body.error,'inconsistent_revision');
  assert.equal((await put(4,Buffer.alloc(1048577,0x20))).status,413);
  assert.equal((await put(4,'{}','application/json')).body.error,'ndjson_required');
  assert.equal((await put(4,'{}','text/plain')).status,415);

  const error=async(manifest:Parameters<typeof open>[0])=>{const r=await open(manifest);return [r.status,r.body.error]};
  assert.deepEqual(await error({revision:10}),[409,'stale_revision']);
  assert.deepEqual(await error({revision:9}),[409,'stale_revision']);
  assert.deepEqual(await error({revision:12,mode:'partial'}),[409,'full_baseline_required']);
  assert.deepEqual(await error({revision:12,tombstones:['v1']}),[400,'invalid_tombstone']);
  assert.deepEqual(await error({revision:12,observed_at:new Date(Date.now()+300000).toISOString()}),[400,'invalid_observation']);
  assert.deepEqual(await error({revision:12,total:10001}),[400,'invalid_input']);
  assert.equal((await http('',{idempotency:'no-time',body:{mode:'full_snapshot',revision:12,total:0}})).status,400);
  assert.equal((await http('',{body:{mode:'full_snapshot',revision:12,total:0,observed_at:at}})).status,400);
  assert.equal((await open({revision:12})).status,201);
  assert.equal((await open({revision:13})).status,201);
  assert.deepEqual(await error({revision:14}),[429,'too_many_open_snapshots']);
  // An abandoned upload frees its slot and cannot be resumed.
  await sql("UPDATE ingest_snapshots SET expires_at=now()-interval '1 second' WHERE id=$1",[id]);
  assert.equal((await put(5,ndjson([two]))).body.error,'upload_expired');
  assert.equal((await open({revision:14})).status,201);

  // A minute that ends between the two statements starts a new window. Two in a row cannot.
  const limit=async()=>{
    await sql("UPDATE ingestion_keys SET requests=60,window_start=date_trunc('minute',now())");
    return http('/'+id,{method:'GET'});
  };
  let limited=await limit();
  if(limited.status===200)limited=await limit();
  assert.deepEqual([limited.status,limited.body.error,limited.headers['retry-after']],[429,'rate_limited','60']);
});

test('a first baseline waits for approval, then partial work changes only what it names',async t=>{
  const f=await pushFixture(t);
  const {call,owner,sql,push,rows,status,approve,worker,prices,commit}=f;
  const bad=(row:Record<string,unknown>,i:number)=>i?{...row,gia_ban:'1.5'}:row;
  const wrong=await push({revision:100},rows(100,bad));
  assert.deepEqual(await status(wrong),{snapshot_id:wrong,state:'staged',outcome_code:'awaiting_mapping',rows_total:2});
  assert.equal((await sql('SELECT FROM jobs')).length,0);
  assert.equal((await sql('SELECT FROM mappings WHERE source_id=$1',[f.sourceId])).length,0);
  const [waiting]=(await call(owner,'ingest-snapshots')).snapshots;
  assert.equal(waiting.id,wrong);
  assert.deepEqual(waiting.sample,[{id:f.data.items[0]!.ma_bien_the,title:f.data.items[0]!.ten,price:Number(f.data.items[0]!.gia_ban)},null]);
  // One baseline at a time. The shop can discard a wrong one and send a corrected one.
  const next=await f.upload({revision:101},rows(101));
  assert.equal((await commit(next)).body.error,'baseline_pending');
  await call(owner,`ingest-snapshots/${wrong}/skip`,'POST',{confirm:true,reason:'wrong prices'});
  assert.equal((await commit(next)).body.state,'staged');
  await approve(wrong,409);
  assert.equal((await approve(next)).state,'queued');
  await approve(next,409);
  assert.equal((await commit(next)).body.state,'queued');
  await worker();
  assert.equal((await status(next)).state,'active');
  assert.equal((await f.registry.activeSource(f.seller))!.kind,'push_api');
  assert((await sql('SELECT state FROM product_moderation')).every(row=>row.state==='pending_review'));

  const before=await prices();
  const [a,b]=f.data.items.map(row=>row.ma_bien_the) as [string,string];
  const partial=await push({revision:102,mode:'partial'},rows(102,row=>({...row,gia_ban:'777000'})).slice(0,1));
  await worker();
  assert.equal((await status(partial)).state,'active');
  const changed=await prices();
  assert.equal(changed.find(row=>row.id===a)!.price,777000);
  assert.deepEqual(changed.find(row=>row.id===b),before.find(row=>row.id===b));
  // A row that fails validation is quarantined and keeps its last accepted facts.
  const quarantined=await push({revision:103,mode:'partial'},rows(103,row=>({...row,gia_ban:'1.5'})).slice(0,1));
  await worker();
  assert.equal((await status(quarantined)).rows_quarantined,1);
  assert.deepEqual(await prices(),changed);

  const both=await f.upload({revision:104,mode:'partial',tombstones:[b]},rows(104).slice(1));
  assert.equal((await commit(both)).body.error,'duplicate_variant');
  await push({revision:105,mode:'partial',tombstones:[b]},[]);
  await worker();
  assert.deepEqual((await prices()).map(row=>row.removed),changed.map(row=>row.id===b));
  // An old observation is refused at activation, so a replay cannot extend price freshness.
  const [{commercial_expires_at:expiry}]=await sql("SELECT commercial_expires_at FROM variants WHERE source_id LIKE '%:'||$1",[a]);
  const [{observed_at:sent}]=await sql("SELECT observed_at FROM variants WHERE source_id LIKE '%:'||$1",[a]);
  assert.equal(expiry.getTime()-sent.getTime(),900000,'a system that pushes confirms its prices every 15 minutes');
  const old=await push({revision:106,mode:'partial',observed_at:new Date(Date.now()-600000).toISOString()},rows(106).slice(0,1));
  await assert.rejects(worker(),/older_observation/);
  assert.deepEqual([(await status(old)).state,(await status(old)).outcome_code],['rejected','older_observation']);
  assert.deepEqual((await sql("SELECT commercial_expires_at FROM variants WHERE source_id LIKE '%:'||$1",[a]))[0].commercial_expires_at,expiry);
});

test('a push source replaces a live source only after the shop approves and a super admin confirms the exact removals',async t=>{
  const f=await pushFixture(t);
  const {call,owner,boss,push,rows,worker,registry,seller,sourceId,approve}=f;
  const adapter=await f.draft('adapter');
  await call(owner,'imports','POST',{mappingId:adapter.mappingId});
  await worker();
  const id=await push({revision:1},rows(1).slice(0,1));
  const verify=`platform/shops/${seller}/ingest-snapshots/${id}/verify`;
  await call(boss,verify,'POST',{},409);
  assert.deepEqual((await approve(id)).reason,'awaiting_switch');
  await call(owner,verify,'POST',{},403);
  const preview=await call(boss,verify,'POST',{});
  assert.deepEqual(preview.removals,[f.data.items[1]!.ma_bien_the]);
  assert.equal((await registry.activeSource(seller))!.id,adapter.source.id);
  await call(boss,f.route+'/confirm?sourceId='+sourceId,'POST',{previewId:preview.previewId,acknowledgeRemovals:true});
  await worker();
  assert.equal((await registry.activeSource(seller))!.id,sourceId);
  assert.equal((await f.status(id)).state,'active');
  assert.deepEqual((await f.prices()).filter(row=>row.removed).map(row=>row.id),preview.removals);
});

test('a first push without a usable row does not take over the shop',async t=>{
  const f=await pushFixture(t);
  const id=await f.push({revision:100},f.rows(100,row=>({...row,gia_ban:'1.5'})));
  assert.equal((await f.approve(id,409)).error,'no_valid_rows');
  assert.equal(await f.registry.activeSource(f.seller),undefined);
  assert.deepEqual(await f.sql('SELECT FROM jobs WHERE seller_id=$1',[f.seller]),[]);
});
