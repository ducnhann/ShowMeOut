import test from 'node:test';
import assert from 'node:assert/strict';
import {assess,meetsStandard,rateOffer,restrictedWord,stepOf,validOffer,type ReadinessFacts,type ReadinessOffer} from '../packages/contracts/readiness.ts';
import {fileFixture} from './fixtures/catalog-file.ts';
import Fastify from 'fastify';
import {registerReadiness,shopReadiness} from '../apps/api/readiness.ts';
import {searchCatalog} from '../apps/api/catalog.ts';

const offer=(change:Partial<ReadinessOffer>={}):ReadinessOffer=>({id:'V1',productId:'P1',title:'Áo thun cổ tròn',category:'tops',imageUrl:'https://shop.example/1.jpg',url:'https://shop.example/p1',
  priceMinor:100000,availability:'in_stock',options:{size:'M'},fresh:true,state:'visible',...change});
const facts=(change:Partial<ReadinessFacts>={}):ReadinessFacts=>({approved:true,imported:true,policies:{shipping:'Giao 2 ngày',returns:'Đổi 7 ngày'},termsAccepted:true,website:'shop.example',offers:[offer()],...change});

test('each missing fact costs its own points and names its own issue',()=>{
  assert.deepEqual(rateOffer(offer(),true,'shop.example'),{score:100,issues:[]});
  for(const [change,score,issues] of [
    [{imageUrl:undefined},80,['no_image']],[{imageUrl:'http://shop.example/1.jpg'},80,['no_image']],
    [{priceMinor:0},80,['no_price']],[{fresh:false},70,['price_hidden','stock_unknown']],
    [{title:'Áo'},85,['unclear_title']],[{title:'ÁO THUN CỔ TRÒN'},85,['unclear_title']],[{title:'SP-0001234567a'},85,['unclear_title']],
    [{url:'http://shop.example/p1'},85,['url_not_https']],[{url:'https://other.example/p1'},85,['other_website']],[{url:'https://notshop.example/p1'},85,['other_website']],
    [{url:'https://www.shop.example/p1'},100,[]],[{category:undefined},90,['no_category']],[{options:undefined},90,['no_options']],
    [{title:'Rượu vang đỏ Đà Lạt'},100,['restricted_words']]
  ] as [Partial<ReadinessOffer>,number,string[]][])assert.deepEqual(rateOffer(offer(change),true,'shop.example'),{score,issues},JSON.stringify(change));
  assert.equal(rateOffer(offer({options:undefined}),false).score,100,'a product with one variant needs no size or colour');
});

test('restricted words are whole words, with accents, and colours or toys do not count',()=>{
  for(const text of ['Bia lon 330ml','Hộp thuốc lá','Hop thuoc la','XÌ GÀ Cuba','Thuốc  lá','Thuốc\u00a0lá','Thuốc-lá','ruou vang Da Lat','Vang đỏ rượu','Combo do ruou vang Da Lat','Thuốc\u200b lá','Súng bắn bi'.normalize('NFD')])assert(restrictedWord(text),text);
  for(const text of ['Bìa sổ da','Áo màu rượu vang','Váy đỏ rượu','Ao mau ruou vang','Trà thuốc - lá sen','Vong co bac 925','Súng nước trẻ em','Bialetti moka','Thuốc nhuộm tóc'])assert.equal(restrictedWord(text),undefined,text);
  assert(restrictedWord('Chai 750ml','Rượu'),'the shop\'s own category counts too');
});

test('blockers, warnings and the step follow the facts',()=>{
  const ready=assess(facts()).readiness;
  assert.deepEqual([ready.blockers,ready.warnings,ready.score,ready.band,stepOf(ready)],[[],[],100,'good',7]);
  for(const [change,code,step] of [[{approved:false},'not_approved',3],[{imported:false},'no_source',4],[{policies:{shipping:' ',returns:'x'}},'policies_missing',5],[{policies:{shipping:'x',returns:''}},'policies_missing',5],
    [{termsAccepted:false},'terms_outdated',6],[{offers:[offer({state:'pending_review'})]},'no_approved_product',6],[{offers:[offer({priceMinor:0})]},'no_approved_product',6]] as [Partial<ReadinessFacts>,string,number][]){
    const r=assess(facts(change)).readiness;
    assert.deepEqual([r.blockers,stepOf(r)],[[code],step]);
  }
  const unread=assess(facts({policies:undefined})).readiness;
  assert.deepEqual([unread.blockers,unread.unchecked,stepOf(unread)],[[],['policies'],5],'unread is not missing, and not ready');
  const empty=assess(facts({offers:[]})).readiness;
  assert.deepEqual([empty.score,empty.band,empty.counts.offers],[null,null,0]);
  const mixed=assess(facts({website:undefined,offers:[offer(),offer({id:'V2',fresh:false,options:undefined}),offer({id:'V3',productId:'P2',state:'pending_review',title:'Bia lon 330ml'})]}));
  assert.deepEqual(mixed.readiness.warnings,[{code:'prices_hidden',count:1},{code:'website_unknown',count:3},{code:'details_missing',count:1},{code:'restricted_words',count:1},{code:'waiting_review',count:1}]);
  assert.deepEqual(mixed.rows.map(r=>r.id),['V2','V3'],'worst first, complete ones left out');
});

test('one bad variant keeps the whole product out of bulk approval',()=>{
  assert(validOffer(offer())&&meetsStandard([offer(),offer({id:'V2'})]));
  assert(!meetsStandard([]));
  for(const change of [{priceMinor:0},{imageUrl:undefined},{url:'http://shop.example/p'},{title:' '},{title:'Bia lon'},{productTitle:'Rượu vang Đà Lạt'},{details:'Vải · Suông · Tặng kèm thuốc lá'}])assert(!meetsStandard([offer(),offer({id:'V2',...change})]),JSON.stringify(change));
});

test('a shop sees what is missing and tries its own search; ShowMeOut approves exactly the list it saw',{timeout:240000},async t=>{
  const f=await fileFixture(t);
  const read=()=>f.call(f.owner,'readiness');
  assert.deepEqual((await read()).blockers,['no_source','no_approved_product']);
  assert.deepEqual((await read()).unchecked,['policies'],'no policy service in this fixture');

  await f.accept([f.row(1),f.row(2),f.row(3,{ten:'Bia lon 330ml'}),f.row(4,{ten:'=2+2 Áo thun 4'})]);
  await f.worker();
  const before=await read();
  assert.deepEqual(before.blockers,['no_approved_product']);
  const withPolicies=async(answer:()=>Promise<any>)=>{const {blockers,unchecked}=(await shopReadiness(f.pool,f.scope,f.seller,{readSeller:answer})).readiness;return [blockers.includes('policies_missing'),unchecked.length]};
  const text={shipping:'Giao 2 ngày',returns:'Đổi 7 ngày',contact:'',faq:[]};
  assert.deepEqual(await withPolicies(async()=>({policies:text,own:true})),[false,0]);
  assert.deepEqual(await withPolicies(async()=>({policies:text,own:false})),[true,0],'the platform text is not the shop\'s');
  assert.deepEqual(await withPolicies(async()=>{throw Error('offline')}),[false,1]);
  assert.deepEqual(before.examples,['áo thun'],'a question that finds something');
  assert.deepEqual([before.counts.products,before.counts.waitingProducts,before.counts.approvedProducts],[4,4,0]);

  // Only the shop itself finds products that still wait, and they are marked.
  const preview=(query:string,auth=f.owner,status=200)=>f.call(auth,'agent-preview','POST',{query},status);
  const mine=await preview('áo thun');
  assert.equal(mine.items.length,3);
  assert.equal(mine.waiting.length,3);
  assert(mine.items.every((i:any)=>i.seller.id===f.seller));
  assert(!(await searchCatalog(f.pool,f.scope,'áo thun')).some(i=>i.seller?.id===f.seller),'shoppers still find none of them');
  await preview('',f.owner,400);
  await preview('áo',f.boss,403);
  await f.call(f.boss,'readiness','GET',undefined,403);
  for(const path of ['platform/readiness','platform/review'])await f.call(f.owner,path,'GET',undefined,403);
  await f.call(f.owner,'platform/review','POST',{shop:f.seller,digest:'0'.repeat(64)},403);

  // Another shop finds nothing of it.
  const other=await f.issueFor('other');
  await f.call(other,'access/request','POST',{shopCode:'my-fashion-store-2',shopName:'Second Store',contactName:'Other',email:'other@example.com',phone:'0901234568',acceptTerms:true});
  await f.call(f.boss,'platform/shops','PUT',{sellerId:'my-fashion-store-2',state:'active'});
  assert.deepEqual(await preview('áo thun',other),{items:[],waiting:[]});
  assert.equal((await f.call(other,'readiness')).counts.offers,0);

  // A price past its time is never shown.
  const age=(id:string,at:string)=>f.sql(`UPDATE variants SET commercial_expires_at=${at} WHERE source_id=$1`,['shop:'+f.seller+':'+id]);
  await age('V1',"now()-interval '1 minute'");
  const stale=(await preview('áo thun')).items.find((i:any)=>i.title==='Áo thun 1');
  assert.deepEqual([stale.priceMinor,stale.availability],[null,'unknown']);
  assert((await read()).warnings.some((w:any)=>w.code==='prices_hidden'&&w.count===1));
  await age('V1',"now()+interval '10 minutes'");

  // Bulk approval: the beer waits for a person, and a change after the list was read stops everything.
  const review=(shop?:string)=>f.call(f.boss,'platform/review'+(shop?'?shop='+shop:''));
  assert.deepEqual((await review()).shops.map((s:any)=>[s.sellerId,s.waiting]),[[f.seller,4]]);
  const set=(await review(f.seller)).selected;
  assert.deepEqual([set.meeting,set.waiting,set.products.length],[3,4,3]);
  assert(!set.products.some((p:any)=>p.title.includes('Bia')));
  const approve=(digest:string,status=200)=>f.call(f.boss,'platform/review','POST',{shop:f.seller,digest},status);
  const states=()=>f.sql("SELECT split_part(product_id,'@',1) AS id,state FROM product_moderation WHERE product_id LIKE '%@'||$1 ORDER BY 1",[f.seller]);
  await f.sql("UPDATE variants SET item=jsonb_set(item,'{title}','\"Áo khác hẳn\"') WHERE source_id=$1",['shop:'+f.seller+':V2']);
  assert.equal((await approve(set.digest,409)).error,'review_outdated');
  assert((await states()).every(r=>r.state==='pending_review'));
  // Hidden after the list was read: refused, and it never comes back through this button.
  const second=(await review(f.seller)).selected,hidden=second.products.find((p:any)=>p.title==='Áo thun 1').productId;
  await f.call(f.boss,'platform/products','PUT',{productId:hidden,state:'hidden',reason:'Kiểm tra'});
  assert.equal((await approve(second.digest,409)).error,'review_outdated');
  const third=(await review(f.seller)).selected;
  assert.deepEqual(await approve(third.digest),{approved:2,remaining:0});
  assert.deepEqual((await states()).map(r=>r.state),['hidden','visible','pending_review','visible']);
  assert.equal((await approve(third.digest,409)).error,'review_outdated','a second press approves nothing');
  const audit=(await f.call(f.boss,'platform/audit')).events.filter((e:any)=>e.kind==='product'&&e.state==='visible');
  assert.equal(audit.length,2);

  // Hidden products leave the shop's own search and its score.
  const after=await preview('áo');
  assert.deepEqual([after.items.length,after.waiting],[2,[]]);
  const now=await read();
  assert.deepEqual([now.blockers,now.counts.products,now.counts.approvedProducts],[[],3,2]);
  const list=(await f.call(f.boss,'platform/readiness')).shops;
  assert.deepEqual(list.map((s:any)=>[s.sellerId,s.readiness.blockers.length]),[[f.seller,0],['my-fashion-store-2',2]]);

  // CSV: no cell starts a formula.
  const host=new URL(f.apiOrigin).host;
  const csv=await f.api!.inject({url:'/admin/readiness/issues.csv',headers:{host,authorization:'Bearer '+f.owner}});
  assert.equal(csv.statusCode,200);
  assert(csv.body.includes("'=2+2 Áo thun 4")&&!/(^|,)=/m.test(csv.body));

  // The same through the Portal.
  const shop=f.portalFor(f.owner),boss=f.portalFor(f.boss);
  const page=await shop.page('/readiness');
  assert(page.includes('Kiểm tra &amp; xem thử')&&page.includes('Chưa kiểm tra được chính sách')&&!page.includes('Shop đã đủ điều kiện'));
  const ask=async(query:string,csrf=shop.csrf)=>shop.raw('/readiness',Buffer.from(new URLSearchParams({csrf,query}).toString()),'application/x-www-form-urlencoded');
  const found=(await ask('bia')).body;
  assert(found.includes('Bia lon 330ml')&&found.includes('Chưa hiển thị với AI')&&found.includes('Dữ liệu AI nhận')&&found.includes('Xem ảnh'));
  assert.equal((await ask('bia','wrong')).statusCode,403);
  assert((await ask('<b>x</b>')).body.includes('&lt;b&gt;x&lt;/b&gt;'));
  assert((await shop.page('/readiness/issues.csv')).includes('Cần sửa'));
  const bulk=await boss.page('/platform/catalog?review='+f.seller);
  assert(bulk.includes('Duyệt tất cả sản phẩm đạt chuẩn')&&bulk.includes('0 trên 1 sản phẩm'));
  assert((await boss.page('/platform')).includes('Mức sẵn sàng của shop'));
  const refused=await boss.send('review-approve',{shop:f.seller,digest:third.digest,seen:'on'});
  assert.deepEqual([refused.statusCode,refused.headers.location],[303,`/platform/catalog?review=${f.seller}&error=review_outdated#review`]);
  assert((await boss.page(`/platform/catalog?review=${f.seller}&error=review_outdated`)).includes('Danh sách đã thay đổi'));

  assert(!(await boss.page(`/platform/catalog?review=${f.seller}&error=constructor`)).includes('native code'));

  // Everything that will be published is on the list: each variant, and the shared product name.
  await f.accept([f.row(6,{ten:'Áo khoác gió'}),f.row(7,{ma_san_pham:'P6',ten:'Áo khoác dạ',anh:'https://shop.example/other.jpg'}),f.row(8,{ten:'Chai 750ml loại ngon',ten_san_pham:'Rượu vang Đà Lạt'} as object)]);await f.worker();
  await f.sql("UPDATE variants SET item=jsonb_set(item,'{imageUrl}','\"HTTPS://shop.example/p6.jpg\"') WHERE source_id=$1",['shop:'+f.seller+':V6']);
  const seen=(await review(f.seller)).selected,write=(text:string)=>f.sql("UPDATE variants SET item=jsonb_set(item,'{attributes}',$2::jsonb) WHERE source_id=$1",
    ['shop:'+f.seller+':V6',JSON.stringify({type:'jacket',occasions:[],season:'cold',audience:'women',material:'Dạ',fit:'Suông',description:text})]);
  await write('Mô tả người duyệt chưa thấy');
  assert.equal((await approve(seen.digest,409)).error,'review_outdated','the description reaches shoppers, so it is on the list too');
  const shownPage=await boss.page('/platform/catalog?review='+f.seller);
  assert(shownPage.includes('Mô tả người duyệt chưa thấy')&&shownPage.includes('href="HTTPS://shop.example/p6.jpg"'));
  const fourth=(await review(f.seller)).selected;
  assert.deepEqual(fourth.products.map((p:any)=>p.looks.map((l:any)=>[l.title,l.imageUrl])),[[['Áo khoác gió','HTTPS://shop.example/p6.jpg'],['Áo khoác dạ','https://shop.example/other.jpg']]]);
  await f.sql("UPDATE variants SET item=jsonb_set(item,'{productTitle}','\"Tên chung khác\"') WHERE source_id=$1",['shop:'+f.seller+':V7']);
  assert.equal((await approve(fourth.digest,409)).error,'review_outdated');

  // Trying again and again is slowed down.
  let last=200;
  for(let n=0;n<25&&last===200;n++)last=(await f.api!.inject({method:'POST',url:'/admin/agent-preview',headers:{host,authorization:'Bearer '+f.owner},payload:{query:'áo'}})).statusCode;
  assert.equal(last,429);
});

test('the platform list is kept for a minute, survives a silent policy service, and shows an approval at once',{timeout:240000},async t=>{
  const f=await fileFixture(t);
  await f.accept([f.row(1),...Array.from({length:101},(_,n)=>f.row(n+10,{ma_san_pham:'BIG'}))]);await f.worker();
  let calls=0;
  const answer=():Promise<any>=>Promise.resolve({policies:{shipping:'a',returns:'b',contact:'',faq:[]},own:true});
  const app=Fastify();t.after(()=>app.close());
  registerReadiness(app,f.pool,f.scope,()=>({seller:f.seller,actor:'x'}),()=>({client:'c',subject:'boss'}) as any,{readSeller:()=>{calls++;return answer()}} as any);
  const list=async()=>(await app.inject('/admin/platform/readiness')).json().shops[0].readiness;
  const review=async()=>(await app.inject('/admin/platform/review?shop='+f.seller)).json().selected;
  const approve=async(digest:string)=>(await app.inject({method:'POST',url:'/admin/platform/review',payload:{shop:f.seller,digest}})).statusCode;
  const set=await review();
  assert.deepEqual([set.products.length,set.meeting,set.waiting],[1,1,2],'101 variants are for a person to decide');
  assert.deepEqual((await list()).blockers,['no_approved_product']);
  await list();
  assert.equal(calls,1,'kept');
  assert.equal(await approve(set.digest),200);
  assert.deepEqual((await list()).blockers,[]);
  await f.sql("UPDATE product_moderation SET state='pending_review' WHERE product_id=$1",['P1@'+f.seller]);

  const fresh=Fastify();t.after(()=>fresh.close());
  // A list that is being read while an approval lands is not kept.
  let silent=0,release=()=>{};
  registerReadiness(fresh,f.pool,f.scope,()=>({seller:f.seller,actor:'x'}),()=>({client:'c',subject:'boss'}) as any,
    {readSeller:()=>{silent++;return new Promise(resolve=>{release=()=>resolve({policies:{shipping:'a',returns:'b',contact:'',faq:[]},own:true} as any)})}} as any);
  const began=Date.now(),pending=fresh.inject('/admin/platform/readiness');
  while(!silent)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal((await fresh.inject({method:'POST',url:'/admin/platform/review',payload:{shop:f.seller,digest:(await review()).digest}})).statusCode,200);
  const first=(await pending).json().shops[0].readiness;
  assert(Date.now()-began<6000);
  assert.deepEqual(first.unchecked,['policies']);
  const next=fresh.inject('/admin/platform/readiness');
  while(silent<2)await new Promise(resolve=>setTimeout(resolve,10));
  release();
  assert.deepEqual([(await next).json().shops[0].readiness.unchecked,silent],[[],2],'the first answer was not kept');
});
