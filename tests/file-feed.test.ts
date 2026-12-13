import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type RequestListener} from 'node:http';
import type {AddressInfo} from 'node:net';
import {fileFixture,type Cells} from './fixtures/catalog-file.ts';
import {readFeed} from '../apps/api/retailer.ts';
import {parseFeed} from '../apps/worker/connectors/file-feed.ts';
import {enqueueImport} from '../apps/worker/jobs.ts';
import {scheduleDue} from '../apps/worker/scheduler.ts';
import {approveMapping} from '../apps/api/catalog.ts';
import {defaultMapping,type Mapping} from '../packages/contracts/catalog.ts';
import type {TestContext} from 'node:test';

const url='https://shop.example/export/products.csv';
async function feedFixture(t:TestContext){
  const f=await fileFixture(t);
  // One answer for every request until the next call.
  const serve=(body:unknown,validators:{etag?:string;lastModified?:string}={})=>{
    f.feed.answer=async()=>({modified:true,body:Buffer.from(typeof body==='string'?body:JSON.stringify(body)),...validators});
  };
  const json=(rows:object[],observed_at?:string,total=true)=>({...(observed_at?{observed_at}:{}),...(total?{total:rows.length}:{}),items:rows});
  const product=(n:number,change:object={})=>({ma_san_pham:'P'+n,ma_bien_the:'V'+n,ten:'Áo thun '+n,gia_ban:String(100000+n),tien_te:'VND',ton_kho:'con_hang',
    url:'https://shop.example/p'+n,anh:'https://shop.example/p'+n+'.jpg',...change});
  const save=(change:object={},status=200)=>f.call(f.owner,'catalog-feed','PUT',{url,mode:'partial',refreshSeconds:3600,...change},status);
  const check=(status=200)=>f.call(f.owner,'catalog-feed/check','POST',{},status);
  // The whole first connection, up to the running feed.
  async function connect(change:object={}){
    const source=await save(change),checked=await check();
    assert.equal(checked.ok,true,JSON.stringify(checked));
    const p=await f.preview(checked.file.id);await f.approve(checked.file.id);
    await f.confirm(checked.file.id,{previewId:p.previewId,...(p.mode==='full_snapshot'?{acknowledgeRemovals:p.counts.removed}:{})});
    await f.worker();
    return source.id as string;
  }
  // One scheduled run. Answers the run it left behind.
  async function run(){
    await f.sql("UPDATE catalog_sources SET next_run_at=now()-interval '1 second' WHERE authoritative");
    assert.equal(await scheduleDue(f.pool,f.scope,f.registry),1);
    await f.worker().catch(()=>undefined);
    await f.sql("UPDATE jobs SET state='dead' WHERE state='pending'");
    return (await f.call(f.owner,'sync-runs')).runs[0] as {id:string;outcome:string;errorCode:string|null;total:number;quarantined:number};
  }
  const stamped=(rows:Cells[],at:string)=>{const [head,...lines]=f.csv(rows).trimEnd().split('\r\n');return [head+',exported',...lines.map(l=>l+','+at)].join('\r\n')};
  return {...f,serve,json,product,save,check,connect,run,stamped};
}

test('the reader sends validators, follows no redirect and takes only a plain file of bounded size',async t=>{
  let answer:RequestListener=(_q,r)=>{r.end()};
  const seen:Record<string,unknown>[]=[];
  const server=createServer((q,r)=>{seen.push(q.headers);answer(q,r)});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));t.after(()=>new Promise(done=>{server.closeAllConnections();server.close(done)}));
  const at=new URL('http://127.0.0.1:'+(server.address() as AddressInfo).port+'/feed');
  const read=(headers={},timeout=5000)=>readFeed(at,headers,timeout,true);
  const refused=(code:string|RegExp,headers={})=>assert.rejects(read(headers),typeof code==='string'?{code}:code);
  answer=(_q,r)=>{r.writeHead(200,{etag:'"1"','last-modified':'Mon, 14 Dec 2026 01:00:00 GMT'});r.end('a,b')};
  assert.deepEqual(await read({authorization:'Bearer x'}),{modified:true,body:Buffer.from('a,b'),etag:'"1"',lastModified:'Mon, 14 Dec 2026 01:00:00 GMT'});
  assert.equal(seen[0]!.authorization,'Bearer x');assert.equal(seen[0]!['if-none-match'],undefined);
  answer=(_q,r)=>{r.writeHead(304);r.end()};
  assert.deepEqual(await read({etag:'"1"',lastModified:'L'}),{modified:false});
  assert.deepEqual([seen[1]!['if-none-match'],seen[1]!['if-modified-since'],seen[1]!['accept-encoding']],['"1"','L','identity']);
  // Nothing was asked, so nothing can be unchanged.
  await refused('source_response_rejected');
  for(const [status,headers,code] of [[302,{location:'http://127.0.0.1/other'},'source_response_rejected'],[401,{},'source_unauthorized'],[403,{},'source_unauthorized'],[500,{},'source_response_rejected'],
    [200,{'content-encoding':'gzip'},'source_response_rejected'],[200,{'content-type':'text/html; charset=utf-8'},'source_response_rejected']] as const){
    answer=(_q,r)=>{r.writeHead(status,headers);r.end('x')};await refused(code);
  }
  answer=(_q,r)=>{r.writeHead(200);r.end(Buffer.alloc(10*1024*1024+1))};await refused('file_too_large');
  answer=()=>{};await assert.rejects(read({},200),/timeout|aborted/i);
  await assert.rejects(readFeed(at),{code:'https_required'});
  await assert.rejects(readFeed(new URL('https://127.0.0.1/feed')),{code:'private_source_address'});
});

test('the two formats are told apart by content, and each says how complete and how old it is',()=>{
  const of=(value:unknown,column?:string)=>parseFeed(Buffer.from(typeof value==='string'?value:JSON.stringify(value)),column);
  const csv=of('id,at\r\nA,2026-12-14T08:00:00+07:00\r\nB,2026-12-14T08:00:00+07:00','at');
  assert.deepEqual([csv.file.format,csv.observed,csv.complete,csv.total,csv.rows[0]],['csv','2026-12-14T08:00:00+07:00',false,2,[2,'A','2026-12-14T08:00:00+07:00']]);
  assert.throws(()=>of('id,at\r\nA,1\r\nB,2','at'),{code:'inconsistent_observation'});
  assert.throws(()=>of('id\r\nA','at'),{code:'observed_column_missing'});
  assert.deepEqual([of([{a:1}]).complete,of({total:1,items:[{a:1}]}).complete],[false,true]);
  assert.throws(()=>of({total:2,items:[{a:1}]}),{code:'incomplete_snapshot'});
  assert.throws(()=>of([]),{code:'file_empty'});assert.throws(()=>of('{"items":'),{code:'invalid_source_json'});assert.throws(()=>of({rows:[]}),{code:'invalid_source_json'});
  assert.throws(()=>of(Array.from({length:10001},()=>1)),{code:'too_many_rows'});
  assert.throws(()=>parseFeed(Buffer.from([0xff,0xfe,0x41])),{code:'file_encoding'});
  const bad=of([{ten:'a\u0000b'},{ten:'x'.repeat(9000)},{ten:'ok'}]);
  assert.deepEqual(bad.file.errors,[{row:1,code:'invalid_value'},{row:2,code:'row_too_long'}]);assert.equal(bad.rows.length,1);
});

test('a shop connects a dated CSV feed, and an unchanged file never renews its prices',async t=>{
  const f=await feedFixture(t),at=f.ago(2);
  f.serve(f.stamped([f.row(1),f.row(2,{gia_ban:'1.5'})],at),{etag:'"one"'});
  await f.connect({observedColumn:'exported',authorization:'Bearer feed-token-1'});
  assert.equal(f.feed.requests[0]!.authorization,'Bearer feed-token-1');assert.equal(f.feed.requests[0]!.timeout,6000);
  const before=await f.variants();
  assert.deepEqual(before.map(v=>[v.id,v.price,v.observed_at.toISOString()]),[['V1',100001,at]]);
  assert.equal(before[0]!.commercial_expires_at.getTime(),Date.parse(at)+15*60000);

  // The server's own word that nothing changed, the same file under a new ETag, and the same rows in another order.
  f.feed.answer=async()=>({modified:false});
  assert.equal((await f.run()).outcome,'not_modified');
  assert.equal(f.feed.requests.at(-1)!.etag,'"one"');
  f.serve(f.stamped([f.row(2,{gia_ban:'1.5'}),f.row(1)],at),{etag:'"two"'});
  assert.equal((await f.run()).outcome,'not_modified');
  await f.run();assert.equal(f.feed.requests.at(-1)!.etag,'"two"');
  assert.deepEqual(await f.variants(),before);
  const health=await f.call(f.owner,'source-health');
  assert.equal(health.lastObservedAt,at);assert(Date.parse(health.lastSuccessAt)>Date.parse(at));

  // Another schedule is not another way of reading: what is known about the file stays known.
  await f.save({observedColumn:'exported',refreshSeconds:900});
  f.serve(f.stamped([f.row(2,{gia_ban:'1.5'}),f.row(1)],at));assert.equal((await f.run()).outcome,'not_modified');
  // Same time, other facts: one of the two files is wrong.
  f.serve(f.stamped([f.row(1,{gia_ban:'5000'})],at));
  assert.deepEqual([(await f.run()).errorCode],['same_revision_conflict']);
  f.serve(f.stamped([f.row(1,{gia_ban:'5000'})],f.ago(30)));
  assert.deepEqual([(await f.run()).errorCode],['older_observation']);
  assert.deepEqual(await f.variants(),before);
  const next=f.ago(1);
  f.serve(f.stamped([f.row(1,{gia_ban:'5000'}),f.row(3)],next));
  assert.equal((await f.run()).outcome,'success');
  assert.deepEqual((await f.variants()).map(v=>[v.id,v.price,v.observed_at.toISOString()]),[['V1',5000,next],['V3',100003,next]]);
  // A newer export with the same facts is new evidence.
  const newer=f.ago(0);f.serve(f.stamped([f.row(1,{gia_ban:'5000'}),f.row(3)],newer));
  assert.equal((await f.run()).outcome,'success');assert.equal((await f.variants())[0]!.observed_at.toISOString(),newer);
});

test('an undated feed keeps known prices, and only a checked exporter may date it with Last-Modified',async t=>{
  const f=await feedFixture(t),modified=new Date(Math.floor((Date.now()-60000)/1000)*1000);
  f.serve(f.csv([f.row(1)]),{lastModified:modified.toUTCString()});
  const id=await f.connect();
  const [first]=await f.variants();
  // Never dated, so never shown with a price.
  assert.equal(first!.observed_at,null);assert(first!.commercial_expires_at<=new Date());
  // The same old file published again with a new HTTP date proves nothing.
  f.serve(f.csv([f.row(1)]),{lastModified:new Date().toUTCString()});
  assert.equal((await f.run()).outcome,'not_modified');
  f.serve(f.csv([f.row(1,{ten:'Áo mới',gia_ban:'7000'})]));
  assert.equal((await f.run()).outcome,'success');
  assert.deepEqual((await f.variants()).map(v=>[v.title,v.price,v.observed_at]),[['Áo mới',100001,null]]);
  f.serve(f.csv([f.row(1)]));
  assert.equal((await f.run()).errorCode,'undated_replay');
  assert.equal((await f.call(f.owner,'source-health')).failedAttempts,0);

  const source=await f.registry.getSource(f.seller,id);
  // A running feed cannot start being read in another way without a preview.
  await f.call(f.boss,f.route+'?sourceId='+id,'PUT',{kind:'file_feed',config:{...source!.config,exporterSetsLastModified:true}},409);
  await f.sql("UPDATE catalog_sources SET config=config||'{\"exporterSetsLastModified\":true}',config_version=config_version+1 WHERE id=$1",[id]);
  f.serve(f.csv([f.row(1,{gia_ban:'8000'})]),{lastModified:modified.toUTCString()});
  assert.equal((await f.run()).outcome,'success');
  assert.deepEqual((await f.variants()).map(v=>[v.price,v.observed_at.toISOString()]),[[8000,modified.toISOString()]]);
});

test('only a JSON feed that proves its total may remove products',async t=>{
  const f=await feedFixture(t),{product}=f;
  await f.save({mode:'full_snapshot'});
  f.serve(f.csv([f.row(1)]));assert.deepEqual(await f.check(),{ok:false,errorCode:'full_needs_total'});
  f.serve(f.json([product(1)],f.ago(5),false));assert.deepEqual(await f.check(),{ok:false,errorCode:'full_needs_total'});
  f.serve(f.json([product(1,{dac_diem:{loai:'ao-thun',dip:[],mua:'all',doi_tuong:'unisex',chat_lieu:'100% cotton',dang:'regular',mo_ta:'Mềm'},revision:999}),product(2)],f.ago(5)));
  await f.connect({mode:'full_snapshot'});
  assert.deepEqual((await f.variants()).map(v=>[v.id,v.price]),[['V1',100001],['V2',100002]]);
  assert.match(JSON.stringify(await f.sql('SELECT item FROM variants')),/100% cotton/);
  // A row that cannot be named could be the one that would go missing.
  f.serve(f.json([product(1),{ten:'Không mã'}],f.ago(4)));
  const refused=await f.run();
  assert.deepEqual([refused.outcome,refused.errorCode],['rejected','unidentified_rows']);
  assert.deepEqual((await f.call(f.owner,`sync-runs/${refused.id}/quarantine`)).rows[0].row,2);
  f.serve({...f.json([product(1)],f.ago(3)),total:2});assert.equal((await f.run()).errorCode,'incomplete_snapshot');
  assert((await f.variants()).every(v=>!v.removed));
  // A bad row of a known variant keeps that variant.
  f.serve(f.json([product(1,{gia_ban:'1.5'}),product(3)],f.ago(2)));
  const partial=await f.run();
  assert.deepEqual([partial.outcome,partial.total,partial.quarantined],['partial',2,1]);
  assert.deepEqual((await f.variants()).map(v=>[v.id,v.removed]),[['V1',false],['V2',true],['V3',false]]);
  assert.deepEqual((await f.call(f.owner,`sync-runs/${partial.id}/quarantine`)).rows.map((r:{row:number;field:string})=>[r.row,r.field]),[[1,'gia_ban']]);
});

test('the Portal connects a feed, explains each refusal and keeps the credential to itself',async t=>{
  const f=await feedFixture(t),portal=f.portalFor(f.owner),fields={url,mode:'partial',observedColumn:'',refreshSeconds:'3600',authorization:'Bearer portal-secret-9'};
  assert.match(await portal.page('/catalog?system=export&frequency=often'),/id="recommendation"[\s\S]*?href="#feed"/);
  const to=async(action:string,body:Record<string,string>)=>(await portal.send(action,body)).headers.location as string;
  f.feed.answer=async()=>{throw Object.assign(new Error('x'),{code:'ENOTFOUND'})};
  assert.equal(await to('feed-connect',fields),'/catalog?feed=unreachable#feed');
  assert.match(await portal.page('/catalog?feed=unreachable'),/Không kết nối được tới đường dẫn này/);
  f.serve('<html>\nportal-secret-9</html>');assert.equal(await to('feed-connect',fields),'/catalog?feed=invalid_snapshot#feed');
  assert.equal(await to('feed-connect',{...fields,url:'https://127.0.0.1/a.csv'}),'/catalog?feed=invalid_input#feed');

  f.serve(f.csv([f.row(1),f.row(2,{gia_ban:'x'})]).replace('ten,','name,'));
  assert.equal(await to('feed-connect',{...fields,authorization:''}),'/catalog#feed');
  assert.equal(f.feed.requests.at(-1)!.authorization,'Bearer portal-secret-9');
  let page=await portal.page('/catalog');
  assert.match(page,/id="feed-preview"[\s\S]*Chọn cột trong file/);assert.doesNotMatch(page,/portal-secret-9/);
  const {file,source:file_source}=await f.call(f.owner,'catalog-feed'),back={id:file.id,back:'feed'};
  const columns=Object.fromEntries(['ma_san_pham','ma_bien_the','gia_ban','ton_kho','url','anh'].map(k=>[k,k]));
  const all={...Object.fromEntries(['ten_san_pham','danh_muc','kich_co','mau'].map(k=>[k,''])),...columns,ten:'name',inStock:'con_hang',outOfStock:'tam_het'};
  assert.equal(await to('file-columns',{...back,...all}),'/catalog#feed');
  page=await portal.page('/catalog');
  assert.match(page,/Dòng lỗi<\/p><p class="metric">1</);
  const previewId=/name="previewId" value="([^"]+)"/.exec(page)![1]!;
  assert.equal(await to('file-confirm',{...back,previewId}),'/catalog?feed=mapping_not_approved#feed');
  assert.equal(await to('file-confirm',{...back,previewId,approve:'on'}),'/catalog#feed');
  await f.worker();
  page=await portal.page('/catalog');
  assert.match(page,/ShowMeOut đang tự đọc file này/);assert.match(page,/ít nhất 45 phút/);
  // The running feed takes another schedule, not another way of reading or another address.
  assert.equal(await to('feed-connect',{...fields,authorization:'',refreshSeconds:'900'}),'/catalog#feed');
  assert.equal((await f.call(f.owner,'catalog-feed')).source.refreshSeconds,900);
  assert.equal(await to('feed-connect',{...fields,mode:'full_snapshot'}),'/catalog?feed=activation_required#feed');
  assert.equal(await to('feed-connect',{...fields,url:'https://other.example/a.csv'}),'/catalog?feed=replacement_required#feed');
  await f.check(409);
  // Nor may another mapping change what the confirmed columns mean.
  await f.call(f.owner,'mappings?sourceId='+file_source.id,'POST',defaultMapping,409);
  f.serve(f.csv([f.row(1),f.row(4)]).replace('ten,','name,'));
  assert.equal((await f.run()).outcome,'success');
  assert.match(await portal.page('/imports'),/Scheduled feed/);
  const stored=JSON.stringify([await f.sql('SELECT config,feed FROM catalog_sources'),await f.sql('SELECT * FROM sync_runs'),await f.sql('SELECT file,history FROM ingest_snapshots'),await f.sql('SELECT reason FROM platform_events')]);
  assert.doesNotMatch(stored,/portal-secret/);
});

test('one connection draft at a time, and a paused feed or a shop with another source is left alone',async t=>{
  const f=await feedFixture(t);
  await f.call(f.owner,'catalog-source','PUT',{kind:'retailer_rest',origin:'https://ready.example',token:'ready'});
  await f.save({authorization:'Bearer echoed-secret'});
  assert.equal((await f.call(f.owner,'catalog-source')).source,null);
  for(const [body,validators] of [[f.csv([f.row(1,{ten:'echoed-secret'})])],[f.csv([f.row(1)]),{etag:'"echoed-secret"'}],
    ['['+JSON.stringify(f.product(1,{ten:'@'})).replace('@','echoed\\u002dsecret')+']']] as [string,{etag:string}?][]){
    f.serve(body,validators);
    assert.deepEqual(await f.check(),{ok:false,errorCode:'invalid_snapshot'});
  }
  f.serve(f.csv([f.row(1)]));
  const id=await f.connect();
  // ShowMeOut prepares a replacement. The shop's own change of schedule leaves it alone.
  const draft=await f.registry.createSource(f.seller,{kind:'retailer_rest',config:{origin:'https://next.example'},secret:{token:'ready'}},'boss');
  await f.save({refreshSeconds:900});
  assert.equal((await f.registry.getSource(f.seller,draft.id))!.state,'draft');
  const source=(await f.registry.getSource(f.seller,id))!;
  // A mapping approved by any other way is neither scheduled nor, when asked for by name, read into the catalog.
  const odd=await approveMapping(f.pool,f.scope,{version:2,availabilityValues:{inStock:'con_hang',outOfStock:'tam_het'},fields:{...defaultMapping.fields,variantId:'ma_san_pham',url:'url',imageUrl:'anh',sourceRevision:'revision'}} as Mapping,'x',f.seller,id);
  await enqueueImport(f.pool,f.scope,odd,f.seller);
  await assert.rejects(f.worker(),/standard_mapping_required/);
  assert.equal((await f.run()).outcome,'not_modified');
  // Paused while the file was being read.
  f.feed.answer=async()=>{await f.registry.setState(source,'paused','boss');return {modified:true,body:Buffer.from(f.csv([f.row(1,{ten:'Muộn'})]))}};
  assert.equal((await f.run()).errorCode,'source_superseded');
  assert.equal((await f.variants())[0]!.title,'Áo thun 1');
  assert.equal(await scheduleDue(f.pool,f.scope,f.registry),0);
  await f.call(f.owner,'catalog-source','PUT',{kind:'retailer_rest',origin:'https://ready.example',token:'ready'},409);
  const shop2=await fileFixture(t);
  await shop2.accept([shop2.row(1)]);await shop2.worker();
  await shop2.call(shop2.owner,'catalog-feed','PUT',{url,mode:'partial',refreshSeconds:3600},409);
  assert.doesNotMatch(await shop2.portalFor(shop2.owner).page('/catalog'),/id="feed"/);
});
