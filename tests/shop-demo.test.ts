import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {localPostgres} from '../scripts/local-postgres.ts';
import {shopSources} from '../scripts/shop-demo-sources.ts';
import {bootstrapShops} from '../scripts/shop-demo-bootstrap.ts';
import {profiles} from '../packages/contracts/shop-demo-data.ts';
import {database,scoped} from '../apps/api/db.ts';
import {apiServer} from '../apps/api/server.ts';
import {guestToken} from '../apps/api/guest-shopping.ts';
import {platformProfile} from '../apps/demo-client/ucp.ts';
import {changeSource} from '../scripts/shop-demo-actions.ts';
import {shopArgs} from '../scripts/shop-demo-session.ts';
import {catalogGroups,renderShoppingPage} from '../apps/demo-client/shopping-view.ts';
import {freshRating,mapItem} from '../packages/contracts/catalog.ts';
import {shopData} from '../packages/contracts/shop-demo-data.ts';
import {productPhotos} from '../packages/contracts/product-photos.ts';
import {loadSecretsKey} from '../apps/api/source-secrets.ts';
import {registryResolver} from '../apps/api/catalog-sources.ts';
import {searchCatalog} from '../apps/api/catalog.ts';
import {retailerServer} from '../apps/mock-retailer/server.ts';
import {retailerStorePolicies,retailerOperations,readJson,readFeed} from '../apps/api/retailer.ts';
import {runSourceJob} from '../apps/worker/jobs.ts';

test('only known demo scopes are accepted and invalid ratings never block import',()=>{
  for(const mode of ['all',...profiles.map(p=>p.code)]){
    assert.deepEqual(shopArgs(['onboard','--',mode]),{mode,reset:false});
    assert.deepEqual(shopArgs(['reset',mode]),{mode,reset:true});
  }
  for(const arg of ['../live','unknown',''])assert.throws(()=>shopArgs(['reset',arg]));
  for(const shop of shopData('https://store.example')){
    const items=shop.items(1);
    assert.equal(new Set(items.map(i=>i.ma_san_pham)).size,30);
    for(const item of items){
      assert.ok(productPhotos.has(new URL(item.anh).pathname.slice('/assets/'.length,-4)));
      assert.ok(freshRating(mapItem(item).rating));
    }
    const valid=mapItem(items[0]);
    assert.equal(freshRating(valid.rating,Date.now()+31*86400000),undefined);
    for(const rating of [0,6,{},'bad'])assert.equal(mapItem({...items[0],rating}).rating,undefined);
  }
});

test('reopening a shop upgrades legacy photos without changing its price or stock',async t=>{
  const pg=await localPostgres(),origin='https://store.example';
  t.after(()=>pg.postgres.stop());
  const old=await shopSources(pg.adminUrl,origin,randomUUID());
  try{
    const items=(await old.catalogs.techzone!.items())!;
    const item=items[0]!;
    item.anh=origin+'/assets/techzone-01.svg';
    item.gia_ban='512000';
    item.ton_kho='tam_het';
    await old.stores.get('techzone')!.query('INSERT INTO snapshots(revision,items) VALUES(2,$1)',[JSON.stringify(items)]);
  }finally{await old.close()}
  const shops=await shopSources(pg.adminUrl,origin,randomUUID());
  try{
    const item=(await shops.catalogs.techzone!.items())![0]!;
    assert.match(item.anh,/\.jpg$/);
    assert.equal(item.gia_ban,'512000');
    assert.equal(item.ton_kho,'tam_het');
    assert.equal(item.revision,3);
  }finally{await shops.close()}
});

test('four independent imports through moderation, search, cart and hosted confirmation', {timeout:180000},async t=>{
  const pg=await localPostgres(),pool=database(pg.databaseUrl),db=database(pg.retailerUrl);
  const scope={tenant:randomUUID(),environment:'demo' as const},origin='https://store.example',token=randomUUID(),secret=randomUUID();
  const shops=await shopSources(pg.adminUrl,origin,token);
  const retailer=retailerServer(db,secret,{hostedOrigin:origin,shops:shops.catalogs,demoSources:shops});
  t.after(async()=>{await retailer.close();await shops.close();await pool.end();await db.end();await pg.postgres.stop()});
  const local=await retailer.listen({host:'127.0.0.1',port:0});
  const sourceKeys=loadSecretsKey({SOURCE_SECRETS_KEY:randomBytes(32).toString('base64')});
  const registry=registryResolver(pool,scope,sourceKeys);
  const read:typeof readJson=(url,key)=>readJson(new URL(url.pathname+url.search,local),key,true);
  const feed:typeof readFeed=(url,h,ms)=>readFeed(new URL(url.pathname,local),h,ms,true);
  const worker=()=>runSourceJob(pool,scope,{registry,read,readFeed:feed});
  const config={scope,sourceKeys,storePolicies:retailerStorePolicies(local,secret,true),sourceRead:read,feedRead:feed};
  const start=(mode:string)=>bootstrapShops(pool,{...config,mcpEnabled:true},shops,mode,origin,token,worker);
  await start('all');
  await assert.rejects(searchCatalog(pool,scope,'oversize',1,'claude'),/channel_disabled/);
  assert.equal((await searchCatalog(pool,scope,'oversize',20)).length,0);
  await start('techzone');
  assert.equal((await searchCatalog(pool,scope,'Bluetooth',20)).length,0);
  await start('ready');
  assert.ok((await searchCatalog(pool,scope,'oversize',1,'claude')).length);
  await start('all');
  await scoped(pool,scope,db=>db.query("UPDATE variants SET commercial_expires_at=now()"));
  await start('ready');
  // This engine has no order mail, so it confirms simulated orders and holds no delivery settings.
  await scoped(pool,scope,db=>db.query('UPDATE shops SET hosted_ready=true'));
  const client=retailerOperations(local,secret,true,origin);
  const platformProfileUrl='https://agent.example/.well-known/ucp';
  const api=apiServer(pool,{...config,origin:'https://business.example',issuer:'https://identity.example/',guestShopping:true,superAdminSubjects:['boss'],
    authenticate:async auth=>({subject:auth!.slice(7),client:'bootstrap',scopes:['catalog:read','catalog:write']}),
    ucp:{platformProfileUrl,platformProfile:platformProfile(true)},ucpCommerce:{retailer:client,clients:[]}});
  t.after(()=>api.close());
  const field=(html:string,key:string)=>html.match(new RegExp('name="'+key+'" value="([^"]+)"'))![1]!;
  const cookie=(v:unknown)=>String(Array.isArray(v)?v[0]:v).split(';')[0]!;
  process.env.SHOP_DEMO_MODE='all';
  t.after(()=>{delete process.env.SHOP_DEMO_MODE});
  for(const p of profiles){
    const results=await searchCatalog(pool,scope,p.product,50);
    const found=results.find(item=>item.retailerVariantId==='sku-01-M@'+p.code);
    assert.ok(found,p.code);
    assert.equal(found.priceMinor,p.price,p.code);
    const sample=shopData('https://store.example').find(shop=>shop.code===p.code)!.items(1)[0]!;
    assert.equal(found.rating?.score,sample.rating,p.code);
    const photo=await retailer.inject({url:new URL(sample.anh).pathname});
    assert.equal(photo.headers['content-type'],'image/jpeg');
    assert.equal(photo.rawPayload.readUInt16BE(0),0xffd8);
    const proof=guestToken();
    const call=async(path:string,body?:object,etag?:string)=>{
      const response=await api.inject({url:'/ucp/'+path,method:body?'POST':'GET',payload:body,headers:{host:'business.example',
        'ucp-agent':'profile="'+platformProfileUrl+'"','x-shopping-session':proof,'request-id':randomUUID(),'idempotency-key':randomUUID(),
        ...(etag?{'if-match':etag}:{})}});
      assert.ok(response.statusCode<300,response.body);
      return response;
    };
    await call('shopping-sessions',{});
    const response=(await call('catalog/search',{query:p.product})).json();
    const group=catalogGroups([{query:p.product,response}])[0]!;
    const card=group.products.flatMap(product=>product.variants).find(v=>v.id===found.id);
    assert.equal(card?.sellerId,p.code);
    assert.deepEqual(card?.rating,found.rating);
    assert.equal(card?.image,'/assets/photos/'+sample.anh.split('/').at(-1));
    const resultsPage=renderShoppingPage([{role:'model',text:'Results',results:[{query:p.product,response}]}],'csrf',false,true);
    const cards=resultsPage.match(/<button type="button" class="product-card"[\s\S]*?<\/button>/g)??[];
    assert.ok(cards.length);
    for(const html of cards){
      assert.match(html,/★ \d\.\d · [\d,]+ reviews/);
      assert.doesNotMatch(html,/\(demo\)|\(mô phỏng\)/);
    }
    const cart=(await call('carts',{line_items:[{item:{id:found.id},quantity:1}],discounts:{codes:[p.voucher,'BAD']}})).json();
    assert.equal(cart.totals.at(-1).amount,p.price*0.9);
    assert.equal(cart.discounts.applied[0].amount,p.price/10);
    assert.equal(cart.messages[0].code,'discount_code_not_applied');
    const current=await call('carts/'+cart.id);
    const checkout=(await call('checkout-sessions',{cart_id:cart.id,line_items:[]},String(current.headers.etag))).json();
    assert.equal(checkout.line_items[0].seller.id,p.code);
    const url=new URL(checkout.continue_url);
    const page=await retailer.inject({url:url.pathname+url.search,headers:{accept:'text/html'}});
    const guest=await retailer.inject({method:'POST',url:'/checkout/guest',headers:{origin,cookie:cookie(page.headers['set-cookie'])},
      payload:{token:field(page.body,'token'),csrf:field(page.body,'csrf'),name:'Demo Buyer',phone:'0901234567',address:'123 Demo Street'}});
    assert.equal(guest.statusCode,303,guest.body);
    const headers={origin,cookie:cookie(guest.headers['set-cookie'])};
    const review=await retailer.inject({url:'/checkout/'+checkout.id,headers});
    const confirmed=await retailer.inject({method:'POST',url:'/checkout/'+checkout.id+'/confirm',headers,payload:{csrf:field(review.body,'csrf')}});
    assert.equal(confirmed.statusCode,303,confirmed.body);
    const completed=(await call('checkout-sessions/'+checkout.id)).json();
    assert.equal(completed.status,'completed');
    assert.ok(completed.messages.some((m:{code:string})=>m.code==='order_placed_unpaid'));
    const orders=await api.inject({url:'/admin/orders?days=7',headers:{host:'business.example',authorization:'Bearer demo:'+p.code}});
    assert.equal(orders.statusCode,200,orders.body);
    assert.deepEqual(orders.json().orders.map((o:{seller_id:string})=>o.seller_id),[p.code]);
  }
  assert.equal((await db.query('SELECT * FROM orders')).rowCount,4);
  const buyer={ownerKey:'mixed-buyer',operationId:randomUUID()};
  const mixed=await client.execute({...buyer,type:'create_cart',items:profiles.map(p=>({variantId:'sku-01-M@'+p.code,quantity:1})),
    codes:profiles.map(p=>p.voucher)}) as Record<string,any>;
  assert.equal(mixed.cart.discount,profiles.reduce((sum,p)=>sum+p.price/10,0));
  const split=await client.execute({...buyer,operationId:randomUUID(),type:'create_checkout',cartId:mixed.cart.id,expectedRevision:1,sellerId:'techzone'}) as Record<string,any>;
  assert.deepEqual(split.checkout.cart.vouchers,[{code:'TECH10',status:'accepted',amount:47900}]);
  const rest=await client.getCart(mixed.cart.id,buyer.ownerKey) as Record<string,any>;
  assert.equal(rest.total+split.checkout.total,mixed.cart.total);
  assert.equal(rest.vouchers.length,3);
  const changed=await changeSource(shops,'stock');
  assert.equal(changed[0]!.ton_kho,'tam_het');
  assert.deepEqual(await client.execute({ownerKey:'new-buyer',operationId:randomUUID(),type:'create_cart',
    items:[{variantId:'sku-01-M@dailymart',quantity:1}],codes:[]}),{status:'failed_confirmed',error:'out_of_stock'});
})
