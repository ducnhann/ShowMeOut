import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileFixture,type Cells} from './fixtures/catalog-file.ts';
import {recommend} from '../apps/retailer-portal/connect-view.ts';
import {exportTime} from '../apps/retailer-portal/file-view.ts';
import {onboardingSystems} from '../apps/api/onboarding.ts';
import {parseCsv} from '../packages/contracts/catalog-file.ts';

// PORTAL_HTML=<folder> keeps the rendered pages for a visual check.
const keep=async(name:string,html:string)=>{
  const folder=process.env.PORTAL_HTML;
  if(folder){await mkdir(folder,{recursive:true});await writeFile(`${folder}/${name}.html`,html)}
};
// What a datetime-local field holds for a moment, read as Vietnam time.
const local=(at:string)=>new Date(Date.parse(at)+7*3600000).toISOString().slice(0,19);

async function portalFixture(t:Parameters<typeof fileFixture>[0]){
  const f=await fileFixture(t);
  const portal=f.portalFor(f.owner);
  async function upload(content:Cells[]|Buffer|string|undefined,fields:Record<string,string>={},proof=portal.csrf,as=portal){
    const form=new FormData();
    form.set('csrf',proof);
    if(content!==undefined)form.set('file',new File([Array.isArray(content)?f.csv(content):typeof content==='string'?content:new Uint8Array(content)],'san-pham.csv',{type:'text/csv'}));
    for(const [name,value] of Object.entries({mode:'partial',exportedAt:'',...fields}))form.set(name,value);
    const sent=new Response(form);
    return as.raw('/actions/file-upload',Buffer.from(await sent.arrayBuffer()),sent.headers.get('content-type')!);
  }
  return {...f,...portal,uploadForm:upload};
}
const hidden=(html:string,name:string)=>new RegExp(`name="${name}" value="([^"]*)"`).exec(html.slice(html.indexOf('/actions/file-confirm')))?.[1];

test('each answer pair has a usable recommendation, and only file prices that change often carry the warning',()=>{
  for(const system of onboardingSystems)for(const frequency of ['often','daily','weekly'] as const){
    const {use,later,priceWarning}=recommend(system,frequency);
    assert(use.length);assert(!use.includes('kiotviet'));assert.equal(use.includes('feed'),system==='export');
    assert.equal(priceWarning,use.includes('csv')&&frequency!=='weekly');
    assert.deepEqual(later,system==='kiotviet'?['kiotviet']:[]);
  }
  assert.deepEqual(recommend('database','often'),{use:['adapter','help'],later:[],priceWarning:false});
  assert.deepEqual(recommend('kiotviet','weekly').use,['csv','help']);
  assert.equal(exportTime('2026-12-13T08:30',false),'2026-12-13T08:30:00+07:00');
  for(const bad of ['',undefined,'2026-12-13','now'])assert.equal(exportTime(bad,false),undefined);
  assert.equal(exportTime('',true),'unknown');
});

test('a new shop answers two questions, uploads a file, reviews it and imports it from the Portal',async t=>{
  const f=await portalFixture(t);
  const first=await f.page('/catalog');
  await keep('connect',first);
  assert.match(first,/Bạn đang quản lý sản phẩm ở đâu\?/);assert.match(first,/Sản phẩm của bạn đang ở đâu/);
  for(const method of ['csv','feed','adapter','push','help'])assert(first.includes('href="/catalog?method='+method+'"'));
  assert.doesNotMatch(first,/action="\/actions\/(file-upload|feed-connect|adapter-connect|push-key|onboarding-request)"/);
  const upload=await f.page('/catalog?method=csv');
  await keep('upload',upload);
  assert.match(upload,/name="returnTo" value="\/catalog\?method=csv"/);
  assert.match(upload,/aria-current="step">2\. Kết nối/);
  assert.match(upload,/href="\/catalog\?method=choose"/);
  assert.doesNotMatch(upload,/feed-connect|adapter-connect|push-key/);
  assert(!first.includes('id="recommendation"'));
  // The export time is never filled in for the shop.
  assert.match(upload,/name="unknown" value="on">[\s\S]*?type="file"/);
  assert.match(upload,/<input required type="datetime-local" name="exportedAt">/);
  const advised=await f.page('/catalog?system=kiotviet&frequency=often');
  await keep('advice',advised);
  assert.match(advised,/id="recommendation"/);assert.match(advised,/người mua thường sẽ thấy “Xem giá tại cửa hàng”/);
  assert.match(await f.page('/'),/chưa kết nối nguồn sản phẩm/);
  const template=await f.page('/catalog/file/template.csv');
  assert.equal(template,await readFile(new URL('../docs/templates/catalog-template.csv',import.meta.url),'utf8'));

  const rows=[f.row(1,{ten:'<img src=x> Áo'}),f.row(2,{gia_ban:'1.5'})],at=local(f.ago(2));
  const refused=async(content:Parameters<typeof f.uploadForm>[0],fields:Record<string,string>,code:string)=>{
    const res=await f.uploadForm(content,fields);
    assert.equal(res.headers.location,'/catalog?error='+code+'#catalog-file');
  };
  await refused(rows,{},'export_time_required');
  await refused(rows,{exportedAt:at,unknown:'on'},'export_time_ambiguous');
  await refused(rows,{exportedAt:local(f.ago(-5))},'export_time_in_future');
  await refused('',{exportedAt:at},'file_required');
  await refused(Buffer.from([0x61,0xff]),{exportedAt:at},'file_encoding');
  await refused(Buffer.from('a,b\n1,2','utf16le'),{exportedAt:at},'file_encoding');
  await refused(rows,{exportedAt:at,extra:'1'},'invalid_input');
  await refused('a'.repeat(10*1024*1024+70000),{exportedAt:at},'file_too_large');
  assert.equal((await f.uploadForm(rows,{exportedAt:at},'wrong')).statusCode,403);
  assert.match(await f.page('/catalog?error=file_encoding'),/CSV UTF-8/);
  assert.equal((await f.sql('SELECT count(*)::int AS n FROM ingest_snapshots'))[0]!.n,0);

  const sent=await f.uploadForm(rows,{exportedAt:at});
  assert.equal(sent.headers.location,'/catalog?method=csv');
  const preview=await f.page('/catalog');
  await keep('preview',preview);
  assert.match(preview,/aria-current="step">3\. Kiểm tra/);
  assert.doesNotMatch(preview,/adapter-connect|feed-connect|push-key/);
  assert.doesNotMatch(await f.page('/catalog?method=choose'),/action="\/actions\/file-confirm"/);
  assert.match(preview,/File đang chờ xác nhận/);assert.match(preview,/&lt;img src=x&gt;/);assert(!preview.includes('<img src=x>'));
  assert.match(preview,/Giá phải là số đồng nguyên/);
  const id=hidden(preview,'id')!,previewId=hidden(preview,'previewId')!;
  const errors=await f.page(`/catalog/file/${id}/errors.csv`);
  assert.deepEqual(parseCsv(errors).rows.map(r=>r.cells.slice(0,2)),[['3','Giá bán (VND)']]);
  // Not accepting the columns keeps the file where it is.
  assert.equal((await f.send('file-confirm',{id,previewId})).headers.location,'/catalog?error=mapping_not_approved#catalog-file');
  assert.equal((await f.send('file-confirm',{id,previewId,approve:'on'})).headers.location,'/catalog?method=csv');
  assert.match(await f.page('/catalog'),/đang chờ nhập/);
  await f.worker();
  const live=await f.page('/catalog');
  await keep('result',live);
  assert.match(live,/class="button" href="\/readiness"/);
  assert.match(live,/aria-current="step">4\. Kết quả/);
  assert.match(live,/File gần nhất đã được nhập/);assert.match(live,/<strong>CSV<\/strong> · đang hoạt động/);assert(!live.includes('Nguồn đã cấu hình chưa sẵn sàng'));assert(!live.includes('Shop chưa có nguồn sản phẩm'));
});

test('columns, removals and repeated files are each confirmed on their own',async t=>{
  const f=await portalFixture(t);
  const text=f.csv([1,2,3].map(n=>f.row(n))).replace('ma_bien_the','SKU');
  await f.uploadForm(text,{exportedAt:local(f.ago(30))});
  const choose=await f.page('/catalog');
  await keep('columns',choose);
  assert.match(choose,/Chọn cột trong file tương ứng/);assert(!choose.includes('/actions/file-confirm'));
  const id=/name="id" value="([0-9a-f-]{36})"/.exec(choose)![1]!;
  const columns={ma_san_pham:'ma_san_pham',ma_bien_the:'SKU',ten:'ten',gia_ban:'gia_ban',ton_kho:'ton_kho',url:'url',anh:'anh',ten_san_pham:'',danh_muc:'',kich_co:'',mau:'',inStock:'con_hang',outOfStock:'tam_het'};
  assert.equal((await f.send('file-columns',{id,...columns,ten:'x'})).headers.location,'/catalog?error=missing_columns#catalog-file');
  assert.equal((await f.send('file-columns',{id,...columns})).headers.location,'/catalog?method=csv');
  const accept=async(extra:Record<string,string>)=>{const page=await f.page('/catalog');return {page,res:await f.send('file-confirm',{id:hidden(page,'id')!,previewId:hidden(page,'previewId')!,...extra})}};
  await accept({approve:'on'});await f.worker();
  const header=(rows:Cells[])=>f.csv(rows).replace('ma_bien_the','SKU');
  await f.uploadForm(header([f.row(1)]),{mode:'full_snapshot',exportedAt:local(f.ago(20))});
  const full=await accept({});
  await keep('removals',full.page);
  assert.match(full.page,/Tôi đồng ý gỡ 2 phân loại/);assert(!full.page.includes('name="approve"'));
  assert.equal(full.res.headers.location,'/catalog?error=acknowledge_removals_required#catalog-file');
  const removals=await f.page(`/catalog/file/${hidden(full.page,'id')}/removals.csv`);
  assert.deepEqual(parseCsv(removals).rows.map(r=>r.cells[0]),['V2','V3']);
  await accept({removals:'2'});await f.worker();
  assert.deepEqual((await f.variants()).map(v=>v.removed),[false,true,true]);
  await f.uploadForm(header([f.row(1)]),{mode:'full_snapshot',exportedAt:local(f.ago(10))});
  const again=await accept({removals:'0'});
  assert.match(again.page,/Tôi xác nhận đây là lần xuất mới/);
  assert.equal(again.res.headers.location,'/catalog?error=attestation_required#catalog-file');
  await accept({removals:'0',attest:'on'});
  await f.sql("UPDATE ingest_snapshots SET state='blocked',outcome_code='source_or_validation_failure' WHERE state='queued'");
  const blocked=await f.page('/catalog');
  assert.match(blocked,/Đã thử nhập ba lần/);assert(!blocked.includes('id="blocked-upload"'));
  const stuck=/name="id" value="([0-9a-f-]{36})"/.exec(blocked.slice(blocked.indexOf('file-skip')))![1]!;
  assert.equal((await f.send('file-skip',{id:stuck,reason:'thử lại sau',confirm:'on'})).headers.location,'/catalog?method=csv');
  assert.match(await f.page('/catalog?method=csv'),/đã bị bỏ qua/);
});

test('a long error list is one request, and empty spreadsheet rows are not errors',async t=>{
  const f=await portalFixture(t);
  const bad=await f.upload(f.csv(Array.from({length:10000},(_,n)=>({ma_bien_the:'V'+n}))));
  assert((await f.preview(bad)).errorCount>=50000);
  for(let i=0;i<3;i++)assert.equal(parseCsv(await f.page(`/catalog/file/${bad}/errors.csv`).then(text=>text.split('\n').slice(0,3).join('\n')+'\n')).rows.length,2);
  await f.call(f.owner,'ingestion-keys');
  const padded=await f.upload(f.csv([f.row(1),f.row(2)])+',,,,,,,,,,\r\n, ,,,,,,,,,\r\n',{mode:'full_snapshot'});
  const p=await f.preview(padded);
  assert.deepEqual([p.counts.rows,p.errorCount,p.blockers],[2,0,[]]);
});

test('a shop asks for help and only the super admin sees and moves every request',async t=>{
  const f=await portalFixture(t);
  assert.match(await f.page('/catalog?method=help'),/action="\/actions\/onboarding-request"/);
  const ask={system:'sapo',catalogSize:'100_1000',contact:'0901234567',note:'<b>Gọi</b> buổi chiều'};
  assert.equal((await f.send('onboarding-request',ask)).headers.location,'/catalog?method=help');
  await f.send('onboarding-request',{...ask,contact:'shop@example.com'});
  const own=await f.call(f.owner,'onboarding-requests');
  assert.equal(own.requests.length,1);assert.equal(own.requests[0].contact,'shop@example.com');
  assert.match(await f.page('/catalog'),/đang chờ ShowMeOut tiếp nhận/);
  await f.call(f.owner,'platform/onboarding-requests','GET',undefined,403);
  await f.call(f.boss,'onboarding-requests','GET',undefined,403);
  assert.equal((await f.send('onboarding-state',{id:own.requests[0].id,status:'done'})).statusCode,403);
  const other=await f.issueFor('other');
  await f.call(other,'access/request','POST',{shopCode:'second-shop',shopName:'Second',contactName:'Other',email:'other@example.com',phone:'0901234568',acceptTerms:true});
  await f.call(f.boss,'platform/shops','PUT',{sellerId:'second-shop',state:'active'});
  assert.deepEqual((await f.call(other,'onboarding-requests')).requests,[]);

  const boss=f.portalFor(f.boss),list=await boss.page('/platform');
  await keep('requests',list);
  assert.match(list,/Yêu cầu hỗ trợ kết nối/);assert.match(list,/&lt;b&gt;Gọi/);assert.match(list,/shop@example\.com/);
  assert.equal((await boss.send('onboarding-state',{id:own.requests[0].id,status:'in_progress'})).headers.location,'/platform#onboarding-requests');
  assert.match(await f.page('/catalog'),/đang được ShowMeOut xử lý/);
  await boss.send('onboarding-state',{id:own.requests[0].id,status:'done'});
  await f.send('onboarding-request',ask);
  assert.equal((await f.call(f.owner,'onboarding-requests')).requests.length,2);
  assert.equal((await f.call(f.boss,'platform/onboarding-requests','PUT',{id:own.requests[0].id,status:'new'},409)).error,'request_superseded');
  assert.equal((await f.call(f.owner,'onboarding-requests','POST',{...ask,contact:'09\u00001234'},400)).error,'invalid_input');
  // Reopening an old request while the shop sends a new one leaves one open request, and the shop never sees an error.
  for(let i=0;i<10;i++){
    await f.sql("UPDATE onboarding_requests SET status='done'");
    const [,sent]=await Promise.all([f.api!.inject({method:'PUT',url:'/admin/platform/onboarding-requests',headers:{host:new URL(f.apiOrigin).host,authorization:'Bearer '+f.boss},payload:{id:own.requests[0].id,status:'new'}}),
      f.send('onboarding-request',ask)]);
    assert.equal(sent.headers.location,'/catalog?method=help');
    assert.equal((await f.sql("SELECT FROM onboarding_requests WHERE status<>'done' AND seller_id=$1",[f.seller])).length,1);
  }
  // The longest notes of a full list still fit what the Portal reads.
  await f.sql(`INSERT INTO onboarding_requests(tenant_id,environment,seller_id,system,catalog_size,contact,note,created_by,status)
    SELECT tenant_id,environment,seller_id,system,catalog_size,repeat('ệ',200),repeat('ệ',1000),created_by,'done' FROM onboarding_requests,generate_series(1,50) LIMIT 60`);
  assert.match(await boss.page('/platform'),/Đang hiển thị 30 yêu cầu/);
});
