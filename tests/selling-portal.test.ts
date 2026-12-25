import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {importedOffers,searchCatalog} from '../apps/api/catalog.ts';
import {retailerCodOrders} from '../apps/api/retailer.ts';
import {shopEmail,shopOpen} from '../apps/api/shops.ts';
import type {PageAnswer} from '../apps/api/retailer.ts';
import {websiteProof,websiteProofPath} from '../packages/contracts/shop-checkout.ts';
import {availablePort} from '../scripts/local-postgres.ts';
import {fileFixture} from './fixtures/catalog-file.ts';
import {codeIn,codShop} from './fixtures/cod-shop.ts';

test('a shop with only a file sets up its delivery in the Portal and then receives an order',{timeout:240000},async t=>{
  const port=await availablePort(),token=randomUUID()+randomUUID(),f=await fileFixture(t,{codOrders:retailerCodOrders('http://127.0.0.1:'+port,token,true)});
  const store=await codShop(t,{token,port,seed:false,importedShops:importedOffers(f.pool,f.scope),shopEmail:seller=>shopEmail(f.pool,f.scope,seller),shopOpen:seller=>shopOpen(f.pool,f.scope,seller)});
  await f.accept([f.row(1,{url:'',gia_ban:'350000'})],{at:f.ago(60)});await f.worker();await f.sql("UPDATE product_moderation SET state='visible'");
  const find=async()=>(await searchCatalog(f.pool,f.scope,'',10))[0]!,shop=f.portalFor(f.owner),boss=f.portalFor(f.boss);
  const item=await find();assert.equal(item.saleBlocked,'checkout_not_ready','shown, and not sold yet');
  await assert.rejects(store.checkout(item.retailerVariantId),/shop_checkout_not_ready/,'also when nobody goes through the search');

  const revision=async()=>String((await f.call(f.owner,'shop-checkout')).revision);
  const send=async(form:string,fields:Record<string,string>)=>shop.send('selling-'+form,{revision:await revision(),...fields});
  const saved=async(form:string,fields:Record<string,string>,step=form)=>assert.equal((await send(form,fields)).headers.location,`/selling?view=showmeout&done=${step}#${step}`,form);
  await f.sql("UPDATE shops SET visibility='not_live'");
  const start=await shop.page('/selling');await f.sql("UPDATE shops SET visibility='live'");
  for(const text of ['id="todo"','action="/actions/selling-send"'])assert(start.includes(text),text);
  assert(!start.includes('action="/actions/selling-activate"'),'nothing to switch on yet');
  assert.match(start,/<ol class="steps"/);

  // The address for orders is proven with a code.
  const asked=await shop.send('selling-send',{email:'don@shop.example'});assert.equal(asked.statusCode,200);assert(asked.body.includes('name="code"'));
  const code=codeIn((await store.newest('don@shop.example')));
  assert.equal((await shop.send('selling-check',{email:'don@shop.example',code:code==='111111'?'222222':'111111'})).statusCode,409);
  assert.equal((await shop.send('selling-check',{email:'don@shop.example',code})).headers.location,'/selling?view=showmeout&done=email#email');

  // A draft may be half done. What is missing stays on the list.
  await saved('profile',{phone:'0901234567',email:'not an address',address:'5 Hàng Bạc <b>',support:'Zalo',description:''});
  const half=await shop.page('/selling');assert(half.includes('5 Hàng Bạc &lt;b&gt;')&&half.includes('href="#profile"'));
  await saved('profile',{phone:'0901234567',email:'cskh@shop.example',address:'5 Hàng Bạc',support:'Zalo 0901234567',description:'Áo thun'});
  await saved('origin',{province:'79',ward:'26740',street:'12 Lê Lợi',cod:'on'});
  await saved('coverage',{kind:'nationwide'});
  assert.equal((await send('fee',{kind:'distance',same:'20000',other:'30k',amount:'',freeFrom:''})).statusCode,400);
  await saved('fee',{kind:'distance',same:'20000',other:'30000',amount:'',freeFrom:'500000'});
  assert.equal((await send('zone',{zone:'new',in:'79',name:'Ngoại thành',fee:'40000'})).statusCode,400,'a zone names its places');
  await saved('zone',{zone:'new',in:'79',name:'Ngoại thành',fee:'40000',w27460:'on'},'zones');
  assert(plain(await shop.page('/selling?try_province=79&try_ward=26740&goods=350000')).includes('370.000 ₫'));
  assert(plain(await shop.page('/selling?try_province=79&try_ward=27460&goods=350000')).includes('390.000 ₫'));
  assert(plain(await shop.page('/selling?try_province=01&try_ward=00004&goods=350000')).includes('380.000 ₫'));
  assert(!(await shop.page('/selling')).includes('action="/actions/selling-activate"'));
  await saved('policies',Object.fromEntries(['confirm','delivery','inspection','cancel','returns','refund','complaint'].map(topic=>[topic,'Chính sách '+topic])));

  // Two people with the same page: the second one is told, and overwrites nothing.
  const old=await shop.send('selling-fee',{revision:'1',kind:'flat',amount:'1',same:'',other:'',freeFrom:''});assert.equal(old.statusCode,409);
  assert.equal((await find()).saleBlocked,'checkout_not_ready','a finished draft is not in use yet');
  assert.equal((await send('activate',{confirm:'on'})).headers.location,'/selling?view=showmeout&done=activate#activate');
  assert.equal((await find()).saleBlocked,undefined);
  assert((await boss.page('/platform/audit')).includes('Thiết lập giao hàng bản 1'));

  // Three buyers, three totals, all known before they order.
  for(const [ward,total] of [['26740',370000],['27460',390000]] as const){
    const {orderId}=await store.request({ward},await store.checkout([{variantId:item.retailerVariantId,quantity:1}]));
    assert.equal((await store.read(orderId)).cod,total);
  }
  const {orderId}=await store.request({province:'01',ward:'00004'},await store.checkout([{variantId:item.retailerVariantId,quantity:1}]));
  assert.equal((await store.read(orderId)).cod,380000);
  assert.equal(store.inbox('don@shop.example').filter(mail=>/Đơn mới/.test(mail.subject)).length,3);

  // Changing the draft changes no order and no price until it is put to use. A pause stops new orders only.
  await saved('fee',{kind:'flat',amount:'50000',same:'',other:'',freeFrom:''});
  assert.equal((await store.read(orderId)).cod,380000);assert((await shop.page('/selling')).includes('action="/actions/selling-activate"'));
  assert.equal((await shop.send('selling-accepting',{on:'0'})).headers.location,'/selling?view=showmeout&done=paused#activate');
  assert.equal((await find()).saleBlocked,'checkout_not_ready');await assert.rejects(store.checkout(item.retailerVariantId),/shop_checkout_not_ready/);
  assert.equal((await store.shop(orderId,{action:'confirm'})).status,200);
  assert.equal((await shop.send('selling-accepting',{on:'1'},'wrong')).statusCode,403);
  // Nobody sets up another shop: staff without a shop and the super admin have no such page.
  assert.equal((await boss.send('selling-accepting',{on:'1'})).statusCode,403);assert.equal((await f.portalFor(f.token).send('selling-accepting',{on:'1'})).statusCode,403);
  await f.call(f.boss,'shop-checkout','GET',undefined,403);
  assert.equal((await find()).saleBlocked,'checkout_not_ready');
});
const plain=(html:string)=>html.replaceAll('\u00a0',' ');

test('a shop sells on its own website once it proves it, and a page that does not open is not offered',{timeout:240000},async t=>{
  const pages=new Map<string,PageAnswer>(),records:string[]=[],opened:string[]=[];
  const f=await fileFixture(t,{websiteRead:{page:async url=>{opened.push(url.hostname);const answer=pages.get(url.origin+url.pathname);if(!answer)throw new Error('offline');return answer},txt:async()=>records}});
  const shop=f.portalFor(f.owner),find=async()=>Object.fromEntries((await searchCatalog(f.pool,f.scope,'',10)).map(item=>[item.retailerVariantId.split('@')[0],item]));
  await f.accept([f.row(1),f.row(2),f.row(3,{url:'https://shop.example.evil.example/p3'}),f.row(4,{url:''})],{at:f.ago(60)});await f.worker();await f.sql("UPDATE product_moderation SET state='visible'");
  const save=(website:string)=>shop.send('selling-website-save',{website});
  for(const website of ['','http://shop.example','https://127.0.0.1','localhost','https://user:pass@shop.example'])assert.equal((await save(website)).statusCode,400,website);
  assert.equal((await save('https://www.shop.example/ao')).headers.location,'/selling?view=website&done=website-address#website-address');
  const page=await shop.page('/selling?view=website'),proof=websiteProof(f.scope.tenant,f.seller);
  assert(page.includes(proof)&&page.includes('https://shop.example'+websiteProofPath));
  assert.equal((await shop.send('selling-website-use',{confirm:'on'})).statusCode,409,'not before it is proven');

  // Someone else's proof, a redirect and a page that only mentions the line prove nothing.
  const at='https://shop.example'+websiteProofPath;
  for(const answer of [{status:200,text:websiteProof(f.scope.tenant,'other-shop')},{status:302,text:proof,location:'https://evil.example'},{status:200,text:'<p>'+proof},{status:404,text:proof}]){
    pages.set(at,answer);assert.equal((await shop.send('selling-website-verify',{})).statusCode,409,JSON.stringify(answer));
  }
  assert.equal((await find()).V1!.buyAtShop,undefined);
  pages.set(at,{status:200,text:proof+'\n'});
  assert.equal((await shop.send('selling-website-verify',{})).headers.location,'/selling?view=website&done=website-verify#website-verify');
  assert.equal((await shop.send('selling-website-use',{confirm:'on'})).headers.location,'/selling?view=website&done=website-use#website-use');
  let items=await find();
  assert.equal(items.V1!.shopPage,'https://shop.example/p1?utm_source=showmeout');
  assert.deepEqual([items.V3!.shopPage,items.V3!.saleBlocked,items.V4!.shopPage,items.V4!.saleBlocked],[undefined,'no_link',undefined,'no_link'],'a lookalike address is never offered');

  // The shop tries every link. A timeout says nothing; a missing page does.
  pages.set('https://shop.example/p1',{status:301,text:'',location:'https://www.shop.example/p1'});pages.set('https://www.shop.example/p1',{status:200,text:'ok'});pages.set('https://shop.example/p2',{status:404,text:''});
  const tried=await shop.send('selling-website-try',{id0:'V1',id1:'V2',id2:'V3'});assert.equal(tried.statusCode,200);
  items=await find();assert.deepEqual([items.V1!.saleBlocked,items.V2!.saleBlocked],[undefined,'link_failed']);
  assert(!opened.includes('shop.example.evil.example'),'ShowMeOut does not open pages of other sites');
  pages.delete('https://shop.example/p2');await shop.send('selling-website-try',{id0:'V2'});assert.equal((await find()).V2!.saleBlocked,'link_failed','no clear answer leaves it as it was');
  pages.set('https://shop.example/p2',{status:200,text:'ok'});await shop.send('selling-website-try',{id0:'V2'});assert.equal((await find()).V2!.saleBlocked,undefined);
  pages.set('https://shop.example/p2',{status:302,text:'',location:'/'});await shop.send('selling-website-try',{id0:'V2'});assert.equal((await find()).V2!.saleBlocked,'link_failed','the front page is not the product');

  // Another address is another website: it proves itself again, and buyers go nowhere in between. A TXT record does as well.
  await save('https://moved.example');assert.deepEqual([(await find()).V1!.shopPage,(await find()).V1!.saleBlocked],[undefined,'website_unverified']);
  records.push(proof);assert.equal((await shop.send('selling-website-verify',{})).statusCode,303);
  assert.equal((await find()).V1!.saleBlocked,'no_link','its product links still lead to the old one');
});

test('one busy operator does not use up the requests of the other people behind the same Portal',{timeout:120000},async t=>{
  const f=await fileFixture(t),boss=f.portalFor(f.boss);await f.call(f.boss,'access');
  await f.sql('UPDATE request_limits SET requests=1000000');
  const slowed=await boss.send('selling-accepting',{on:'1'}).then(()=>boss.page('/platform').catch(error=>String(error)));
  assert.match(slowed,/Đợi một phút|429/);assert((await f.portalFor(f.owner).page('/')).includes('ShowMeOut'));
});
