import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {numberedCode,shopCodeFrom,ShopCodeSchema,shopTermsVersion,WebsiteSchema} from '../packages/contracts/shop-profile.ts';
import {stepStates} from '../apps/retailer-portal/onboarding-view.ts';
import {scoped} from '../apps/api/db.ts';
import {fileFixture} from './fixtures/catalog-file.ts';
import type {Readiness} from '../packages/contracts/readiness.ts';

test('a website is kept as a public https host, and a shop code is made from any name',()=>{
  for(const [typed,host] of [['shop.vn','shop.vn'],['https://www.Shop.vn/ao?x=1','shop.vn'],[' cua-hang.com.vn/ ','cua-hang.com.vn'],['https://m.shop.vn','m.shop.vn'],['shop.vn.','shop.vn']])assert.equal(WebsiteSchema.parse(typed),host);
  for(const bad of ['http://shop.vn','localhost','127.0.0.1','https://1.2.3.4','https://[::1]','a@b.vn','https://a:b@shop.vn','shop','ftp://shop.vn','shop.vn:8080','javascript:alert(1)','printer.local','printer.lan','com.vn',''])
    assert(!WebsiteSchema.safeParse(bad).success,bad);
  for(const [name,code] of [['Saigon Street Style','saigon-street-style'],['Đồ Bộ Xinh!','do-bo-xinh'],['Áo','shop-ao'],['漢字','shop']])assert.equal(shopCodeFrom(name!),code);
  for(const name of ['Áo '.repeat(40),'A','---','x'.repeat(120)])for(const code of [shopCodeFrom(name),numberedCode(shopCodeFrom(name),50)])assert.equal(ShopCodeSchema.parse(code),code);
});

test('each step follows the facts, and only one asks for attention',()=>{
  const facts=(change:Partial<Readiness>={}):Readiness=>({blockers:[],unchecked:[],warnings:[],score:null,band:null,topIssues:[],counts:{offers:0,valid:0,products:0,approvedProducts:0,waitingProducts:0},...change});
  for(const [states,expected] of [
    [stepStates('none'),'done todo later later later later later later'],
    [stepStates('pending'),'done done todo later later later later later'],
    [stepStates('rejected'),'done fix later later later later later later'],
    [stepStates('revoked'),'done done fix later later later later later'],
    [stepStates('approved'),'done done done unknown unknown unknown unknown unknown'],
    [stepStates('approved',facts({blockers:['no_source','no_approved_product','policies_missing']}),false,false),'done done done todo later later later later'],
    [stepStates('approved',facts({blockers:['no_source','no_approved_product']}),false,true),'done done done todo done done later later'],
    [stepStates('approved',facts({blockers:['no_approved_product']}),false,true),'done done done done done done todo later'],
    // A shop can be shown before it can sell.
    [stepStates('approved',facts(),true,false),'done done done done todo done done done'],
    [stepStates('approved',facts({unchecked:['policies']}),false,true),'done done done done done unknown unknown later'],
    [stepStates('approved',facts({blockers:['not_approved']}),false,true),'done done fix done done done later later'],
    [stepStates('approved',facts(),false,true),'done done done done done done done todo']
  ] as [string[],string][])assert.equal(states.join(' '),expected);
});

test('a new shop registers in the Portal: nothing typed is lost, the code is made for it, and the super admin sees its profile',{timeout:240000},async t=>{
  const f=await fileFixture(t);
  const lan=f.portalFor(await f.issueFor('google-oauth2|lan')),boss=f.portalFor(f.boss);
  const fresh=await lan.page('/access');
  assert(fresh.includes('Đăng ký bán hàng trên ShowMeOut')&&fresh.includes('href="/terms"')&&!fresh.includes('google-oauth2'));
  assert(!fresh.includes('name="joinShop" required')||fresh.indexOf('id="register"')<fresh.indexOf('id="join"'),'joining comes after registering');
  assert((await f.portal!.inject({url:'/terms',headers:{host:'operator.example'}})).body.includes('Dự án trình diễn'),'the terms can be read before signing in');

  const form={shopName:'Fashion Store',shopCode:'',orderMode:'website',website:'https://www.lan.example.com/shop',industry:'alcohol',catalogSize:'over_10000',taxCode:'0312345678-001',contactName:'Lan <b>',email:'lan@lan.example.com',phone:'0901 234 567',acceptTerms:'on'};
  const bad=await lan.send('access-request',{...form,website:'http://lan.example.com',phone:'1'});
  assert.equal(bad.statusCode,400);
  assert(bad.body.includes('Nhập địa chỉ website')&&bad.body.includes('Số điện thoại có từ')&&!bad.body.includes('Chọn ngành hàng chính.'));
  assert(bad.body.includes('value="Lan &lt;b&gt;"')&&bad.body.includes('<option value="alcohol" selected>'),'what was typed comes back, escaped');
  assert((await lan.send('access-request',{...form,website:''})).body.includes('Nhập địa chỉ website'),'a shop that sells on its website names it');
  const {acceptTerms:_,...refused}=form;
  assert((await lan.send('access-request',refused)).body.includes('Cần đồng ý điều khoản'));
  const taken=await lan.send('access-request',{...form,shopCode:f.seller});
  assert.equal(taken.statusCode,400);
  assert(taken.body.includes('Thử: '+f.seller+'-2.')&&taken.body.includes('value="lan@lan.example.com"'));
  assert.equal((await lan.send('access-request',{...form,role:'super_admin'})).headers.location,'/access?error=invalid_input#register');
  assert.equal((await lan.send('access-request',form,'wrong')).statusCode,403);

  assert.equal((await lan.send('access-request',form)).headers.location,'/access');
  const waiting=await lan.page('/access');
  for(const text of ['Đang chờ ShowMeOut duyệt','fashion-store','lan.example.com','Rượu bia','có thể không được hiển thị với AI','tối đa 10.000 phân loại','/catalog/file/template.csv'])assert(waiting.includes(text),text);
  // A second shop of the same name gets the next free code.
  const minh=f.portalFor(await f.issueFor('minh'));
  await minh.send('access-request',{...form,industry:'fashion'});
  assert((await minh.page('/access')).includes('fashion-store-2'));

  const list=await boss.page('/platform');
  assert(list.includes('href="https://lan.example.com"')&&list.includes('nhóm hạn chế')&&list.includes('0312345678-001')&&list.includes('Lan &lt;b&gt;'));
  await boss.send('shop-decide',{sellerId:'fashion-store',state:'rejected',reason:'Thiếu giấy phép'});
  const rejected=await lan.page('/access');
  assert(rejected.includes('Thiếu giấy phép')&&rejected.includes('Sửa và gửi lại')&&rejected.includes('value="lan.example.com"'));
  assert.equal((await lan.send('access-request',{...form,shopCode:'fashion-store',industry:'fashion'})).headers.location,'/access');
  await boss.send('shop-decide',{sellerId:'fashion-store',state:'active'});
  const [row]=await f.sql("SELECT order_mode,website,industry,catalog_size,tax_code,terms_version,terms_accepted_at IS NOT NULL AS accepted FROM shops WHERE seller_id='fashion-store'");
  assert.deepEqual(row,{order_mode:'website',website:'lan.example.com',industry:'fashion',catalog_size:'over_10000',tax_code:'0312345678-001',terms_version:shopTermsVersion,accepted:true});

  // Another tenant sees none of it.
  assert.deepEqual(await scoped(f.pool,{tenant:randomUUID(),environment:'test'},async db=>(await db.query('SELECT seller_id FROM shops')).rows),[]);

  // A shop asking to join never sees the owner's details.
  const staff=f.portalFor(await f.issueFor('staff'));
  assert((await staff.send('access-request',{joinShop:'no-such-shop',contactName:'Nam Trần',email:'nam@example.com'})).body.includes('value="Nam Trần"'));
  assert.equal((await staff.send('access-request',{joinShop:'fashion-store',contactName:'Nam Trần',email:'nam@example.com'})).headers.location,'/access');
  const asked=await staff.page('/access');
  assert(asked.includes('Đang chờ chủ shop duyệt')&&!asked.includes('0312345678-001')&&!asked.includes('<ol class="steps"'));
  await lan.send('access-decide',{subject:'staff',state:'rejected',reason:'Chưa đúng người'});
  const no=await staff.page('/access');
  assert(no.includes('Yêu cầu tham gia shop bị từ chối')&&no.includes('Chưa đúng người')&&no.indexOf('id="join"')<no.indexOf('id="register"')&&!no.includes('Sửa và gửi lại'));

  // A problem is shown in the form it belongs to, and only there.
  const wrong=(await staff.send('access-request',{joinShop:'no-such-shop',contactName:'Nam Trần',email:'nam@example.com'})).body;
  assert.equal(wrong.split('role="alert"').length,2);assert(wrong.indexOf('role="alert"')>wrong.indexOf('id="join"')&&wrong.indexOf('role="alert"')<wrong.indexOf('id="register"'));

  // Someone whose own shop was refused joins another one: the page is about the shop they asked to join.
  await boss.send('shop-decide',{sellerId:'fashion-store-2',state:'rejected',reason:'Trùng shop'});
  await minh.send('access-request',{joinShop:'fashion-store',contactName:'Minh Lê',email:'minh@example.com'});
  const moved=await minh.page('/access');
  assert(moved.includes('Đang chờ chủ shop duyệt')&&!moved.includes('0312345678-001')&&!moved.includes('<ol class="steps"'));

  // Four shops of one name at the same moment: four codes, no error.
  const tokens=await Promise.all(['a1','a2','a3','a4'].map(name=>f.issueFor(name)));
  const body={shopName:'Cùng Tên',contactName:'Người bán',email:'x@example.com',phone:'0901234567',website:'x.example',industry:'other',acceptTerms:true};
  const codes=await Promise.all(tokens.map(async token=>(await f.call(token,'access/request','POST',body)).access.sellerId));
  // A revocation made while a form is on its way stands.
  await f.sql("UPDATE operators SET state='revoked' WHERE subject='a1'");
  assert.equal((await f.call(tokens[0]!,'access/request','POST',body,409)).error,'already_registered');
  assert.deepEqual(codes.sort(),['cung-ten','cung-ten-2','cung-ten-3','cung-ten-4']);
});

test('the declared website is compared with product links, and new terms are accepted by the owner alone',{timeout:240000},async t=>{
  const f=await fileFixture(t);
  await f.accept([f.row(1),f.row(2,{url:'https://elsewhere.example/p2'})]);await f.worker();
  assert((await f.call(f.owner,'readiness')).warnings.some((w:any)=>w.code==='website_unknown'));
  await f.sql("UPDATE shops SET website='shop.example',terms_version='2026-11-16' WHERE seller_id=$1",[f.seller]);
  const read=await f.call(f.owner,'readiness');
  assert.deepEqual(read.warnings.filter((w:any)=>/website/.test(w.code)),[{code:'other_website',count:1}]);
  assert(read.blockers.includes('terms_outdated'));

  const staff=await f.issueFor('staff');
  await f.call(staff,'access/request','POST',{joinShop:f.seller,contactName:'Staff',email:'staff@example.com'});
  await f.call(f.owner,'operators','PUT',{subject:'staff',state:'approved'});
  assert.equal((await f.call(staff,'shop-terms','POST',{version:shopTermsVersion},403)).error,'shop_owner_required');
  assert.equal((await f.call(f.owner,'shop-terms','POST',{version:'2020-01-01'},409)).error,'terms_changed');
  await f.call(f.boss,'shop-terms','POST',{version:shopTermsVersion},403);
  const shop=f.portalFor(f.owner),page=await shop.page('/readiness');
  assert(page.includes('action="/actions/accept-terms"'));
  const refused=await f.portalFor(staff).send('accept-terms',{version:shopTermsVersion,acceptTerms:'on'});
  assert.equal(refused.headers.location,'/readiness?terms=shop_owner_required#blockers');
  assert((await f.portalFor(staff).page('/readiness?terms=shop_owner_required')).includes('Chỉ chủ shop'));
  assert.equal((await shop.send('accept-terms',{version:shopTermsVersion,acceptTerms:'on'})).headers.location,'/readiness#blockers');
  assert(!(await f.call(f.owner,'readiness')).blockers.includes('terms_outdated'));
});

test('an approved shop sees the same step bar on its setup pages, and it follows what the shop does',{timeout:240000},async t=>{
  const f=await fileFixture(t);
  await f.sql('UPDATE shops SET terms_version=$2,visibility=\'not_live\' WHERE seller_id=$1',[f.seller,shopTermsVersion]);
  const shop=f.portalFor(f.owner);
  const bar=async(path:string)=>{const html=await shop.page(path);return [...(/<ol class="steps"[\s\S]*?<\/ol>/.exec(html)?.[0]??'').matchAll(/<li class="(done|on|)"/g)].map(m=>m[1]||'-').join(' ')};
  assert.match(await shop.page('/catalog'),/<details><summary>Bước 4\/8 · Kết nối sản phẩm/);
  for(const path of ['/','/catalog','/policies','/readiness'])assert.equal(await bar(path),'done done done on - - - -',path);
  for(const path of ['/orders','/imports'])assert.equal(await bar(path),'',path);
  const home=await shop.page('/');
  assert(home.includes('<h1>Tổng quan</h1>')&&home.includes('chưa kết nối nguồn sản phẩm')&&!home.includes('href="/channels"'));
  await f.accept([f.row(1)]);await f.worker();
  assert((await shop.page('/')).includes('1 phân loại đã nhận · 0 dòng lỗi'));
  assert.equal((await bar('/')).split(' ')[3],'done');
  const boss=await f.portalFor(f.boss).page('/platform');
  assert(!boss.includes('<ol class="steps"'));
});
