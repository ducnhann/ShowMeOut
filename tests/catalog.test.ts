import assert from 'node:assert/strict';
import test from 'node:test';
import { mapItem, sourceIdentity, normalizeSearch, SourcePageSchema, MappingSchema, defaultMapping } from '../packages/contracts/catalog.ts';
import { preview } from '../apps/api/catalog.ts';
import { retailerItems } from '../packages/contracts/retailer-fixture.ts';
import { readJson } from '../apps/api/retailer.ts';
import { fetchUcpProfile } from '../packages/contracts/ucp/remote.ts';
import {spawnSync} from 'node:child_process';

import {englishMapping,englishItem} from './fixtures/retailer-adapter.ts';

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
