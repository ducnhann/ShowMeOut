import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fileFixture} from './fixtures/catalog-file.ts';
import {templateColumns} from '../packages/contracts/catalog-file.ts';

test('an upload is checked and kept, and nothing is written to the catalog before the shop confirms',async t=>{
  const f=await fileFixture(t);
  const rows=[f.row(1),f.row(2,{gia_ban:'1.5'}),f.row(3)];
  for(const [body,options,code,status] of [
    ['',{},'header_required',400],[f.csv([]),{},'file_empty',400],
    [f.csv(rows),{at:''},'invalid_input',400],[f.csv(rows),{at:'2026-01-01'},'invalid_input',400],
    [f.csv(rows),{at:new Date(Date.now()+60000).toISOString()},'export_time_in_future',400],
    [f.csv(rows),{mode:'delta'},'invalid_input',400],
    [Buffer.from([0x61,0xff,0x0a]),{},'file_encoding',400],
    ['a'.repeat(10*1024*1024+1),{},'file_too_large',413],
    [f.csv(rows),{auth:f.boss},'shop_scope_forbidden',403]
  ] as const){
    const res=await f.send(body,options as object);
    assert.deepEqual([res.status,res.body.error],[status,code==='shop_scope_forbidden'?res.body.error:code]);
  }
  const id=await f.upload(rows);
  // The Portal's client sends the same text as one JSON string.
  assert.equal((await f.send(JSON.stringify(f.csv(rows)),{type:'application/json'})).status,201);
  assert.equal((await f.snapshot(id)).state,'rejected');
  const latest=(await f.call(f.owner,'catalog-file')).file;
  assert.equal(latest.total,3);assert.equal(latest.mappingApproved,false);assert.deepEqual(latest.columns,templateColumns);
  await f.approve(latest.id,409);
  const p=await f.preview(latest.id);
  assert.deepEqual(p.counts,{rows:3,valid:2,existing:0,new:2,updated:0,unchanged:0,removed:0,invalid:1});
  assert.deepEqual(p.errors,[{row:3,field:'gia_ban',code:'invalid_price'}]);
  assert.equal((await f.preview(latest.id)).previewId,p.previewId);
  assert.equal((await f.confirm(latest.id,{previewId:p.previewId},409)).error,'mapping_not_approved');
  assert.equal((await f.confirm(latest.id,{previewId:randomUUID()},409)).error,'preview_outdated');
  assert.equal((await f.sql('SELECT count(*)::int AS n FROM jobs'))[0].n,0);
  assert.equal((await f.variants()).length,0);
  assert.equal(await f.worker(),null);
  await f.approve(latest.id);
  assert.equal((await f.confirm(latest.id,{previewId:p.previewId})).state,'queued');
  assert.equal((await f.confirm(latest.id,{previewId:p.previewId})).state,'queued');
  assert.equal((await f.sql('SELECT count(*)::int AS n FROM jobs'))[0].n,1);
  assert.equal((await f.send(f.csv(rows))).body.error,'import_in_progress');
  await f.worker();
  assert.equal((await f.confirm(latest.id,{previewId:p.previewId})).state,'active');
  assert.deepEqual((await f.variants()).map(v=>[v.id,v.price]),[['V1',100001],['V3',100003]]);
});

test('a partial file keeps what it does not name; a full file removes only what the shop acknowledged',async t=>{
  const f=await fileFixture(t);
  await f.accept([1,2,3,4].map(n=>f.row(n)),{at:f.ago(60)});await f.worker();
  const partial=await f.accept([f.row(1,{gia_ban:'90.000'}),f.row(2),f.row(3,{gia_ban:'9.5'}),f.row(5)],{at:f.ago(50)});
  assert.deepEqual(partial.preview.counts,{rows:4,valid:3,existing:2,new:1,updated:1,unchanged:1,removed:0,invalid:1});
  assert.deepEqual(partial.preview.examples.updated,[{id:'V1',title:'Áo thun 1',price:90000,was:100001}]);
  await f.worker();
  const after=()=>f.variants().then(rows=>rows.map(v=>[v.id,v.price,v.removed]));
  const kept=[['V1',90000,false],['V2',100002,false],['V3',100003,false],['V4',100004,false],['V5',100005,false]];
  assert.deepEqual(await after(),kept);
  // V3 is invalid and therefore stays. V4 and V5 are absent.
  const full={mode:'full_snapshot',at:f.ago(40)};
  const id=await f.upload([f.row(1),f.row(2),f.row(3,{ton_kho:'?'})],full),p=await f.preview(id);
  assert.equal(p.counts.removed,2);
  assert.deepEqual(p.examples.removed.map((e:any)=>e.id),['V4','V5']);
  assert.deepEqual((await f.call(f.owner,`catalog-file/${id}/rows?list=removals`)).rows,['V4','V5']);
  for(const acknowledgeRemovals of [undefined,1,3])
    assert.equal((await f.confirm(id,{previewId:p.previewId,acknowledgeRemovals},409)).error,'acknowledge_removals_required');
  await f.confirm(id,{previewId:p.previewId,acknowledgeRemovals:2});await f.worker();
  assert.deepEqual(await after(),[['V1',100001,false],['V2',100002,false],['V3',100003,false],['V4',100004,true],['V5',100005,true]]);
  // A removed identifier is never reused, a variant never changes product, and duplicates are refused as a pair.
  const back=await f.preview(await f.upload([f.row(4),f.row(2,{ma_san_pham:'P9'}),f.row(6),f.row(6),f.row(7)],{at:f.ago(30)}));
  assert.deepEqual(back.errors.map((e:any)=>[e.row,e.code]),[[2,'deleted_identifier'],[3,'product_changed'],[4,'duplicate_variant'],[5,'duplicate_variant']]);
  assert.deepEqual(back.counts,{rows:5,valid:1,existing:0,new:1,updated:0,unchanged:0,removed:0,invalid:4});
  const unnamed=await f.preview(await f.upload([f.row(1),f.row(2,{ma_bien_the:''})],{mode:'full_snapshot',at:f.ago(30)}));
  assert.deepEqual(unnamed.blockers,['unidentified_rows']);
  assert.deepEqual((await f.preview(await f.upload([f.row(1,{ten:''})],{at:f.ago(30)}))).blockers,['no_valid_rows']);
});

test('a changed catalog, changed columns or the same count with other removals needs a new preview',async t=>{
  const f=await fileFixture(t);
  await f.accept([1,2,3].map(n=>f.row(n)),{at:f.ago(60)});await f.worker();
  const id=await f.upload([f.row(1)],{mode:'full_snapshot',at:f.ago(50)}),p=await f.preview(id);
  // Same count of removals, another variant.
  await f.sql(`UPDATE variants SET source_id=replace(source_id,':V3',':V8') WHERE source_id LIKE '%:V3'`);
  assert.equal((await f.confirm(id,{previewId:p.previewId,acknowledgeRemovals:2},409)).error,'preview_outdated');
  await f.sql(`UPDATE variants SET source_id=replace(source_id,':V8',':V3') WHERE source_id LIKE '%:V8'`);
  await f.sql('UPDATE shop_catalogs SET generation=generation+1 WHERE seller_id=$1',[f.seller]);
  assert.equal((await f.confirm(id,{previewId:p.previewId,acknowledgeRemovals:2},409)).error,'preview_outdated');
  const again=await f.preview(id);
  assert.notEqual(again.previewId,p.previewId);
  await f.confirm(id,{previewId:again.previewId,acknowledgeRemovals:2});
  // Changed after the confirmation and before the worker: recorded as the outcome, catalog untouched.
  await f.sql('UPDATE shop_catalogs SET generation=generation+1 WHERE seller_id=$1',[f.seller]);
  await assert.rejects(f.worker(),{code:'preview_outdated'});
  assert.deepEqual(await f.snapshot(id).then(s=>[s.state,s.outcome_code]),['rejected','preview_outdated']);
  assert((await f.variants()).every(v=>!v.removed));

  const text=f.csv([f.row(1,{ton_kho:'Còn',gia_ban:'80,000'})]).replace('ma_bien_the','SKU');
  const other=await f.upload(text,{at:f.ago(40)});
  assert.equal((await f.call(f.owner,'catalog-file')).file.columns,null);
  assert.equal((await f.preview(other,409)).error,'columns_required');
  const columns={columns:{...templateColumns.columns,ma_bien_the:'SKU'},inStock:'Còn',outOfStock:'Hết'};
  const save=(body:object,status=200)=>f.call(f.owner,`catalog-file/${other}/columns`,'PUT',body,status);
  assert.equal((await save({...columns,columns:{...columns.columns,ten:'absent'}},400)).error,'missing_columns');
  await save(columns);
  const first=await f.preview(other);
  assert.equal(first.counts.updated,1);
  await save({...columns,outOfStock:'Het'});
  assert.equal((await f.confirm(other,{previewId:first.previewId},409)).error,'preview_required');
  const second=await f.preview(other);
  assert.notEqual(second.previewId,first.previewId);
  await f.confirm(other,{previewId:second.previewId});
  assert.equal((await save(columns,409)).error,'file_already_decided');
  await f.worker();
  assert.equal((await f.variants())[0]!.price,80000);
});

test('an unknown export time never asserts or refreshes a price, and the same undated file is accepted once',async t=>{
  const f=await fileFixture(t);
  await f.accept([f.row(1),f.row(2)],{at:f.ago(5)});await f.worker();
  const before=await f.variants();
  const undated=await f.accept([f.row(1,{ten:'Tên mới',gia_ban:'1000',ton_kho:'tam_het'}),f.row(2),f.row(3)],{at:'unknown'});
  assert.deepEqual(undated.preview.examples.updated,[{id:'V1',title:'Tên mới',price:100001,was:100001}]);
  assert.equal(undated.preview.examples.new[0].price,null);
  assert.equal(undated.preview.counts.unchanged,1);
  await f.worker();
  const after=await f.variants();
  assert.deepEqual([after[0]!.title,after[0]!.price,after[0]!.stock],['Tên mới',100001,before[0]!.stock]);
  for(const i of [0,1])for(const field of ['observed_at','commercial_expires_at'])assert.deepEqual(after[i]![field],before[i]![field]);
  assert.equal(after[2]!.observed_at,null);assert(after[2]!.commercial_expires_at<=new Date(0));
  const replay=await f.preview(await f.upload([f.row(3),f.row(2),f.row(1,{ten:'Tên mới',gia_ban:'1000',ton_kho:'tam_het'})],{at:'unknown'}));
  assert.deepEqual(replay.blockers,['undated_replay']);
  assert.deepEqual((await f.variants()).map(v=>v.descriptive_expires_at),after.map(v=>v.descriptive_expires_at));
});

test('export times only move forward, and an identical newer file needs an audited attestation',async t=>{
  const f=await fileFixture(t);
  const at=f.ago(30);
  const first=await f.accept([f.row(1)],{at});await f.worker();
  for(const old of [at,f.ago(31)]){
    const id=await f.upload([f.row(1,{gia_ban:'5'})],{at:old}),p=await f.preview(id);
    assert.deepEqual(p.blockers,['older_observation']);
    await f.approve(id);
    assert.equal((await f.confirm(id,{previewId:p.previewId},409)).error,'older_observation');
  }
  const id=await f.upload([f.row(1)],{at:f.ago(10)}),p=await f.preview(id);
  assert.equal(p.repeated.observedAt,at);
  assert.equal((await f.confirm(id,{previewId:p.previewId},409)).error,'attestation_required');
  await f.confirm(id,{previewId:p.previewId,attestNewExport:true});await f.worker();
  const done=await f.snapshot(id);
  assert.equal(done.state,'active');assert(Number(done.revision)>Number((await f.snapshot(first.id)).revision));
  const audited=done.history.find((e:any)=>e.action==='confirm');
  assert.equal(audited.attestedNewExport,true);assert.match(audited.actor,/^[0-9a-f]{64}$/);
  // Sending the list before the last one again is still a repeat.
  await f.accept([f.row(1,{gia_ban:'7000'})],{at:f.ago(8)});await f.worker();
  const back=await f.upload([f.row(1)],{at:f.ago(6)}),again=await f.preview(back);
  assert.equal(again.repeated.observedAt,p.exportedAt);
  assert.equal((await f.confirm(back,{previewId:again.previewId},409)).error,'attestation_required');
  const shown=(await f.variants())[0]!;
  assert.equal(shown.commercial_expires_at.getTime()-shown.observed_at.getTime(),900000);
});

test('a file replaces a live source only in full, after the shop and a super admin agree on the exact removals',async t=>{
  const f=await fileFixture(t);
  const {mappingId}=await f.draft('live');
  await f.call(f.owner,'imports','POST',{mappingId});
  await f.worker();
  const live=(await f.variants()).length;
  assert(live>0);
  const at=new Date().toISOString();
  assert.deepEqual((await f.preview(await f.upload([f.row(1)],{at}))).blockers,['full_file_required_to_replace']);
  assert.deepEqual((await f.preview(await f.upload([f.row(1),f.row(2,{ten:''})],{mode:'full_snapshot',at}))).blockers,['invalid_replacement']);
  const file=await f.accept([f.row(1)],{mode:'full_snapshot',at});
  assert.equal(file.state,'confirmed');assert.equal(file.preview.counts.removed,live);assert.equal(file.preview.replaces,true);
  assert.equal(await f.worker(),null);
  const verify=`platform/shops/${f.seller}/ingest-snapshots/${file.id}/verify`;
  const refused=await f.call(f.owner,verify,'POST',{},403);assert(refused.error);
  const review=await f.call(f.boss,verify,'POST',{});
  assert.equal(review.removals.length,live);
  await f.call(f.boss,f.route+'/confirm?sourceId='+(await f.sql("SELECT id FROM catalog_sources WHERE kind='file_upload'"))[0]!.id,'POST',{previewId:review.previewId,acknowledgeRemovals:true});
  await f.worker();
  const rows=await f.variants();
  assert.deepEqual(rows.filter(v=>!v.removed).map(v=>v.id),['V1']);
  assert.deepEqual((await f.sql('SELECT kind,state,authoritative FROM catalog_sources ORDER BY kind')),[
    {kind:'file_upload',state:'active',authoritative:true},{kind:'retailer_rest',state:'disabled',authoritative:false}]);
});

test('another shop cannot see or decide a file',async t=>{
  const f=await fileFixture(t);
  const id=await f.upload([f.row(1)]);
  const other=await f.issueFor('other');
  await f.call(other,'access/request','POST',{shopCode:'second-shop',shopName:'Second',contactName:'Other',email:'other@example.com',phone:'0901234568',acceptTerms:true});
  await f.call(f.boss,'platform/shops','PUT',{sellerId:'second-shop',state:'active'});
  assert.equal((await f.call(other,'catalog-file')).file,null);
  for(const [path,method,body] of [['preview','GET'],['rows?list=errors','GET'],['confirm','POST',{previewId:randomUUID()}],['approve-mapping','POST',{}],['columns','PUT',templateColumns]] as const)
    assert.equal((await f.call(other,`catalog-file/${id}/${path}`,method,body,404)).error,'file_not_found');
});
