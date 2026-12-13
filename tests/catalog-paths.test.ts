import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fileFixture,type Cells} from './fixtures/catalog-file.ts';
import {pushFixture} from './fixtures/ingest.ts';
import {shopFixture} from './fixtures/catalog-source.ts';
import {database} from '../apps/api/db.ts';
import {catalogCategories,getCatalogItem,searchCatalog} from '../apps/api/catalog.ts';
import {productsView,productView,toolResult} from '../apps/api/mcp-app.ts';
import {retailerAdapter} from '../apps/retailer-adapter/server.ts';
import {fileFields} from '../packages/contracts/catalog-file.ts';

const sizes=['S','M','L','XL',''],colors=['Đen','Trắng, kem','',"Xanh \"navy\""],groups=['Áo thun','giay_dep','Không có trong danh mục',''];
const good=(n:number,round=1):Cells=>({ma_san_pham:'P'+Math.floor(n/4),ma_bien_the:'V'+String(n).padStart(3,'0'),ten:`Áo số ${n} lần ${round}`,gia_ban:String(100000+n*1000*round),
  ton_kho:n%3?'con_hang':'tam_het',url:'https://shop.example/p/'+n+'?a=1&b=2',anh:`https://shop.example/${n}.jpg`,ten_san_pham:n%5?'Áo số '+Math.floor(n/4):'',
  danh_muc:groups[n%4]!,kich_co:sizes[n%5]!,mau:colors[n%4]!});
// Ten rows of each round are wrong, in ways all three paths can carry. The paths do differ in how they write a value: an empty optional
// fact is left out of a push, and only a file may group thousands ("150.000"). The helpers below follow each path's own document.
const wrong=(n:number,at:number):Cells=>n%50===at?[{gia_ban:'1.5'},{gia_ban:''},{url:'http://shop.example/x'},{ten:''},{anh:'khong-phai-link'}][Math.floor(n/50)%5]!:{};
const initial=(n:number):Cells=>({...good(n),...wrong(n,3)}),second=(n:number):Cells=>({...good(n,2),...wrong(n,7)});
const rows=(make:(n:number)=>Cells)=>Array.from({length:500},(_,n)=>make(n));

// What shoppers and reviewers see, without the two things that belong to the path itself: revision and time.
async function result(f:Awaited<ReturnType<typeof shopFixture>>){
  const items=await f.sql("SELECT source_id,item-'sourceRevision' AS item,search_text FROM variants WHERE tombstone_revision IS NULL ORDER BY source_id");
  const quarantined=await f.sql('SELECT source_id,reason FROM quarantine WHERE import_id=(SELECT id FROM imports ORDER BY generation DESC LIMIT 1) ORDER BY source_id');
  return {items,quarantined};
}
type Stages=[Awaited<ReturnType<typeof result>>,Awaited<ReturnType<typeof result>>];

async function pull(t:Parameters<typeof shopFixture>[0]):Promise<Stages>{
  const f=await shopFixture(t),url=new URL(f.pg.adminUrl);url.pathname='/showmeout_retailer';
  const owner=database(url.href),password=randomUUID(),token=randomUUID(),columns=[...fileFields,'tien_te','revision'];
  await owner.query(`CREATE TABLE shop_rows(${columns.map(c=>c+' text').join(',')});CREATE TABLE shop_revision(revision bigint);INSERT INTO shop_revision VALUES(0);
    CREATE VIEW shop_view AS SELECT * FROM shop_rows;CREATE VIEW shop_revision_view AS SELECT * FROM shop_revision;
    CREATE ROLE paths_reader LOGIN PASSWORD '${password}';GRANT SELECT ON shop_view,shop_revision_view TO paths_reader;`);
  url.username='paths_reader';url.password=password;
  const reader=database(url.href),adapter=retailerAdapter({pool:reader,token,view:'shop_view',revisionView:'shop_revision_view',columns,revisionColumn:'revision'});
  f.closing.push(()=>adapter.close(),()=>reader.end(),()=>owner.end());
  const load=async(items:Cells[],revision:number)=>{
    await owner.query('TRUNCATE shop_rows');
    await owner.query(`INSERT INTO shop_rows SELECT * FROM jsonb_populate_recordset(NULL::shop_rows,$1)`,[JSON.stringify(items.map(r=>({...r,tien_te:'VND',revision})))]);
    await owner.query('UPDATE shop_revision SET revision=$1',[revision]);
  };
  f.use(async(at,secret)=>{
    const res=await adapter.inject({url:at.pathname+at.search,headers:{authorization:'Bearer '+secret}});
    assert.equal(res.statusCode,200,res.body);return res.json();
  });
  await load(rows(initial),1);
  await f.call(f.owner,'catalog-source','PUT',{kind:'retailer_rest',origin:'https://shop.example',token});
  const {id:mappingId}=await f.call(f.owner,'mappings','POST',{version:2,fields:{productId:'ma_san_pham',variantId:'ma_bien_the',title:'ten',price:'gia_ban',currency:'tien_te',
    availability:'ton_kho',url:'url',imageUrl:'anh',sourceRevision:'revision',productTitle:'ten_san_pham',category:'danh_muc',size:'kich_co',color:'mau'},availabilityValues:{inStock:'con_hang',outOfStock:'tam_het'}});
  await f.call(f.owner,'imports','POST',{mappingId});await f.worker();
  const first=await result(f);
  await load(rows(second),2);
  await f.call(f.owner,'imports','POST',{mappingId});await f.worker();
  return [first,await result(f)];
}
async function push(t:Parameters<typeof shopFixture>[0]):Promise<Stages>{
  const f=await pushFixture(t);
  // The documented row format: empty facts are left out and options are one object.
  const json=(items:Cells[],revision:number)=>items.map(({kich_co,mau,...row})=>({...Object.fromEntries(Object.entries(row).filter(([name,value])=>value||!['ten_san_pham','danh_muc'].includes(name))),
    tien_te:'VND',revision,...(kich_co||mau?{thuoc_tinh:{...(kich_co?{kich_co}:{}),...(mau?{mau}:{})}}:{})}));
  await f.approve(await f.push({revision:1},json(rows(initial),1)));await f.worker();
  const first=await result(f);
  await f.push({revision:2,mode:'partial'},json(rows(second),2));await f.worker();
  return [first,await result(f)];
}
async function file(t:Parameters<typeof shopFixture>[0]):Promise<Stages>{
  const f=await fileFixture(t);
  const csv=(items:Cells[])=>[fileFields.join(','),...items.map(r=>fileFields.map(name=>'"'+(r[name]??'').replaceAll('"','""')+'"').join(','))].join('\r\n')+'\r\n';
  await f.accept(csv(rows(initial)),{at:f.ago(3)});await f.worker();
  const first=await result(f);
  await f.accept(csv(rows(second)),{at:f.ago(2)});await f.worker();
  return [first,await result(f)];
}

test('500 rows give the same catalog and the same quarantine through the adapter, the Push API and a CSV file',{timeout:180000},async t=>{
  const [pulled,pushed,uploaded]=await Promise.all([pull(t),push(t),file(t)]);
  assert.equal(pulled[0].items.length,490);assert.equal(pulled[0].quarantined.length,10);
  assert.equal(pulled[1].quarantined.length,10);
  const item=pulled[0].items.find(r=>r.item.variantId.startsWith('V001'))!.item;
  assert.deepEqual([item.priceMinor,item.availability,item.options,item.sourceCategory??item.category],[101000,'in_stock',{size:'M',color:'Trắng, kem'},'giay_dep']);
  // A rejected row keeps its last accepted version on every path.
  assert.equal(pulled[1].items.find(r=>r.item.variantId.startsWith('V007'))!.item.priceMinor,107000);
  assert.equal(pulled[1].items.find(r=>r.item.variantId.startsWith('V008'))!.item.priceMinor,116000);
  assert.equal(pulled[1].items.length,500);
  for(const round of [0,1] as const){
    assert.deepEqual(pushed[round],pulled[round],'push, round '+(round+1));
    assert.deepEqual(uploaded[round],pulled[round],'file, round '+(round+1));
  }
});

test('an expired price is in no MCP answer, satisfies no budget, and leaves a link to the shop',async t=>{
  const f=await pushFixture(t);
  await f.baseline(100);
  await f.sql("UPDATE product_moderation SET state='visible'");
  const [row]=await f.sql("UPDATE variants SET commercial_expires_at=now()-interval '1 second',item=jsonb_set(item,'{priceMinor}','987654') WHERE source_id LIKE '%shirt-01-M' RETURNING canonical_id");
  const find=(price={})=>searchCatalog(f.pool,f.scope,'tee',10,undefined,price);
  const wrap=toolResult('failed'),list=await wrap(()=>find(),productsView),one=await wrap(()=>getCatalogItem(f.pool,f.scope,row!.canonical_id),productView);
  for(const answer of [list,one])assert(!JSON.stringify(answer).includes('987654'));
  const shown=(one as unknown as {structuredContent:{item:Record<string,unknown>}}).structuredContent.item;
  assert.deepEqual([shown.priceMinor,shown.availability],[null,'unknown']);assert.match(String(shown.retailerUrl),/^https:/);
  // A shop whose prices all expired still sells these kinds of product.
  await f.sql('UPDATE variants SET commercial_expires_at=now()');
  assert.equal((await catalogCategories(f.pool,f.scope)).total,1);
  for(const range of [{max:1000000},{min:900000}])assert(!(await find(range)).some(r=>r.id===row!.canonical_id));
  assert((await find()).some(r=>r.id===row!.canonical_id));
});
