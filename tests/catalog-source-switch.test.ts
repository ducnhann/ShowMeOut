import test from 'node:test';
import assert from 'node:assert/strict';
import {shopFixture} from './fixtures/catalog-source.ts';
import {randomUUID} from 'node:crypto';
import {database,scoped} from '../apps/api/db.ts';
import {approveMapping} from '../apps/api/catalog.ts';
import {defaultMapping} from '../packages/contracts/catalog.ts';
import {lockedCatalog,queueApproval} from '../apps/api/source-approval.ts';
import {runSourceJob} from '../apps/worker/jobs.ts';

test('first imports race, version fencing, stale previews, failed and successful switches preserve identity and review',async t=>{
  const {seller,call,owner,boss,route,draft,worker,sql,data,registry,reads}=await shopFixture(t);
  const a=await draft('alpha'),b=await draft('beta');
  const start=(mappingId:string)=>call(owner,'imports','POST',{mappingId});
  data.revision=1700000000000;
  data.items.forEach(r=>r.revision=data.revision);
  const active=()=>registry.activeSource(seller);
  await start(a.mappingId);
  await sql("UPDATE jobs SET source_config_version=2 WHERE mapping_id=$1",[a.mappingId]);
  await assert.rejects(worker(),/source_superseded/);assert.equal(await active(),undefined);
  await start(a.mappingId);
  await sql("UPDATE operators SET state='revoked' WHERE subject='owner'");
  await assert.rejects(worker(),/approval_revoked/);
  assert.equal(await active(),undefined);
  await sql("UPDATE operators SET state='approved' WHERE subject='owner'");
  await Promise.all([start(a.mappingId),start(b.mappingId)]);
  const results=await Promise.allSettled([worker(),worker()]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1,JSON.stringify(results));
  assert.equal((await sql('SELECT generation FROM shop_catalogs'))[0].generation,1);
  assert.equal((await sql('SELECT state FROM product_moderation'))[0].state,'pending_review');
  const [current,next]=(await active())!.id===a.source.id?[a,b] as const:[b,a] as const;
  await sql("UPDATE product_moderation SET state='visible'");
  const ids=()=>sql('SELECT canonical_id,product_id FROM variants ORDER BY source_id');
  const original=await ids();
  const compare=()=>call(boss,route+'/verify?sourceId='+next.source.id,'POST',{mappingId:next.mappingId});
  const confirm=(previewId:string,status=200)=>call(boss,route+'/confirm?sourceId='+next.source.id,'POST',{previewId,acknowledgeRemovals:true},status);
  const candidate=()=>{data.revision=105;data.items.forEach(r=>r.revision=105);data.observed_at=new Date().toISOString()};
  candidate();
  const stale=await compare();
  data.revision=1700000000001;data.items.forEach(r=>r.revision=data.revision);
  await start(current.mappingId);await worker();
  await confirm(stale.previewId,409);
  candidate();
  const parent=data.items[0]!.ma_san_pham;
  data.items[0]!.ma_san_pham='different';
  const moved=await compare();assert.deepEqual([moved.ok,moved.refusal,moved.previewId],[false,'product_changed',undefined]);
  // The worker checks it again: a refresh of the source in use brings the same change.
  data.revision=1700000000002;data.items.forEach(r=>r.revision=data.revision);
  await start(current.mappingId);await assert.rejects(worker(),/variant_parent_changed/);
  candidate();
  assert.equal((await active())!.id,current.source.id);assert.deepEqual(await ids(),original);
  data.items[0]!.ma_san_pham=parent;
  await registry.setState((await active())!,'paused','boss');
  assert.equal(await active(),undefined);
  const preview=await compare();assert.equal(preview.matched,2);
  await confirm(preview.previewId);
  await sql(`INSERT INTO jobs(tenant_id,environment,mapping_id,seller_id,source_id,source_config_version)
    SELECT tenant_id,environment,id,seller_id,source_id,1 FROM mappings WHERE id=$1`,[current.mappingId]);
  await worker();await assert.rejects(worker(),/source_superseded/);
  assert.deepEqual(await ids(),original);assert.equal((await active())!.lastRevision,'105');
  assert.equal((await sql('SELECT state FROM product_moderation'))[0].state,'visible');
  const late=await start(next.mappingId);
  await call(owner,'source?sourceId='+next.source.id);
  const edited=await registry.updateSource((await active())!,{kind:'retailer_rest',config:next.source.config,secret:{token:'rotated'}},'boss');
  await call(owner,'source?sourceId='+edited.id);
  assert.equal(reads.at(-1),'rotated');
  await assert.rejects(worker(),/source_superseded/);
  assert.equal((await sql('SELECT state FROM jobs WHERE id=$1',[late.id]))[0].state,'dead');
  await start(next.mappingId);await worker();
  assert.equal(reads.at(-1),'rotated');
  // A higher snapshot revision cannot hide a regression of this returning publisher's row.
  const old=(await registry.getSource(seller,current.source.id))!;
  await registry.setState(old,'draft','boss');
  const back=async()=>{
    const {previewId}=await call(boss,route+'/verify?sourceId='+old.id,'POST',{mappingId:current.mappingId});
    await call(boss,route+'/confirm?sourceId='+old.id,'POST',{previewId,acknowledgeRemovals:true});
    return worker();
  };
  data.revision=1700000000002;
  await assert.rejects(back(),/older_item_revision/);
  assert.equal((await active())!.id,next.source.id);
  data.items.forEach(r=>r.revision=data.revision);
  await back();
  assert.equal((await active())!.id,old.id);
  assert.deepEqual(await ids(),original);
});

test('a lost commit acknowledgement returns the single committed result',async t=>{
  const {call,owner,draft,pool,scope,registry,worker,sql}=await shopFixture(t);
  const {mappingId}=await draft('receipt');
  await call(owner,'imports','POST',{mappingId});
  let dropped=false;
  // Use real transactions and discard only the acknowledgement of the activation COMMIT.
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
          if(activating && text==='COMMIT'){dropped=true;throw Error('acknowledgement lost')}
          return result;
        };
      }});
    };
  }});
  const outcome=await runSourceJob(connection,scope,{registry});
  assert(dropped);
  assert.deepEqual(await sql('SELECT id AS "importId",generation,accepted,quarantined FROM imports'),[outcome]);
  assert.equal(await worker(),null);
  assert.equal((await sql('SELECT state FROM jobs'))[0].state,'succeeded');
});

test('CSV replacement requires a strictly newer shop observation before changing prices',async t=>{
  const {pool,scope,registry,seller,worker,data,sql}=await shopFixture(t);
  const at=Date.now()-60000;
  const create=async()=>{
    const source=await registry.createSource(seller,{kind:'file_upload',config:{}},'boss');
    const mappingId=await approveMapping(pool,scope,defaultMapping,'owner',seller,source.id);
    return {source,mappingId};
  };
  const stage=async({source,mappingId}:Awaited<ReturnType<typeof create>>,time:number,price:string)=>
    scoped(pool,scope,async db=>{
      const {catalog,incumbent}=await lockedCatalog(db,scope,seller,source.id);
      return queueApproval(db,scope,seller,{id:randomUUID(),mode:incumbent?'switch':'first',actor:incumbent?'boss':'owner',
        sourceId:source.id,version:source.configVersion,mappingId,generation:catalog.generation,removals:[],
        incumbent:incumbent?.id??null,incumbentVersion:incumbent?.config_version??null,
        snapshot:{family:'manual',complete:true,revision:1,observedAt:new Date(time).toISOString(),receivedAt:new Date().toISOString(),
          items:data.items.map(row=>({...row,gia_ban:price,revision:1})),total:data.items.length}});
    });
  const a=await create(),b=await create();
  await stage(a,at,'150000');await worker();
  const catalog=()=>Promise.all([sql('SELECT * FROM shop_catalogs'),sql('SELECT * FROM variants ORDER BY source_id'),
    sql('SELECT * FROM catalog_row_revisions ORDER BY variant_key'),sql('SELECT * FROM imports')]);
  const before=await catalog();
  assert.equal(before[1][0].item.priceMinor,150000);
  const job=await stage(b,at,'999999');
  await assert.rejects(worker(),/older_observation/);
  assert.deepEqual(await catalog(),before);
  assert.equal((await registry.activeSource(seller))!.id,a.source.id);
  assert.equal((await registry.getSource(seller,b.source.id))!.state,'draft');
  assert.deepEqual(await sql('SELECT state,error_code FROM jobs WHERE id=$1',[job]),[{state:'dead',error_code:'older_observation'}]);
  await stage(b,at+1,'999999');await worker();
  assert.equal((await registry.activeSource(seller))!.id,b.source.id);
  assert.equal((await catalog())[1][0].item.priceMinor,999999);
});

test('confirmed partial CSV starts an empty shop, never replaces it, and retains its own revision fence',async t=>{
  const {pool,scope,registry,seller,owner,boss,call,route,draft,worker,data,sql}=await shopFixture(t);
  const csv=await registry.createSource(seller,{kind:'file_upload',config:{}},'boss');
  const mappingId=await approveMapping(pool,scope,defaultMapping,'owner',seller,csv.id);
  await call(owner,'imports','POST',{mappingId},404);
  assert.equal(await worker(),null);
  const stage=async(revision:number,partial:boolean)=>scoped(pool,scope,async db=>{
    const {source,catalog,incumbent}=await lockedCatalog(db,scope,seller,csv.id);
    const at=new Date(incumbent?Date.now():Date.now()-60000).toISOString();
    await queueApproval(db,scope,seller,{id:randomUUID(),mode:incumbent?'switch':'first',actor:incumbent?'boss':'owner',
      sourceId:csv.id,version:source.config_version,mappingId,generation:catalog.generation,
      incumbent:incumbent?.id??null,incumbentVersion:incumbent?.config_version??null,removals:[],
      snapshot:{family:'manual',complete:true,revision,observedAt:at,receivedAt:at,
        ...(partial?{mode:'delta' as const,tombstones:[]}:{mode:'full_snapshot' as const}),
        items:data.items.map(r=>({...r,revision})),total:data.items.length}});
  });
  await stage(1700000000000,true);await worker();
  await sql("UPDATE product_moderation SET state='visible'");
  const identity=()=>sql('SELECT canonical_id,product_id FROM variants ORDER BY source_id');
  const original=await identity();
  const adapter=await draft('adapter');
  data.items.forEach(item=>item.revision=105);
  data.observed_at=new Date().toISOString();
  const suffix='?sourceId='+adapter.source.id;
  const {previewId}=await call(boss,route+'/verify'+suffix,'POST',{mappingId:adapter.mappingId});
  const confirm={previewId,acknowledgeRemovals:true};
  await call(owner,route+'/confirm'+suffix,'POST',confirm,403);
  await call(boss,route+'/confirm'+suffix,'POST',confirm);
  await worker();
  assert.deepEqual(await identity(),original);
  assert.equal((await registry.activeSource(seller))!.lastRevision,'105');
  assert.equal((await sql('SELECT state FROM product_moderation'))[0].state,'visible');
  await registry.setState((await registry.getSource(seller,csv.id))!,'draft','boss');
  await stage(1700000000001,true);await assert.rejects(worker(),/source_superseded/);
  await stage(1699999999999,false);await assert.rejects(worker(),/older_snapshot/);
  assert.equal((await registry.activeSource(seller))!.id,adapter.source.id);
});

test('the exact removal set is pinned and failure after demotion rolls back the entire switch',async t=>{
  const {call,boss,owner,route,seller,registry,pg,sql,worker,draft,data}=await shopFixture(t);
  const a=await draft('first'),b=await draft('second');
  const refresh=async()=>{await call(owner,'imports','POST',{mappingId:a.mappingId});await worker()};
  await refresh();
  const suffix='?sourceId='+b.source.id;
  const verify=()=>call(boss,route+'/verify'+suffix,'POST',{mappingId:b.mappingId});
  const confirm=(previewId:string,status=200)=>call(boss,route+'/confirm'+suffix,'POST',{previewId,acknowledgeRemovals:true},status);
  const removed=data.items.pop()!;
  const preview=await verify();
  assert.deepEqual(preview.removals,[removed.ma_bien_the]);
  await sql("UPDATE catalog_sources SET review=jsonb_set(review,'{removals}',$2::jsonb) WHERE id=$1",
    [b.source.id,JSON.stringify([data.items[0]!.ma_bien_the])]);
  await confirm(preview.previewId,409);
  const changed=await confirm((await verify()).previewId);
  await sql("UPDATE jobs SET approval=jsonb_set(approval,'{snapshot,revision}','106') WHERE id=$1",[changed.id]);
  await assert.rejects(worker(),/preview_outdated/);
  const {id}=await confirm((await verify()).previewId);
  const state=async()=>Promise.all(['variants','shop_catalogs','catalog_row_revisions','imports'].map(table=>sql('SELECT * FROM '+table+' ORDER BY 1,2,3')));
  const before=await state();
  // Fail the audit insert after both authority updates, only inside this test's disposable database.
  const admin=database(pg.adminUrl.replace(/postgres$/,'showmeout'));
  try {
    await admin.query("ALTER TABLE platform_events ADD CONSTRAINT fail_switch CHECK (reason<>'switch')");
    await assert.rejects(worker(),/source_or_validation_failure/);
    assert.deepEqual(await state(),before);
    assert.equal((await registry.activeSource(seller))!.id,a.source.id);
    assert.equal((await registry.getSource(seller,b.source.id))!.state,'draft');
    await admin.query('ALTER TABLE platform_events DROP CONSTRAINT fail_switch');
  } finally {await admin.end()}
  await sql("UPDATE jobs SET available_at=now()+interval '1 hour' WHERE id=$1",[id]);
  data.items.push(removed);
  await refresh();
  await sql("UPDATE jobs SET available_at=now() WHERE id=$1",[id]);
  await assert.rejects(worker(),/preview_outdated/);
  data.items.pop();
  await confirm((await verify()).previewId);
  data.items.push(removed);
  await worker();
  assert.equal((await sql('SELECT FROM variants WHERE tombstone_revision IS NOT NULL')).length,1);
  data.revision++;
  await call(owner,'imports','POST',{mappingId:b.mappingId});
  await assert.rejects(worker(),/tombstoned_identifier/);
});
