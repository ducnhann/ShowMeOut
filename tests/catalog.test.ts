import assert from 'node:assert/strict';
import test from 'node:test';
import { mapItem, sourceIdentity, normalizeSearch, SourcePageSchema, MappingSchema, defaultMapping } from '../packages/contracts/catalog.ts';
import {shopFixture} from './fixtures/catalog-source.ts';
import {activate,approveMapping,searchCatalog} from '../apps/api/catalog.ts';
import {lockedCatalog,queueApproval} from '../apps/api/source-approval.ts';
import {scoped} from '../apps/api/db.ts';
import {fetchSnapshot} from '../apps/api/retailer.ts';
import {randomUUID} from 'node:crypto';
import { preview } from '../apps/api/catalog.ts';
import { retailerItems } from '../packages/contracts/retailer-fixture.ts';
import { readJson } from '../apps/api/retailer.ts';
import { fetchUcpProfile } from '../packages/contracts/ucp/remote.ts';
import {spawnSync} from 'node:child_process';

import {englishMapping,englishItem} from './fixtures/retailer-adapter.ts';

test('page clocks agree, first request bounds fallback, skew and missing push evidence fail',async t=>{
  await assert.rejects(fetchSnapshot('https://shop.example','echo-fixture',false,async()=>({
    snapshot_id:'echo',revision:1,total:1,items:[{...retailerItems[0],ten:'echo-fixture'}],next_cursor:null,complete:true
  })),/source_response_rejected/);
  const when=new Date(Date.now()-1200000).toISOString();
  const start=Date.now();
  const fallback=await fetchSnapshot('https://shop.example','token',false,async()=>({
    snapshot_id:'live',revision:1,total:0,items:[],next_cursor:null,complete:true
  }));
  assert(Date.parse(fallback.observedAt!)>=start && Date.parse(fallback.observedAt!)<=Date.now());
  const skewed=await fetchSnapshot('https://shop.example','token',false,async()=>({
    snapshot_id:'live',revision:1,total:0,items:[],next_cursor:null,complete:true,observed_at:new Date(Date.now()+60000).toISOString()
  }));
  assert.equal(skewed.observedAt,skewed.receivedAt);
  await assert.rejects(fetchSnapshot('https://shop.example','token',false,async url=>{
    const end=url.searchParams.has('cursor');
    return {snapshot_id:'same',items:[],total:0,revision:1,complete:end,next_cursor:end?null:'c',observed_at:end?undefined:when};
  }),/snapshot_changed/);
  const {draft,call,owner,sql,data,worker,registry,pool,scope,seller}=await shopFixture(t);
  const shared=await approveMapping(pool,scope,defaultMapping,'staff');
  await assert.rejects(activate(pool,scope,shared,0,{family:'live',revision:1,total:0,complete:true,items:[]}),/invalid_observation/);
  const a=await draft('adapter');
  data.observed_at=when;
  const run=()=>call(owner,'imports','POST',{mappingId:a.mappingId});
  const expiry=async()=> (await sql('SELECT observed_at,commercial_expires_at FROM variants ORDER BY source_id'))[0];
  await run();await worker();
  const old=await expiry();
  assert.equal(old.commercial_expires_at.getTime(),Date.parse(when)+900000);
  await run();await worker();assert.deepEqual(await expiry(),old);
  data.items.find(r=>r.ma_bien_the==='shirt-01-L')!.gia_ban='1.5';data.observed_at=new Date().toISOString();data.revision++;
  await run();await worker();assert.deepEqual(await expiry(),old);
  data.observed_at=new Date(Date.now()+180000).toISOString();
  await run();await assert.rejects(worker(),/invalid_observation/);
  await sql("UPDATE jobs SET state='dead' WHERE state='pending'");
  for(const kind of ['push_api','file_upload']){
    const s=await registry.createSource(seller,{kind,config:{}},'boss');
    const mappingId=await approveMapping(pool,scope,defaultMapping,'owner',seller,s.id);
    const receivedAt=new Date().toISOString();
    await scoped(pool,scope,async db=>{
      const {catalog,incumbent}=await lockedCatalog(db,scope,seller,s.id);
      await queueApproval(db,scope,seller,{id:randomUUID(),mode:'switch',actor:'boss',sourceId:s.id,version:1,mappingId,
        generation:catalog.generation,incumbent:incumbent.id,incumbentVersion:incumbent.config_version,removals:[],
        snapshot:{family:'manual',complete:true,items:[...retailerItems,{...retailerItems[0],ma_bien_the:'new'}],total:3,revision:1,receivedAt}});
    });
    if(kind==='push_api'){await assert.rejects(worker(),/invalid_observation/);await sql("UPDATE jobs SET state='dead' WHERE state='pending'");continue}
    await worker();
    const row=(await sql("SELECT * FROM variants WHERE source_id LIKE '%:new'"))[0];
    assert.equal(row.observed_at,null);
    assert(row.commercial_expires_at.getTime()<=Date.now());
    assert.equal(row.descriptive_expires_at.getTime()-Date.parse(receivedAt),7*86400000);
    assert.deepEqual((await sql("SELECT commercial_expires_at FROM variants WHERE source_id LIKE '%shirt-01-L'"))[0].commercial_expires_at,old.commercial_expires_at);
    await sql("UPDATE product_moderation SET state='visible'");
    const offer=(await searchCatalog(pool,scope,'')).find(item=>item.retailerVariantId==='new@'+seller)!;
    assert.equal(offer.priceMinor,null);
    assert.equal(offer.availability,'unknown');
    assert.equal(offer.observedAt,undefined);
    await scoped(pool,scope,async db=>{
      const {catalog}=await lockedCatalog(db,scope,seller,s.id);
      const items=[...retailerItems,{...retailerItems[0],ma_bien_the:'new'}].reverse().map(item=>({...item,revision:2}));
      await queueApproval(db,scope,seller,{id:randomUUID(),mode:'update',actor:'owner',sourceId:s.id,version:1,mappingId,
        generation:catalog.generation,incumbent:s.id,incumbentVersion:1,removals:[],
        snapshot:{family:'manual',complete:true,items,total:3,revision:2,receivedAt:new Date().toISOString()}});
    });
    await assert.rejects(worker(),/undated_replay/);
    assert.deepEqual((await sql("SELECT * FROM variants WHERE source_id LIKE '%:new'"))[0],row);
  }
});

test('replaying a live observation with positive clock skew keeps the first receipt and both expiries',async t=>{
  const {draft,call,owner,worker,data,sql,pool,scope,registry,seller}=await shopFixture(t);
  const {mappingId}=await draft('clockprobe');
  const shared=await approveMapping(pool,scope,defaultMapping,'staff');
  const raw=Date.now()+90000;
  const read=async()=>({...data,observed_at:new Date(raw).toISOString(),total:data.items.length,complete:true,next_cursor:null,snapshot_id:'clock'});
  data.observed_at=new Date(raw).toISOString();
  const run=async(generation:number)=>{
    await call(owner,'imports','POST',{mappingId});
    await worker();
    await activate(pool,scope,shared,generation,await fetchSnapshot('https://shop.example','clockprobe',false,read));
    return sql('SELECT source_id,observed_at,commercial_expires_at,descriptive_expires_at FROM variants ORDER BY source_id');
  };
  const first=await run(0);
  assert.equal(first.length,4);
  assert(first.every(r=>r.observed_at.getTime()<raw));
  const initial=(await registry.activeSource(seller))!.lastObservedAt;
  assert.deepEqual(await run(1),first);
  assert.deepEqual((await registry.activeSource(seller))!.lastObservedAt,initial);
  data.observed_at=new Date(raw+1).toISOString();
  await call(owner,'imports','POST',{mappingId});
  await worker();
  assert((await registry.activeSource(seller))!.lastObservedAt!>initial!);
});

test('switching CSV sources cannot revive expired descriptions from the same undated file',async t=>{
  const {pool,scope,registry,seller,worker,sql}=await shopFixture(t);
  async function stage(receivedAt:string,revision:number){
    const source=await registry.createSource(seller,{kind:'file_upload',config:{}},'boss');
    const mappingId=await approveMapping(pool,scope,defaultMapping,'owner',seller,source.id);
    await scoped(pool,scope,async db=>{
      const {catalog,incumbent}=await lockedCatalog(db,scope,seller,source.id);
      const items=retailerItems.map(row=>({...row,revision}));
      await queueApproval(db,scope,seller,{id:randomUUID(),mode:incumbent?'switch':'first',actor:incumbent?'boss':'owner',
        sourceId:source.id,version:source.configVersion,mappingId,generation:catalog.generation,removals:[],
        incumbent:incumbent?.id??null,incumbentVersion:incumbent?.config_version??null,
        snapshot:{family:'manual',complete:true,items,total:items.length,revision,receivedAt}});
    });
    return source.id;
  }
  const first=await stage(new Date(Date.now()-8*86400000).toISOString(),1);
  await worker();
  await sql("UPDATE product_moderation SET state='visible'");
  const deadlines=()=>sql('SELECT source_id,descriptive_expires_at,generation FROM variants ORDER BY source_id');
  const before=await deadlines();
  assert.equal(before.length,2);
  assert(before.every(row=>row.descriptive_expires_at.getTime()<Date.now()));
  const second=await stage(new Date().toISOString(),2);
  assert.notEqual(first,second);
  await assert.rejects(worker(),/undated_replay/);
  assert.deepEqual(await deadlines(),before);
  assert.deepEqual(await searchCatalog(pool,scope,''),[]);
  assert.equal((await registry.activeSource(seller))!.id,first);
  assert.equal((await registry.getSource(seller,second))!.state,'draft');
  assert.equal((await sql('SELECT FROM imports')).length,1);
});

test('v2 flat mapping and preview preserve v1 canonical facts and reject ambiguous transforms', () => {
  const mapping=MappingSchema.parse(englishMapping),item=englishItem();
  assert.deepEqual(mapItem(item,mapping),mapItem(retailerItems[0],defaultMapping));
  assert.deepEqual(preview([item],mapping),preview([retailerItems[0]]));
  const padded={...item,variant_id:item.variant_id+' '.repeat(150)};
  assert.equal(sourceIdentity(padded,mapping),mapItem(padded,mapping).variantId,'preview and activation identity use the same trimmed identifier validation');
  for(const value of ['row.price','price;DROP TABLE catalog','price()','x'.repeat(65)])assert.throws(()=>MappingSchema.parse({...englishMapping,fields:{...englishMapping.fields,price:value}}));
  assert.throws(()=>MappingSchema.parse({...englishMapping,availabilityValues:{inStock:'same',outOfStock:'same'}}));
  for(const price of ['1.5','-1','150,000','1e5','9007199254740992',1.5])assert.throws(()=>mapItem({...item,price},mapping));
  assert.equal(mapItem({...item,price:150000},mapping).priceMinor,150000);
  for(const change of [{currency:'USD'},{stock:'maybe'},{variant_id:''},{product_url:'http://unsafe.example'},{image_url:'https://user:pass@unsafe.example'},{revision:'9007199254740992'}]) {
    assert.throws(()=>mapItem({...item,...change},mapping));assert.equal(preview([{...item,...change}],mapping)[0]!.issue,'invalid_source_item');
  }
});

test('VND mapping rejects rounding, coercion and unsafe URLs; Vietnamese search preserves display separately', () => {
  assert.equal(mapItem(retailerItems[0]).priceMinor, 150000);
  for (const price of ['1.5','-1','150,000','1e5','NaN','9007199254740992']) assert.throws(() => mapItem({ ...retailerItems[0], gia_ban: price }));
  assert.equal(mapItem({ ...retailerItems[0], gia_ban: '150000.00' }).priceMinor, 150000);
  assert.throws(() => mapItem({ ...retailerItems[0], url: 'javascript:alert(1)' }));
  assert.equal(normalizeSearch(' Áo Đỏ '), 'ao do');
  assert.throws(() => SourcePageSchema.parse({ snapshot_id: 's', revision: 1, items: [], next_cursor: null, complete: false, total: 0 }));
});
test('retailer fetch refuses private targets and insecure nonlocal URLs', async () => {
  await assert.rejects(readJson(new URL('https://127.0.0.1/secrets'), 'never-send'), /private_source_address/);
  await assert.rejects(readJson(new URL('http://example.com/secrets'), 'never-send'), /https_required/);
});
test('UCP profile discovery refuses private or insecure addresses', async () => {
  await assert.rejects(fetchUcpProfile('https://127.0.0.1/.well-known/ucp'), /invalid_ucp_profile_url/);
  await assert.rejects(fetchUcpProfile('http://business.example/.well-known/ucp'), /invalid_ucp_profile_url/);
});

test('catalog source selects its own complete credential pair and preserves legacy fallback',async()=>{
  const {catalogSource}=await import('../apps/api/retailer.ts');
  const legacy={RETAILER_ORIGIN:'https://commerce.example',RETAILER_TOKEN:'commerce-token'};
  assert.deepEqual(catalogSource(legacy),{origin:legacy.RETAILER_ORIGIN,token:legacy.RETAILER_TOKEN});
  assert.deepEqual(catalogSource({...legacy,CATALOG_SOURCE_ORIGIN:'https://catalog.example',CATALOG_SOURCE_TOKEN:'catalog-token'}),{origin:'https://catalog.example',token:'catalog-token'});
  assert.deepEqual(catalogSource({...legacy,CATALOG_SOURCE_ORIGIN:'',CATALOG_SOURCE_TOKEN:''}),catalogSource(legacy));
  assert.equal(catalogSource({}),undefined);
  assert.equal(catalogSource({RETAILER_ORIGIN:legacy.RETAILER_ORIGIN}),undefined,'optional API catalog config must not require a worker token');
  for(const invalid of [{...legacy,CATALOG_SOURCE_ORIGIN:'https://catalog.example'},{CATALOG_SOURCE_TOKEN:'token'},{CATALOG_SOURCE_ORIGIN:'https://user:secret@catalog.example',CATALOG_SOURCE_TOKEN:'token'},{CATALOG_SOURCE_ORIGIN:'https://catalog.example/sql?query=unsafe',CATALOG_SOURCE_TOKEN:'token'}])assert.throws(()=>catalogSource(invalid));
});

test('retailer adapter startup errors never echo a database credential',()=>{
  for(const address of ['postgres://user:PRIVATE_DB_PASSWORD@','https://user:PRIVATE_DB_PASSWORD@wrong.example']){
    const result=spawnSync(process.execPath,['--import','tsx','apps/retailer-adapter/main.ts'],{encoding:'utf8',windowsHide:true,timeout:10000,
      env:{...process.env,CATALOG_DATABASE_URL:address,CATALOG_VIEW:'catalog_view',CATALOG_REVISION_VIEW:'revision_view',CATALOG_COLUMNS:'revision',CATALOG_REVISION_COLUMN:'revision',CATALOG_ADAPTER_TOKEN:'synthetic-adapter-token-at-least32chars'}});
    assert.notEqual(result.status,0);assert.match(result.stderr,/PostgreSQL catalog URL required/);assert(!result.stderr.includes('PRIVATE_DB_PASSWORD'));
  }
});
