import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {approveFixtureMapping as approveMapping} from './fixtures/channels.ts';
import {codBuyer,codShop} from './fixtures/cod-shop.ts';
import {localPostgres,availablePort} from '../scripts/local-postgres.ts';
import {database} from '../apps/api/db.ts';
import {apiServer} from '../apps/api/server.ts';
import {searchCatalog} from '../apps/api/catalog.ts';
import {retailerOperations} from '../apps/api/retailer.ts';
import {guestToken} from '../apps/api/guest-shopping.ts';
import {checkoutView} from '../apps/api/mcp-app.ts';
import {enqueueImport,runImportJob} from '../apps/worker/jobs.ts';
import {platformProfile} from '../apps/demo-client/ucp.ts';
import {renderShoppingPage} from '../apps/demo-client/shopping-view.ts';
import {inLanguage} from '../packages/contracts/buyer-locale.ts';
import {stageInChat} from '../packages/contracts/cod-orders.ts';
import {defaultMapping,type Scope} from '../packages/contracts/catalog.ts';
import {AppError} from '../packages/contracts/errors.ts';

test('the chat says where an order paid on delivery stands, and never who it goes to',{timeout:240000},async t=>{
  const port=await availablePort(),store=await codShop(t,{port}),origin='http://127.0.0.1:'+port;
  const pg=await localPostgres(),pool=database(pg.databaseUrl),scope:Scope={tenant:randomUUID(),environment:'test'};
  const platformUrl='https://platform.example/.well-known/ucp',proof=guestToken();
  const api=apiServer(pool,{origin:'https://business.example',issuer:'https://identity.example/',scope,guestShopping:true,authenticate:async()=>{throw new AppError('unauthorized',401)},
    ucp:{platformProfileUrl:platformUrl,platformProfile:platformProfile(true)},ucpCommerce:{retailer:retailerOperations(origin,store.token,true),clients:[]}});
  t.after(async()=>{await api.close();await pool.end();await pg.postgres.stop()});
  await enqueueImport(pool,scope,await approveMapping(pool,scope,defaultMapping,'cod-chat'));await runImportJob(pool,scope,origin,store.token,true);
  const call=async(method:'GET'|'POST',url:string,payload?:object)=>{const res=await api.inject({method,url:'/ucp'+url,headers:{host:'business.example','content-type':'application/json','ucp-agent':`profile="${platformUrl}"`,
    'x-shopping-session':proof,'request-id':randomUUID(),'idempotency-key':randomUUID()},...(payload?{payload:JSON.stringify(payload)}:{})});assert(res.statusCode<300,res.body);return res.json()};
  const card=(body:any,language:'vi'|'en'='vi')=>inLanguage(language,()=>renderShoppingPage([],'csrf',false,true,{checkouts:[{body,etag:'"1"'}]})).match(/<article class="owned-resource checkout-card"[\s\S]*?<\/article>/)![0];

  await call('POST','/shopping-sessions',{});
  const variant=(await searchCatalog(pool,scope,'tee'))[0]!,made=await call('POST','/checkout-sessions',{line_items:[{item:{id:variant.id},quantity:2}]}),read=()=>call('GET','/checkout-sessions/'+made.id);
  const before=card(made);
  assert(before.includes('Tiếp tục trên ShowMeOut')&&before.includes('Hủy đặt hàng')&&!before.includes('mô phỏng')&&!before.includes('cart-msg'),before);

  const {orderId,link}=await store.request({},{id:made.id,start:new URL(made.continue_url).pathname+new URL(made.continue_url).search});
  const goods=made.totals.at(-1).amount as number,code=(await store.read(orderId)).code;
  const at=async(stage:keyof typeof stageInChat)=>{const body=await read();assert.equal(body.messages.at(-1).code,'cod_'+stage);
    const shown=card(body);assert(shown.includes(stageInChat[stage].label[1])&&shown.includes(code),shown);
    // The label says enough, except where the shopper has something to do.
    const toDo=stage==='awaiting_buyer'||stage==='delivered';assert.equal(shown.includes(stageInChat[stage].about[1]),toDo,shown);
    const english=card(body,'en');assert(english.includes(stageInChat[stage].label[0]));assert.equal(english.includes(stageInChat[stage].about[0]),toDo);
    for(const secret of [codBuyer.name,codBuyer.phone,codBuyer.street,codBuyer.email,link])assert(!JSON.stringify(body).includes(secret)&&!shown.includes(secret));return body};
  const requested=await at('requested'),fee=20000;
  assert.deepEqual(requested.totals.slice(-2),[{type:'fulfillment',amount:fee},{type:'total',amount:goods+fee}],'the whole amount, before the shop has answered');
  assert(card(requested).includes('Phí giao'));

  // The shop has less than the buyer ordered. The chat keeps the agreed amount until the buyer accepts the smaller one.
  const line=(await store.read(orderId)).items[0]!;
  await store.shop(orderId,{action:'adjust',lines:[{quantity:1,unitPrice:line.unitPrice}],reason:{code:'out_of_stock'}});
  assert.equal((await at('awaiting_buyer')).totals.at(-1).amount,goods+fee);
  await store.press(link,'agree');
  const smaller=await at('preparing');assert.equal(smaller.totals.at(-1).amount,(await store.read(orderId)).cod);assert(smaller.totals.at(-1).amount<goods+fee);
  await store.shop(orderId,{action:'ship'});assert(card(await at('shipped')).includes('data-status="completed:shipped"'),'the page asks again while the order goes on');
  await store.shop(orderId,{action:'delivered'});await at('delivered');
  await store.press(link,'received');await at('completed');

  // What the Claude card is given for the same order.
  const view=checkoutView({checkout:{id:made.id,status:'completed',total:goods,currency:'VND',expiresAt:'x',payOnDelivery:true},order:{id:orderId,stage:'shipped',code,shippingFee:25000,total:goods-1000}}) as {order:object;checkout:object};
  assert.deepEqual(view.order,{id:orderId,stage:'shipped',code,shippingFee:25000,total:goods-1000});
});
