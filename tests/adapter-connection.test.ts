import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {randomUUID} from 'node:crypto';
import type {AddressInfo} from 'node:net';
import {shopFixture} from './fixtures/catalog-source.ts';
import {fileFixture} from './fixtures/catalog-file.ts';
import {database} from '../apps/api/db.ts';
import {readJson} from '../apps/api/retailer.ts';
import {sourceProblem} from '../apps/api/shop-source.ts';
import {retailerAdapter} from '../apps/retailer-adapter/server.ts';
import {defaultMapping} from '../packages/contracts/catalog.ts';

test('every way a source can fail has one readable cause and repeats nothing from the source',{timeout:30000},async t=>{
  const answers:Record<string,(res:import('node:http').ServerResponse)=>void>={
    '/401':res=>res.writeHead(401,{'content-type':'application/json'}).end('{"error":"PRIVATE"}'),
    '/403':res=>res.writeHead(403,{'content-type':'application/json'}).end('{}'),
    '/500':res=>res.writeHead(500,{'content-type':'application/json'}).end('{"error":"PRIVATE"}'),
    '/html':res=>res.writeHead(200,{'content-type':'text/html'}).end('<p>PRIVATE'),
    '/text':res=>res.writeHead(200,{'content-type':'application/json'}).end('PRIVATE'),'/slow':()=>{}};
  const server=createServer((req,res)=>answers[req.url!]!(res));
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const at='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  const cause=(url:string,local=true)=>readJson(new URL(url),'token',local).then(()=>'ok',sourceProblem);
  assert.deepEqual(await Promise.all(['/401','/403','/500','/html','/text','/slow'].map(path=>cause(at+path))),
    ['unauthorized','unauthorized','invalid_snapshot','invalid_snapshot','invalid_snapshot','timeout']);
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  assert.equal(await cause(at+'/401'),'unreachable');
  assert.equal(await cause('https://does-not-exist.invalid/'),'unreachable');
  // A shop's address never reaches the private network.
  for(const url of ['https://127.0.0.1/','https://10.0.0.1/','http://example.com/'])assert.equal(await cause(url,false),'unreachable');
  assert.equal(sourceProblem(undefined),'invalid_snapshot');
});

test('a shop connects its first adapter itself, and the source in use is never edited in place',async t=>{
  const f=await shopFixture(t),path='catalog-source',portal=f.portalFor(f.owner);
  const put=(body:object,status=200)=>f.call(f.owner,path,'PUT',{kind:'retailer_rest',...body},status);
  const test=(body:object={},status=200)=>f.call(f.owner,path+'/test','POST',body,status);
  assert.deepEqual(await f.call(f.owner,path),{replaces:false,source:null,review:null});
  assert.equal((await test({},409)).error,'source_not_configured');
  for(const origin of ['http://shop.example','https://127.0.0.1','https://10.1.1.1','https://shop.example/path','https://user:x@shop.example'])
    assert.equal((await put({origin,token:'x'},400)).error,'invalid_input',origin);
  assert.equal((await put({origin:'https://one.example'},400)).error,'source_credentials_missing');
  for(const body of [{kind:'kiotviet',origin:'https://a.example',token:'x'},{origin:'https://a.example',token:'x',state:'active'},{origin:'https://a.example',token:'x',localDemo:true}])
    await put(body,400);

  const first=await put({origin:'https://one.example',token:'offline'});
  assert.deepEqual(Object.keys(first).sort(),['hasSecret','id','kind','origin','state']);
  assert.deepEqual(await test(),{ok:false,errorCode:'invalid_snapshot'});
  // The same address keeps its record and, without a new token, its saved one.
  assert.equal((await put({origin:'https://one.example'})).id,first.id);
  assert.equal((await put({origin:'https://one.example',token:'good'})).id,first.id);
  const ok=await test();
  assert.equal(ok.ok,true);assert(ok.fields.includes('ma_bien_the'));
  const wrong={version:2,fields:{productId:'a',variantId:'ma_bien_the',title:'ten',price:'b',currency:'tien_te',availability:'ton_kho',url:'url',imageUrl:'anh',sourceRevision:'revision'},
    availabilityValues:{inStock:'con_hang',outOfStock:'tam_het'}};
  assert.deepEqual(await test({mapping:wrong}),{ok:false,errorCode:'missing_fields',missing:['a','b']});
  const verified=await f.call(f.owner,path+'/verify','POST',{});
  assert.equal(verified.ok,true);assert.equal(verified.only_in_new,verified.valid);
  // Another address is another source and never receives the saved token.
  assert.equal((await put({origin:'https://two.example'},400)).error,'source_credentials_missing');
  const second=await put({origin:'https://two.example',token:'good'});
  assert.notEqual(second.id,first.id);
  assert.deepEqual((await f.sql('SELECT id,state FROM catalog_sources ORDER BY created_at')).map(r=>[r.id,r.state]),[[first.id,'disabled'],[second.id,'draft']]);

  // From the Portal: refused data comes back as a sentence, a working address opens the field form.
  const sent=async(fields:Record<string,string>)=>(await portal.send('adapter-connect',fields)).headers.location;
  assert.equal(await sent({origin:'https://127.0.0.1',token:'x'}),'/catalog?adapter=invalid_input#adapter');
  assert.equal(await sent({origin:'https://two.example',token:''}),'/catalog?method=fields');
  const page=await portal.page('/catalog');
  assert.match(page,/Đã đọc được dữ liệu từ adapter/);assert.match(page,/action="\/actions\/preview"/);
  assert(!page.includes('good'));
  assert.match(await portal.page('/catalog?adapter=unauthorized'),/Adapter từ chối mã truy cập/);
  assert.equal((await test()).ok,true);
  // Checks read the shop's server, so they are limited for each shop.
  assert.equal((await test({},429)).error,'rate_limited');

  const {id:mappingId}=await f.call(f.owner,'mappings','POST',defaultMapping);
  await f.call(f.owner,'imports','POST',{mappingId});await f.worker();
  assert.equal((await f.registry.activeSource(f.seller))!.id,second.id);
  assert.deepEqual(await f.call(f.owner,path),{replaces:true,source:null,review:null});
  assert.equal((await put({origin:'https://two.example',token:'good'},409)).error,'source_in_use');
  assert.equal((await test({},409)).error,'source_not_configured');
  // Another address is prepared beside it (tests/source-migration.test.ts).
  assert.equal((await put({origin:'https://three.example',token:'good'})).state,'draft');
  assert.equal((await f.registry.activeSource(f.seller))!.id,second.id);

  // Nobody else, and no secret anywhere it could be read back.
  await f.call(f.boss,path,'GET',undefined,403);await f.call(await f.issueFor('nobody'),path,'PUT',{},403);
  const stored=JSON.stringify(await f.sql('SELECT config,review FROM catalog_sources'))+JSON.stringify(await f.sql('SELECT * FROM platform_events'));
  assert(!stored.includes('good')&&!stored.includes('offline'));
});

test('a database set up from the example files reaches the catalog with sizes, colours and categories',{timeout:120000},async t=>{
  const f=await shopFixture(t),root=new URL('../apps/retailer-adapter/',import.meta.url);
  const adminUrl=new URL(f.pg.adminUrl),admin=database(adminUrl.href);
  await admin.query('CREATE DATABASE shop_pos');await admin.end();
  adminUrl.pathname='/shop_pos';
  const owner=database(adminUrl.href);
  await owner.query(`CREATE TABLE products(id int PRIMARY KEY,code text,name text,category text,image_url text,published boolean);
    CREATE TABLE variants(id int PRIMARY KEY,product_id int,sku text,size text,color text);
    CREATE TABLE prices(variant_id int,price numeric);CREATE TABLE inventory(variant_id int,quantity int);
    INSERT INTO products VALUES(1,'ao-01','Áo thun cotton','Áo thun','https://shop.example/1.jpg',true),(2,'an','Chưa bán','Áo thun','https://shop.example/2.jpg',false);
    INSERT INTO variants VALUES(1,1,'ao-01-M','M','Đen'),(2,1,'ao-01-L','L',NULL),(3,2,'an-1','M','Đen');
    INSERT INTO products SELECT i,'p'||i,'Quần '||i,'Quần','https://shop.example/q.jpg',true FROM generate_series(101,250) i;
    INSERT INTO variants SELECT i,i,'q-'||i,'M','Đen' FROM generate_series(101,250) i;
    INSERT INTO prices VALUES(1,150000),(2,160000),(3,1);INSERT INTO inventory VALUES(1,5),(2,0);
    INSERT INTO prices SELECT i,200000 FROM generate_series(101,250) i;`);
  await owner.query(await readFile(new URL('sql/catalog-view.example.sql',root),'utf8'));
  const password=randomUUID();
  await owner.query(`ALTER ROLE showmeout_reader PASSWORD '${password}'`);
  const env=parseEnv(await readFile(new URL('.env.example',root),'utf8')) as Record<string,string>;
  const readerUrl=new URL(adminUrl);readerUrl.username='showmeout_reader';readerUrl.password=password;
  const reader=database(readerUrl.href),token=randomUUID();
  const adapter=retailerAdapter({pool:reader,token,schema:env.CATALOG_SCHEMA,view:env.CATALOG_VIEW!,revisionView:env.CATALOG_REVISION_VIEW!,
    columns:env.CATALOG_COLUMNS!.split(','),revisionColumn:env.CATALOG_REVISION_COLUMN!});
  f.closing.push(()=>adapter.close(),()=>reader.end(),()=>owner.end());
  await assert.rejects(reader.query('SELECT * FROM products'),/permission denied/);
  // A shop of two pages can be read to the end as often as the steps below need. Reads left half way use up the four places.
  const get=async(cursor?:string)=>(await adapter.inject({url:'/catalog/snapshot'+(cursor?'?cursor='+cursor:''),headers:{authorization:'Bearer '+token}}));
  for(let i=0;i<6;i++){
    const first=(await get()).json(),last=(await get(first.next_cursor)).json();
    assert.deepEqual([first.total,first.items.length,last.items.length,last.complete],[152,100,52,true]);
    if(i===5)assert.equal((await get(first.next_cursor)).statusCode,200);
  }
  f.use(async(url,secret)=>{
    const res=await adapter.inject({url:url.pathname+url.search,headers:{authorization:'Bearer '+secret}});
    assert.equal(res.statusCode,200,res.body);return res.json();
  });
  const portal=f.portalFor(f.owner);
  assert.equal((await portal.send('adapter-connect',{origin:'https://catalog.shop.example',token})).headers.location,'/catalog?method=fields');
  // Every field of the form is chosen already. The shop only confirms.
  const form=await portal.page('/catalog'),chosen:Record<string,string>={inStock:'con_hang',outOfStock:'tam_het'};
  for(const [,name,options] of form.matchAll(/<select (?:required )?name="(\w+)">(.*?)<\/select>/gs)){
    const value=/value="(\w+)" selected/.exec(options!)?.[1];
    if(['productId','variantId','title','price','currency','availability','url','imageUrl','sourceRevision','productTitle','category','size','color'].includes(name!))chosen[name!]=value!;
  }
  assert.equal(Object.values(chosen).filter(Boolean).length,15,JSON.stringify(chosen));
  const failed=await portal.send('preview',{bad:'field'});
  assert.equal(failed.statusCode,400);
  assert.match(failed.body,/id="action-error"/);
  assert.match(failed.body,/action="\/actions\/preview"/);
  for(const [action,fields] of [['preview',chosen],['approve',{}],['import',{}]] as const){
    assert.equal((await portal.send(action,fields)).headers.location,'/catalog?method=review',action);
    const screen=await portal.page('/catalog?method=review');
    assert.doesNotMatch(screen,/action="\/actions\/preview"/);
    if(action==='preview'){
      assert.match(screen,/action="\/actions\/approve"/);
      assert.doesNotMatch(screen,/action="\/actions\/import"/);
      assert.match(await portal.page('/catalog?method=fields'),/action="\/actions\/preview"/);
    }else if(action==='approve'){
      assert.match(screen,/action="\/actions\/import"/);
      assert.doesNotMatch(screen,/action="\/actions\/approve"/);
    }else assert.match(screen,/id="import"/);
  }
  await f.worker();
  const items=async()=>(await f.sql("SELECT item FROM variants WHERE tombstone_revision IS NULL AND source_id LIKE '%:ao-%' ORDER BY source_id")).map(r=>r.item);
  const [large,medium]=await items();
  assert.deepEqual([medium.title,medium.priceMinor,medium.productTitle,medium.options],['Áo thun cotton M Đen',150000,'Áo thun cotton',{size:'M',color:'Đen'}]);
  assert(medium.category);assert.deepEqual(large.options,{size:'L'});assert.equal(large.availability,'out_of_stock');
  // A change in the shop's tables arrives with the next scheduled read. No trigger and no revision to maintain.
  await owner.query('UPDATE prices SET price=170000 WHERE variant_id=1;DELETE FROM variants WHERE id=2');

  const {scheduleDue}=await import('../apps/worker/scheduler.ts');
  await scheduleDue(f.pool,f.scope,f.registry,new Date(Date.now()+600000));await f.worker();
  assert.deepEqual((await items()).map(i=>[i.variantId,i.priceMinor]),[['ao-01-M@'+f.seller,170000]]);
});

test('connecting an adapter never races an import or another tab, and an unused one steps aside',async t=>{
  const f=await fileFixture(t),path='catalog-source';
  const put=(origin:string,token='good')=>f.api!.inject({method:'PUT',url:'/admin/'+path,headers:{host:new URL(f.apiOrigin).host,authorization:'Bearer '+f.owner},
    payload:{kind:'retailer_rest',origin,token}});
  const drafts=()=>f.sql("SELECT id,config->>'origin' AS origin,state,config_version,secret_ciphertext FROM catalog_sources WHERE kind='retailer_rest' ORDER BY created_at");
  const answers=await Promise.all(['https://one.example','https://two.example'].map(origin=>put(origin)));
  assert.deepEqual(answers.map(r=>r.statusCode),[200,200]);
  assert.deepEqual((await drafts()).map(r=>r.state).sort(),['disabled','draft']);

  // A shop from before the source registry has a draft without an address.
  await f.sql("UPDATE catalog_sources SET state='disabled'");
  await f.sql(`INSERT INTO catalog_sources(tenant_id,environment,seller_id,kind,state,created_by) VALUES($1,$2,$3,'retailer_rest','draft','migration-017')`,[f.scope.tenant,f.scope.environment,f.seller]);
  assert.equal((await put('https://one.example')).statusCode,200);
  const [empty]=await f.sql("SELECT id,state FROM catalog_sources WHERE config='{}'");assert.equal(empty!.state,'disabled');
  assert.equal((await f.sql('SELECT FROM platform_events WHERE target=$1',[f.seller+'/'+empty!.id])).length,1);
  await f.sql('UPDATE catalog_sources SET created_by=$2,state=$3,authoritative=$4 WHERE id=$1',[empty!.id,'static-fixture','active',true]);
  await f.sql("UPDATE catalog_sources SET state='disabled',authoritative=false,kind='file_upload' WHERE id=$1",[empty!.id]);

  // Of several drafts of one address, the newest one's token is kept.
  for(let i=0;i<6;i++)await f.call(f.boss,f.route,'PUT',{kind:'retailer_rest',config:{origin:'https://one.example'},secret:{token:'t'+i}});
  const kept=await f.call(f.owner,path,'PUT',{kind:'retailer_rest',origin:'https://one.example'});
  const used=await f.registry.resolveSource(kept.id,f.seller);assert(used.kind==='retailer_rest');assert.equal(used.secret!.token,'t5');

  // The last moment of a first import: the request has arrived, and the source becomes active before it gets the shop.
  const live=(await drafts()).find(r=>r.state==='draft')!,other=database(f.pg.databaseUrl),holder=await other.connect();
  f.closing.push(()=>other.end());
  for(const [origin,status] of [[live.origin as string,409],['https://three.example',200]] as const){
    await holder.query('BEGIN');
    await holder.query("SELECT set_config('app.tenant',$1,true),set_config('app.environment',$2,true)",[f.scope.tenant,f.scope.environment]);
    await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[[f.scope.tenant,f.scope.environment,f.seller].join('|')]);
    const waiting=put(origin,'wrong');await new Promise(resolve=>setTimeout(resolve,300));
    await holder.query("UPDATE catalog_sources SET state='active',authoritative=true WHERE id=$1",[live.id]);
    await holder.query('COMMIT');
    const res=await waiting;assert.deepEqual([res.statusCode,res.json().error],[status,status===409?'source_in_use':undefined],origin);
  }
  holder.release();
  const after=await drafts();assert.equal(after.length,3+6+1);
  assert.deepEqual(after.find(r=>r.id===live.id)!.secret_ciphertext,live.secret_ciphertext);
  await f.sql("UPDATE catalog_sources SET state='draft',authoritative=false WHERE id=$1",[live.id]);

  // The shop gives up on the adapter and goes live with a file.
  await f.accept([f.row(1)]);await f.worker();
  assert.equal((await f.registry.activeSource(f.seller))!.kind,'file_upload');
  assert((await drafts()).every(r=>r.state==='disabled'));
  assert.equal((await f.sql("SELECT FROM platform_events WHERE target=$1 AND state='disabled' AND reason='first_source_active'",[f.seller+'/'+live.id])).length,1);
  const reads=f.reads.length,source=await f.call(f.owner,'source');
  assert.equal(source.state,'not_configured');assert.equal(f.reads.length,reads);
});

test('a first adapter import quarantines a bad row, and says why when nothing can be imported',async t=>{
  const f=await shopFixture(t),items=f.data.items as unknown as Record<string,unknown>[];
  await f.call(f.owner,'catalog-source','PUT',{kind:'retailer_rest',origin:'https://one.example',token:'good'});
  const {id:mappingId}=await f.call(f.owner,'mappings','POST',defaultMapping),good=structuredClone(items);
  const attempt=(status:number)=>f.call(f.owner,'imports','POST',{mappingId},status);
  items.splice(0,items.length);assert.equal((await attempt(409)).error,'no_valid_rows');
  items.splice(0,items.length,...good.map(r=>({...r,gia_ban:'1.5'})));assert.equal((await attempt(409)).error,'no_valid_rows');
  items.splice(0,items.length,good[0]!,good[0]!);assert.equal((await attempt(409)).error,'duplicate_variant');
  items.splice(0,items.length,...good.map((r,n)=>n?r:{...r,gia_ban:'1.5'}));
  await attempt(200);await f.worker();
  const [done]=await f.sql('SELECT accepted,quarantined FROM imports');
  assert.deepEqual([done!.accepted,done!.quarantined],[good.length-1,1]);
});
