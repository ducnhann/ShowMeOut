import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileFixture} from './fixtures/catalog-file.ts';
import {pushFixture} from './fixtures/ingest.ts';
import {shopFixture} from './fixtures/catalog-source.ts';
import {apiServer} from '../apps/api/server.ts';
import {AppError} from '../packages/contracts/errors.ts';
import {platformProfile} from '../apps/demo-client/ucp.ts';
import {getCatalogItem,listCatalogItems,searchCatalog} from '../apps/api/catalog.ts';
import {channelPolicy,setChannelPolicy} from '../apps/api/retailer-settings.ts';
import {defaultMapping} from '../packages/contracts/catalog.ts';
import type {TestContext} from 'node:test';

const path='catalog-source';
// A shop that sells V1 to V3 from a file, and an adapter with V2, V3 and V4.
async function migration(t:TestContext){
  const f=await fileFixture(t),template=f.data.items[0]!;
  const product=(n:number,revision=1)=>({...template,ma_san_pham:'P'+n,ma_bien_the:'V'+n,ten:'Áo mới '+n,gia_ban:String(200000+n),revision}) as typeof template;
  const offer=(...ns:number[])=>{f.data.items=ns.map(n=>product(n));f.data.revision=1;f.data.observed_at=new Date().toISOString()};
  offer(2,3,4);
  await f.accept([f.row(1),f.row(2),f.row(3)],{at:f.ago(5)});await f.worker();
  await f.sql("UPDATE product_moderation SET state='visible'");
  const own=(suffix:string,body:object={},status=200,auth=f.owner)=>f.call(auth,path+'/'+suffix,'POST',body,status);
  const put=(origin='https://new.example',token='fresh',status=200)=>f.call(f.owner,path,'PUT',{kind:'retailer_rest',origin,...(token?{token}:{})},status);
  const shown=async(auth=f.owner)=>(await f.call(auth,path)).review;
  const live=async()=>(await f.variants()).filter(v=>!v.removed).map(v=>v.id);
  const incumbent=async()=>(await f.sql('SELECT id,kind,state FROM catalog_sources WHERE authoritative'))[0]!;
  async function prepare(origin?:string){
    const source=await put(origin),{id:mappingId}=await f.call(f.owner,'mappings','POST',defaultMapping);
    return {sourceId:source.id as string,mappingId:mappingId as string};
  }
  return {...f,product,offer,own,put,shown,live,incumbent,prepare};
}

test('a shop replaces its source only after comparing exact IDs, agreeing to the removals and confirming that comparison',async t=>{
  const f=await migration(t),before=await f.incumbent();
  assert.equal((await f.own('compare',{mappingId:randomUUID()},409)).error,'source_not_configured');
  const staff=await f.registry.createSource(f.seller,{kind:'retailer_rest',config:{origin:'https://staff.example'},secret:{token:'s'}},'client:boss');
  const {sourceId,mappingId}=await f.prepare();
  // ShowMeOut's own preparation is neither shown to the shop, taken over nor switched off.
  assert.equal((await f.call(f.owner,path)).source.id,sourceId);
  assert.equal((await f.registry.getSource(f.seller,staff.id))!.state,'draft');
  await f.own('cancel',{sourceId:staff.id},404);
  assert.equal((await f.own('test')).ok,true);
  // Neither an import nor a connection test may stand in for the comparison.
  assert.equal((await f.call(f.owner,'imports','POST',{mappingId},409)).error,'replacement_required');
  assert.deepEqual([await f.incumbent(),await f.live()],[before,['V1','V2','V3']]);

  const compared=await f.own('compare',{mappingId});
  assert.deepEqual([compared.ok,compared.removed],[true,1]);
  const review=await f.shown();
  assert.deepEqual([review.current,review.removed,review.counts,review.examples],[true,1,{total:3,matched:2,added:1},[{id:'V1',title:'Áo thun 1'}]]);
  assert.deepEqual((await f.call(f.owner,path+'/removals')).rows,['V1']);
  const confirm=(change:object={},status=200,auth=f.owner)=>f.own('confirm',{sourceId,previewId:review.previewId,acknowledgeRemovals:1,...change},status,auth);
  assert.equal((await confirm({acknowledgeRemovals:0},409)).error,'acknowledge_removals_required');
  assert.equal((await confirm({previewId:randomUUID()},409)).error,'preview_outdated');
  // A colleague did not see this comparison, and a super admin confirms only what they compared themselves.
  const colleague=await f.issueFor('colleague');
  await f.sql(`INSERT INTO operators(tenant_id,environment,subject,role,state,seller_id) VALUES($1,$2,'colleague','operator','approved',$3)`,[f.scope.tenant,f.scope.environment,f.seller]);
  assert.equal(await f.shown(colleague),null);
  assert.equal((await confirm({},409,colleague)).error,'preview_outdated');
  await f.call(f.boss,f.route+'/confirm?sourceId='+sourceId,'POST',{previewId:review.previewId,acknowledgeRemovals:true},409);
  await f.call(f.boss,path+'/confirm','POST',{},403);

  // The source in use brings new data, so the comparison no longer holds.
  await f.accept([f.row(5)],{at:f.ago(3)});await f.worker();
  assert.equal((await confirm({},409)).error,'preview_outdated');
  assert.equal((await f.shown()).current,false);
  f.offer(2,3,4);
  await f.own('compare',{mappingId});
  const second=await f.shown();assert.deepEqual([second.current,second.removed],[true,2]);
  const ids=()=>f.sql("SELECT split_part(source_id,':',3) AS id,canonical_id,product_id FROM variants WHERE source_id ~ ':V[23]$' ORDER BY 1"),identity=await ids();
  // It changes once more between the confirmation and the worker. The old source stays.
  await f.own('confirm',{sourceId,previewId:second.previewId,acknowledgeRemovals:2});
  await f.sql('UPDATE shop_catalogs SET generation=generation+1');
  await assert.rejects(f.worker(),/preview_outdated/);
  assert.deepEqual(await f.incumbent(),before);
  // Confirmed by someone who has lost access since.
  const again=async()=>{f.offer(2,3,4);await f.own('compare',{mappingId});const r=await f.shown();await f.own('confirm',{sourceId,previewId:r.previewId,acknowledgeRemovals:r.removed})};
  await again();
  await f.sql("UPDATE operators SET state='revoked' WHERE subject='owner'");
  await assert.rejects(f.worker(),/approval_revoked/);
  await f.sql("UPDATE operators SET state='approved' WHERE subject='owner'");
  assert.deepEqual([await f.incumbent(),await f.live()],[before,['V1','V2','V3','V5']]);

  await again();await f.worker();
  assert.deepEqual(await f.incumbent(),{id:sourceId,kind:'retailer_rest',state:'active'});
  assert.deepEqual(await f.live(),['V2','V3','V4']);
  assert.deepEqual(await ids(),identity);
  const moderated=Object.fromEntries((await f.sql('SELECT product_id,state FROM product_moderation')).map(r=>[String(r.product_id).split('@')[0],r.state]));
  assert.deepEqual([moderated.P2,moderated.P4],['visible','pending_review']);
  assert.equal((await f.registry.getSource(f.seller,before.id))!.state,'disabled');
  assert.equal((await f.call(f.owner,path)).source,null);assert.equal(await f.shown(),null);
  assert(await f.sql("SELECT FROM catalog_sources WHERE id=$1 AND next_run_at IS NOT NULL",[sourceId]).then(r=>r.length===1));
  assert.equal((await f.put('https://new.example','other',409)).error,'source_in_use');
});

test('a bad row or a failed read gives no comparison, and giving up changes nothing',async t=>{
  const f=await migration(t),before=await f.incumbent(),{sourceId,mappingId}=await f.prepare();
  f.data.items[0]!.gia_ban='1.5';
  const bad=await f.own('compare',{mappingId});
  assert.deepEqual([bad.ok,bad.errorCode,bad.invalid],[false,'invalid_replacement',1]);
  f.use(async()=>{throw Object.assign(new Error('secret detail'),{code:'ECONNREFUSED'})});
  assert.deepEqual(await f.own('compare',{mappingId}),{ok:false,errorCode:'unreachable'});
  f.use(undefined);assert.equal(await f.shown(),null);
  f.offer(1,2,3);await f.own('compare',{mappingId});
  const kept=await f.shown();assert.equal(kept.removed,0);
  await f.own('cancel',{sourceId});
  assert.deepEqual([(await f.call(f.owner,path)).source,await f.shown(),await f.incumbent()],[null,null,before]);
  assert.equal((await f.own('confirm',{sourceId,previewId:kept.previewId,acknowledgeRemovals:0},409)).error,'source_superseded');
});

test('a source that would empty the shop, or reuse a removed or moved ID, is refused before anything is confirmed',async t=>{
  const f=await migration(t),before=await f.incumbent();
  const {mappingId}=await f.prepare();
  const refused=async(code:string)=>{const r=await f.own('compare',{mappingId});assert.deepEqual([r.ok,r.errorCode,await f.shown()],[false,code,null])};
  f.offer();await refused('no_valid_rows');
  f.offer(2,3);f.data.items[0]!.ma_san_pham='P9';await refused('product_changed');
  await f.sql("UPDATE variants SET tombstone_revision=1 WHERE source_id LIKE '%:V1'");
  f.offer(1,2,3);await refused('deleted_identifier');
  const errors=(await f.own('compare',{mappingId})).errors;assert.deepEqual(errors,[{row:1,code:'deleted_identifier'}]);
  // The super admin's check says the same.
  const draft=(await f.call(f.owner,path)).source.id;
  f.offer();assert.equal((await f.call(f.boss,f.route+'/verify?sourceId='+draft,'POST',{mappingId})).ok,false);
  assert.deepEqual([await f.incumbent(),await f.live()],[before,['V2','V3']]);
});

test("ShowMeOut's draft beside a source in use stays out of the shop's pages, and a first connection cannot be cancelled away",async t=>{
  const f=await migration(t),reads=f.reads.length;
  const staff=await f.registry.createSource(f.seller,{kind:'retailer_rest',config:{origin:'https://staff.example'},secret:{token:'staff-token'}},'client:boss');
  assert.doesNotMatch(JSON.stringify(await f.call(f.owner,'source')),/staff\.example/);
  assert.equal((await f.call(f.owner,'source/preview','POST',{mapping:defaultMapping},409)).error,'source_not_configured');
  assert.equal((await f.call(f.owner,'mappings','POST',defaultMapping,409)).error,'standard_mapping_required');
  assert.equal(f.reads.length,reads);
  // The owner still approves the fields of the draft ShowMeOut names.
  await f.call(f.owner,'mappings?sourceId='+staff.id,'POST',defaultMapping);

  const g=await shopFixture(t),first=await g.registry.createSource(g.seller,{kind:'retailer_rest',config:{origin:'https://first.example'},secret:{token:'s'}},'client:boss');
  assert.equal((await g.call(g.owner,path+'/cancel','POST',{sourceId:first.id},409)).error,'replacement_not_needed');
  assert.equal((await g.registry.getSource(g.seller,first.id))!.state,'draft');
});

test('a source that returns keeps the history of what it delivered',async t=>{
  const f=await migration(t);
  async function change(origin:string,revision:number){
    const p=await f.prepare(origin);
    f.offer(1,2,3);f.data.revision=revision;f.data.items.forEach(r=>{r.revision=revision});
    await f.own('compare',{mappingId:p.mappingId});const r=await f.shown();
    await f.own('confirm',{sourceId:p.sourceId,previewId:r.previewId,acknowledgeRemovals:r.removed});await f.worker();
    return p.sourceId;
  }
  const first=await change('https://a.example',50);await change('https://b.example',7);
  // The same address is the same publisher: what it already delivered still counts.
  await assert.rejects(change('https://a.example',49),/older_snapshot/);
  assert.equal(await change('https://a.example',51),first);
  assert.equal((await f.sql("SELECT FROM catalog_sources WHERE config->>'origin'='https://a.example'")).length,1);
});

test('a whole JSON feed replaces a refreshing adapter, while a CSV feed or a partial one never can',async t=>{
  const f=await shopFixture(t),{mappingId}=await f.draft('live');
  const refresh=async()=>{f.data.observed_at=new Date().toISOString();await f.call(f.owner,'imports','POST',{mappingId});await f.worker()};
  await refresh();
  const adapter=(await f.registry.activeSource(f.seller))!,url='https://shop.example/all.json';
  const put=(mode:string)=>f.call(f.owner,'catalog-feed','PUT',{url,mode,refreshSeconds:3600});
  const serve=(body:unknown)=>{f.feed.answer=async()=>({modified:true,body:Buffer.from(typeof body==='string'?body:JSON.stringify(body))})};
  const check=()=>f.call(f.owner,'catalog-feed/check','POST',{}),row=f.data.items[0]!;
  const whole=()=>serve({observed_at:new Date().toISOString(),total:1,items:[{...row,revision:undefined,gia_ban:'111000'}]});
  const csv='ma_san_pham,ma_bien_the,ten,gia_ban,ton_kho,url,anh\r\nP,V,Ten,1000,con_hang,https://a.example/1,https://a.example/1.jpg\r\n';
  const preview=async(id:string)=>f.call(f.owner,`catalog-file/${id}/preview`);
  await put('partial');serve(csv);
  assert.deepEqual((await preview((await check()).file.id)).blockers,['full_file_required_to_replace']);
  await put('full_snapshot');assert.deepEqual(await check(),{ok:false,errorCode:'full_needs_total'});

  whole();
  let feed=await f.call(f.owner,'catalog-feed');assert.equal(feed.replaces,true);
  const decide=async()=>{
    const {file}=await check(),p=await preview(file.id);
    assert.deepEqual([p.blockers,p.replaces,p.counts.removed],[[],true,f.data.items.length-1]);
    await f.call(f.owner,`catalog-file/${file.id}/approve-mapping`,'POST',{});
    return {id:file.id as string,body:{previewId:p.previewId,acknowledgeRemovals:p.counts.removed}};
  };
  const confirm=(d:Awaited<ReturnType<typeof decide>>,status=200)=>f.call(f.owner,`catalog-file/${d.id}/confirm`,'POST',d.body,status);
  // The adapter keeps refreshing while the shop reads the preview, and while the worker waits.
  const late=await decide();await refresh();
  assert.match((await confirm(late,409)).error,/preview_outdated|older_observation/);
  whole();const queued=await decide();await confirm(queued);
  await f.sql('UPDATE shop_catalogs SET generation=generation+1');
  await assert.rejects(f.worker(),/preview_outdated/);
  assert.equal((await f.registry.activeSource(f.seller))!.id,adapter.id);
  whole();await confirm(await decide());await f.worker();
  const used=(await f.registry.activeSource(f.seller))!;
  assert.deepEqual([used.kind,(await f.registry.getSource(f.seller,adapter.id))!.state],['file_feed','disabled']);
  feed=await f.call(f.owner,'catalog-feed');assert.deepEqual([feed.replaces,feed.source.state],[false,'active']);
  // Another address is a new candidate beside the running feed, whose schedule can still change.
  await f.call(f.owner,'catalog-feed','PUT',{url:url.replace('all','other'),mode:'full_snapshot',refreshSeconds:3600});
  feed=await f.call(f.owner,'catalog-feed');assert.deepEqual([feed.replaces,feed.source.state,feed.source.url],[true,'draft',url.replace('all','other')]);
  await f.call(f.owner,'catalog-feed','PUT',{url,mode:'full_snapshot',refreshSeconds:900});
  assert.equal((await f.call(f.owner,'catalog-feed')).source.url,url.replace('all','other'));
  assert.equal((await f.registry.activeSource(f.seller))!.refreshSeconds,900);
});

test('a shop compares and confirms its own pushed catalog',async t=>{
  const f=await pushFixture(t),adapter=await f.draft('adapter');
  await f.call(f.owner,'imports','POST',{mappingId:adapter.mappingId});await f.worker();
  const id=await f.push({revision:1},f.rows(1).slice(0,1)),verify=`ingest-snapshots/${id}/verify`;
  assert.equal((await f.call(f.owner,verify,'POST',{},409)).error,'replacement_required');
  await f.approve(id);await f.call(f.owner,verify,'POST',{});
  const {review}=await f.call(f.owner,path);
  assert.deepEqual([review.kind,review.sourceId,review.counts,review.removed],['push_api',f.sourceId,{total:1,matched:1,added:0},1]);
  assert.equal((await f.registry.activeSource(f.seller))!.id,adapter.source.id);
  await f.call(f.owner,path+'/confirm','POST',{sourceId:f.sourceId,previewId:review.previewId,acknowledgeRemovals:1});await f.worker();
  assert.deepEqual([(await f.registry.activeSource(f.seller))!.id,(await f.status(id)).state],[f.sourceId,'active']);
});

test('a pushed catalog is compared like any other, and discarding it leaves nothing to confirm',async t=>{
  const f=await pushFixture(t),adapter=await f.draft('adapter');
  f.data.items=[...f.data.items,{...f.data.items[0]!,ma_bien_the:'SKU:3:red'}];
  await f.call(f.owner,'imports','POST',{mappingId:adapter.mappingId});await f.worker();
  const send=async(revision:number,rows:ReturnType<typeof f.rows>)=>{const id=await f.push({revision},rows);await f.approve(id);return id};
  const verify=(id:string,status=200)=>f.call(f.owner,`ingest-snapshots/${id}/verify`,'POST',{},status);
  const skip=(id:string)=>f.call(f.owner,`ingest-snapshots/${id}/skip`,'POST',{confirm:true,reason:'wrong file'});
  const [row]=f.rows(1);
  let id=await send(1,[{...row!,ma_san_pham:'other'}]);
  assert.equal((await verify(id,409)).error,'product_changed');await skip(id);
  id=await send(2,[row!]);await verify(id);
  const {review}=await f.call(f.owner,path);
  assert(review.examples.some((e:{id:string})=>e.id==='SKU:3:red'),JSON.stringify(review.examples));
  await skip(id);
  assert.equal((await f.call(f.owner,path)).review,null);
});

test('the Portal leads from a new adapter to the comparison and the confirmation, and back',async t=>{
  const f=await migration(t),portal=f.portalFor(f.owner);
  const to=async(action:string,fields:Record<string,string>)=>(await portal.send(action,fields)).headers.location as string;
  const live=await portal.page('/catalog');
  assert.match(live,/href="\/catalog\?method=choose">Đổi nguồn sản phẩm/);
  assert.doesNotMatch(live,/action="\/actions\/adapter-connect"/);
  const choices=await portal.page('/catalog?method=choose');
  for(const method of ['adapter','feed']) {
    assert(choices.includes('href="/catalog?method='+method+'"'));
    const setup=await portal.page('/catalog?method='+method);
    assert(setup.includes('action="/actions/'+method+'-connect"'));
    if(method==='feed')assert.match(setup,/type="hidden" name="mode" value="full_snapshot"/);
  }
  assert.equal(await to('adapter-connect',{origin:'https://new.example',token:'fresh-secret'}),'/catalog?method=fields');
  let page=await portal.page('/catalog');
  assert.match(page,/Nguồn sản phẩm mới, chưa sử dụng/);assert.match(page,/so sánh với catalog hiện tại/);
  const {sourceId,mappingId}=await f.prepare();
  const field=(name:string)=>new RegExp(`name="${name}" value="([^"]+)"`).exec(page)![1]!;
  assert.equal(await to('switch-compare',{mappingId:randomUUID()}),'/catalog?switch=mapping_not_found#switch');
  assert.equal(await to('switch-compare',{mappingId}),'/catalog#switch');
  page=await portal.page('/catalog');
  assert.match(page,/id="switch"[\s\S]*Tôi đồng ý gỡ 1 phân loại/);assert.doesNotMatch(page,/fresh-secret/);
  assert.match(await portal.page('/catalog/switch/removals.csv'),/V1/);
  assert.equal(await to('switch-confirm',{sourceId,previewId:field('previewId'),removals:'0'}),'/catalog?switch=acknowledge_removals_required#switch');
  await f.accept([f.row(5)],{at:f.ago(3)});await f.worker();
  page=await portal.page('/catalog?switch=preview_outdated');
  assert.match(page,/Catalog đã thay đổi sau lần so sánh này/);assert.doesNotMatch(page,/switch-confirm/);
  f.offer(2,3,4);assert.equal(await to('switch-compare',{mappingId:/switch-compare[\s\S]*?name="mappingId" value="([^"]+)"/.exec(page)![1]!}),'/catalog#switch');
  page=await portal.page('/catalog');
  assert.equal(await to('switch-confirm',{sourceId,previewId:field('previewId'),removals:'2'}),'/catalog?switch=confirmed#switch');
  assert.match(await portal.page('/catalog?switch=confirmed'),/Bạn đã xác nhận đổi nguồn/);
  await f.worker();assert.equal((await f.incumbent()).id,sourceId);
  assert.equal(await to('adapter-connect',{origin:'https://third.example',token:'x'}),'/catalog?method=fields');
  assert.equal(await to('switch-cancel',{sourceId:(await f.call(f.owner,path)).source.id}),'/catalog');
  assert.equal((await f.call(f.owner,path)).source,null);
  // A shop's form is not a super admin's.
  assert.equal((await f.portalFor(f.boss).send('switch-cancel',{sourceId})).headers.location,'/platform');
});

test('a price past its time and an offer past its description are in no UCP or MCP answer',async t=>{
  const f=await shopFixture(t),{mappingId}=await f.draft('live'),platformUrl='https://platform.example/.well-known/ucp';
  await f.call(f.owner,'imports','POST',{mappingId});await f.worker();
  await f.sql("UPDATE product_moderation SET state='visible'");
  const api=apiServer(f.pool,{origin:'https://business.example',issuer:'https://identity.example/',scope:f.scope,guestShopping:true,
    authenticate:async()=>{throw new AppError('unauthorized',401)},ucp:{platformProfileUrl:platformUrl,platformProfile:platformProfile(true)}});
  f.closing.push(()=>api.close());
  await setChannelPolicy(f.pool,f.scope,{expectedRevision:(await channelPolicy(f.pool,f.scope)).revision,channels:{claude:true,web_agent:true}},'test');
  const ucp=async(route:string,payload:object)=>{
    const res=await api.inject({method:'POST',url:'/ucp/catalog/'+route,headers:{host:'business.example','ucp-agent':`profile="${platformUrl}"`,'request-id':randomUUID()},payload});
    return {status:res.statusCode,text:res.body,products:(res.json().products??[]) as {variants:{id:string}[]}[]};
  };
  const [gone]=await f.sql('SELECT canonical_id AS id,product_id AS product FROM variants ORDER BY source_id LIMIT 1');
  const id=gone!.id as string,everything=()=>Promise.all([ucp('search',{query:'tee'}),ucp('lookup',{ids:[id]}),ucp('product',{id}),ucp('product',{id:gone!.product})]);
  await f.sql("UPDATE variants SET item=jsonb_set(item,'{priceMinor}','987654') WHERE canonical_id=$1",[id]);
  const fresh=await everything();
  assert(fresh.slice(0,3).every(r=>r.status===200&&r.text.includes('987654')),JSON.stringify(fresh.map(r=>r.text.slice(0,300))));
  const only=async(change:string)=>{await f.sql("UPDATE variants SET commercial_expires_at=now()+interval '1 hour',descriptive_expires_at=now()+interval '1 hour'");await f.sql(`UPDATE variants SET ${change} WHERE canonical_id=$1`,[id])};
  // Stale: UCP, which must state a price, leaves the offer out. MCP keeps it without one.
  await only("commercial_expires_at=now()-interval '1 second'");
  for(const r of await everything())assert(!r.text.includes('987654')&&!r.products.some(p=>p.variants.some(v=>v.id===id)),r.text);
  const read=()=>Promise.all([searchCatalog(f.pool,f.scope,'tee',50),listCatalogItems(f.pool,f.scope)]);
  for(const rows of await read()){const row=rows.find(r=>r.id===id)!;assert.deepEqual([row.priceMinor,row.availability,row.snapshotFresh],[null,'unknown',false])}
  assert.equal((await getCatalogItem(f.pool,f.scope,id)).priceMinor,null);
  // Expired: gone from both, even if a price were still in time.
  await only("descriptive_expires_at=now()-interval '1 second'");
  for(const r of await everything())assert(!r.products.some(p=>p.variants.some(v=>v.id===id)),r.text);
  for(const rows of await read())assert(!rows.some(r=>r.id===id));
  await assert.rejects(getCatalogItem(f.pool,f.scope,id),{code:'not_found'});
  assert.match(await readFile(new URL('../docs/SHOPPING_AGENT_RESPONSE_GUIDELINES.md',import.meta.url),'utf8'),/Never state a stale price or stock level as current/);
});
