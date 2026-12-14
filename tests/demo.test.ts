import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomBytes,randomUUID} from 'node:crypto';
import {rm} from 'node:fs/promises';
import {fileFixture} from './fixtures/catalog-file.ts';
import {shopFixture} from './fixtures/catalog-source.ts';
import {allowsLoopback,fetchSnapshot} from '../apps/api/retailer.ts';
import {approveMapping,searchCatalog} from '../apps/api/catalog.ts';
import {loadSecretsKey} from '../apps/api/source-secrets.ts';
import {enqueueImport,runSourceJob} from '../apps/worker/jobs.ts';
import {retailerAdapter} from '../apps/retailer-adapter/server.ts';
import {defaultMapping} from '../packages/contracts/catalog.ts';
import {database} from '../apps/api/db.ts';
import {localPostgres} from '../scripts/local-postgres.ts';
import {migrate,rolePassword} from '../scripts/migrate.ts';
import {demoCsv,demoFeed} from '../scripts/demo-catalog.ts';
import {seedDemoShop} from '../scripts/demo-shop.ts';
import {pushCatalog} from '../scripts/demo-push.ts';
import {verifyRestore} from '../scripts/verify-restore.ts';

// What the Portal form proposes for the columns of the example view.
const mapping={version:2,availabilityValues:{inStock:'con_hang',outOfStock:'tam_het'},fields:{productId:'ma_san_pham',variantId:'ma_bien_the',title:'ten',price:'gia_ban',currency:'tien_te',
  availability:'ton_kho',url:'url',imageUrl:'anh',sourceRevision:'revision',productTitle:'ten_san_pham',category:'danh_muc',size:'kich_co',color:'mau'}};
const images='https://retailer.example';

test('loopback is for exact addresses the deployer listed, and never in production',()=>{
  const at=(env:NodeJS.ProcessEnv,origin='http://127.0.0.1:3101')=>allowsLoopback({APP_ENVIRONMENT:'demo',...env},origin);
  assert.equal(at({}),false);assert.equal(at({ALLOW_LOCAL_SOURCES:'false',TRUSTED_SOURCE_HOSTS:'127.0.0.1:3101'}),true);
  assert.equal(at({TRUSTED_SOURCE_HOSTS:'127.0.0.1:3101'},'http://127.0.0.1:3102'),false);
  assert.equal(at({ALLOW_LOCAL_SOURCES:'true'}),true);
  assert.equal(at({ALLOW_LOCAL_SOURCES:'true',TRUSTED_SOURCE_HOSTS:'127.0.0.1:3101',APP_ENVIRONMENT:'production'}),false);
  for(const bad of ['localhost:3101','127.0.0.1','10.0.0.5:80','*','http://127.0.0.1:3101','retailer:3101'])assert.throws(()=>at({TRUSTED_SOURCE_HOSTS:bad}),/TRUSTED_SOURCE_HOSTS/,bad);
});

test('a trusted source cannot redirect the reader, and a tunnel needs no loopback',async t=>{
  let reached=0;
  const inner=createServer((_req,res)=>{reached++;res.setHeader('content-type','application/json');res.end('{}')}).listen(0,'127.0.0.1');
  await once(inner,'listening');
  const address=(s:typeof inner)=>'http://127.0.0.1:'+(s.address() as {port:number}).port;
  const front=createServer((_req,res)=>{res.writeHead(302,{location:address(inner)+'/catalog/snapshot','content-type':'application/json'});res.end('{}')}).listen(0,'127.0.0.1');
  await once(front,'listening');
  const f=await fileFixture(t);
  f.closing.push(async()=>{front.close();inner.close()});
  await assert.rejects(fetchSnapshot(address(front),'t',true),/source_response_rejected/);assert.equal(reached,0);
  // A public name that resolves to this host is refused, as a shop could point its own name here.
  await assert.rejects(fetchSnapshot('https://localhost:3101','t',false),/private_source_address/);

  const shared=await approveMapping(f.pool,f.scope,defaultMapping,'bootstrap'),seen:unknown[]=[];
  await enqueueImport(f.pool,f.scope,shared);
  await runSourceJob(f.pool,f.scope,{shared:{origin:'https://feed.ngrok.example',token:'feed-token'},allowLocal:false,read:async(url,_token,local)=>{
    seen.push([url.host,local]);return {...f.data,total:f.data.items.length,complete:true,next_cursor:null,snapshot_id:'tunnel'}}});
  assert.deepEqual(seen,[['feed.ngrok.example',false]]);
  assert.equal((await f.sql("SELECT state FROM jobs WHERE mapping_id=$1",[shared]))[0]!.state,'succeeded');

  // A worker that trusts its own feed on this port still treats a shop's source as a stranger's, even when the saved row is altered.
  const draft=await f.draft('shop');
  for(const origin of ['http://127.0.0.1:3101','https://127.0.0.1:3101']){
    await f.call(f.boss,f.route,'PUT',{kind:'retailer_rest',config:{origin},secret:{token:'feed-token'}},400);
    await f.call(f.owner,'catalog-source','PUT',{kind:'retailer_rest',origin,token:'feed-token'},400);
  }
  const start=()=>f.call(f.owner,'imports','POST',{mappingId:draft.mappingId});
  await start();await f.worker();await start();
  const used:unknown[]=[];
  await runSourceJob(f.pool,f.scope,{shared:{origin:'http://127.0.0.1:3101',token:'feed-token'},registry:f.registry,allowLocal:true,read:async(url,_token,local)=>{
    used.push([url.host,local]);throw new Error('offline')}}).catch(()=>undefined);
  assert.deepEqual(used.at(-1),['shop.example',false]);
});

test('the demo shops connect through an adapter, a file and the Push API, and a restored copy is usable',{timeout:240000},async t=>{
  const f=await fileFixture(t);
  // The adapter's shop. Seeding again keeps what the shop changed, and the new password works.
  const first=randomUUID(),second=randomUUID();
  const rows=await seedDemoShop(f.pg.adminUrl,{password:first,imageOrigin:images});
  const shopUrl=new URL(f.pg.adminUrl);shopUrl.pathname='/demo_shop';
  const till=database(shopUrl.href);f.closing.push(()=>till.end());
  await till.query('UPDATE prices SET price=199000 WHERE variant_id=1');
  assert.equal(await seedDemoShop(f.pg.adminUrl,{password:second,imageOrigin:images}),rows);
  shopUrl.username='showmeout_reader';shopUrl.password=first;
  const old=database(shopUrl.href);await assert.rejects(old.query('SELECT 1'),/password authentication failed/);await old.end();
  shopUrl.password=second;
  const reader=database(shopUrl.href),token=randomUUID();
  const adapter=retailerAdapter({pool:reader,token,schema:'showmeout',view:'catalog',revisionView:'catalog_revision',revisionColumn:'revision',
    columns:'ma_san_pham,ma_bien_the,ten,gia_ban,tien_te,ton_kho,url,anh,revision,ten_san_pham,danh_muc,kich_co,mau'.split(',')});
  f.closing.push(()=>adapter.close(),()=>reader.end());
  const page=(await adapter.inject({url:'/catalog/snapshot',headers:{authorization:'Bearer '+token}})).json();
  assert.equal(page.items.length,rows);
  assert.equal(page.items.find((r:{ma_bien_the:string})=>r.ma_bien_the==='pos-ao-polo-M').gia_ban,'199000');
  f.use(async(url,secret)=>(await adapter.inject({url:url.pathname+url.search,headers:{authorization:'Bearer '+secret}})).json());
  await f.call(f.owner,'catalog-source','PUT',{kind:'retailer_rest',origin:'https://adapter.example',token});
  const {id:mappingId}=await f.call(f.owner,'mappings','POST',mapping);
  await f.call(f.owner,'imports','POST',{mappingId});await f.worker();

  // The other two shops.
  const shop=async(code:string)=>{
    const auth=await f.issueFor(code);
    await f.call(auth,'access/request','POST',{shopCode:code,shopName:code,contactName:'Owner',email:code+'@example.com',phone:'0901234567',acceptTerms:true});
    await f.call(f.boss,'platform/shops','PUT',{sellerId:code,state:'active'});
    return auth;
  };
  const csvShop=await shop('csv-shop');
  const sent=await f.send(demoCsv(images),{auth:csvShop});assert.equal(sent.status,201,JSON.stringify(sent.body));
  const preview=await f.call(csvShop,`catalog-file/${sent.body.id}/preview`);
  assert.deepEqual([preview.counts.new,preview.counts.invalid],[rows,0]);
  await f.call(csvShop,`catalog-file/${sent.body.id}/approve-mapping`,'POST',{});
  await f.call(csvShop,`catalog-file/${sent.body.id}/confirm`,'POST',{previewId:preview.previewId});await f.worker();

  const pushShop=await shop('push-shop'),{key}=await f.call(pushShop,'ingestion-keys','POST',{label:'demo'});
  const send=(async(url:URL,init:RequestInit)=>{
    const res=await f.api!.inject({url:url.pathname,method:init.method as 'POST',headers:{host:url.host,...init.headers as Record<string,string>},payload:init.body as string});
    return new Response(res.body,{status:res.statusCode});
  }) as typeof fetch;
  const push=(change?:{variant:string;price:number})=>pushCatalog(send,{origin:f.apiOrigin,key,imageOrigin:images,change},1);
  const staged=await push();assert.equal(staged.state,'staged');
  await f.call(pushShop,`ingest-snapshots/${staged.snapshot_id}/approve`,'POST',{});await f.worker();
  assert.equal((await push({variant:'push-ao-polo-M',price:189000})).state,'queued');await f.worker();

  await f.sql("UPDATE product_moderation SET state='visible'");
  const polos=async()=>(await searchCatalog(f.pool,f.scope,'áo polo',50)).map(v=>[v.retailerVariantId,v.priceMinor]).sort();
  assert.deepEqual((await polos()).map(([id])=>id),['pos-ao-polo-L@'+f.seller,'pos-ao-polo-M@'+f.seller],'the two new shops have not turned themselves on');
  await f.sql("UPDATE shops SET visibility='live'");
  assert.deepEqual(await polos(),[['csv-ao-polo-L@csv-shop',259000],['csv-ao-polo-M@csv-shop',259000],['pos-ao-polo-L@'+f.seller,259000],
    ['pos-ao-polo-M@'+f.seller,199000],['push-ao-polo-L@push-shop',259000],['push-ao-polo-M@push-shop',189000]]);
  await f.sql("UPDATE variants SET commercial_expires_at=now()");
  assert((await polos()).every(([,price])=>price===null));

  // A cold copy stands in for the dump: the same checks run against any restored database.
  const password=decodeURIComponent(new URL(f.pg.adminUrl).password);
  await adapter.close();await reader.end();await till.end();f.closing.length=0;
  const secrets=(await f.sql('SELECT secret_key_id FROM catalog_sources WHERE secret_ciphertext IS NOT NULL')).length;assert.equal(secrets,1);
  await f.close();
  const copy=await localPostgres({directory:f.pg.directory,password});
  t.after(async()=>{await copy.postgres.stop();await rm(copy.directory,{recursive:true,force:true,maxRetries:5,retryDelay:200})});
  const good=await verifyRestore(copy.databaseUrl,f.scope,f.keys);
  assert.equal(good.credentials,1);assert.equal(good.variants,rows*3);assert.equal(good.unexpired,rows*3);assert(good.found>0&&good.tables>10);
  await assert.rejects(verifyRestore(copy.databaseUrl,f.scope,loadSecretsKey({SOURCE_SECRETS_KEY:randomBytes(32).toString('base64')})),/1 of 1 source credentials/);
  await assert.rejects(verifyRestore(copy.databaseUrl,{...f.scope,tenant:randomUUID()},f.keys),/no data here/);
  const asAdmin=new URL(copy.adminUrl);asAdmin.pathname='/showmeout';
  await assert.rejects(verifyRestore(asAdmin.href,f.scope,f.keys),/application role/);

  // A deployment sets its own role passwords, and may change them.
  assert.throws(()=>rolePassword("x'; DROP ROLE showmeout_app --aaaaaaaa",'APP_DB_PASSWORD'),/APP_DB_PASSWORD/);
  await migrate(copy.adminUrl,{app:randomUUID()});
  await assert.rejects(verifyRestore(copy.databaseUrl,f.scope,f.keys),/password authentication failed/);
});

test('the demo feed file is a whole catalog that a shop can connect by its address',async t=>{
  const f=await shopFixture(t);
  f.feed.answer=async()=>({modified:true,body:Buffer.from(demoFeed('https://shop.example'))});
  await f.call(f.owner,'catalog-feed','PUT',{url:'https://shop.example/demo-feed.json',mode:'full_snapshot',refreshSeconds:900});
  const {file}=await f.call(f.owner,'catalog-feed/check','POST',{}),preview=await f.call(f.owner,`catalog-file/${file.id}/preview`);
  assert.deepEqual([preview.blockers,preview.counts.new,preview.counts.invalid],[[],12,0]);
  await f.call(f.owner,`catalog-file/${file.id}/approve-mapping`,'POST',{});
  await f.call(f.owner,`catalog-file/${file.id}/confirm`,'POST',{previewId:preview.previewId,acknowledgeRemovals:0});await f.worker();
  assert.equal((await f.registry.activeSource(f.seller))!.kind,'file_feed');
});
