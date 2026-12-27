import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {localPostgres} from '../scripts/local-postgres.ts';
import {seedShopSources,startShopDatabases} from '../scripts/shop-databases.ts';
import {registerDemoStores,retireSharedFeed,setStoreEmails} from '../scripts/demo-store-setup.ts';
import {database,scoped} from '../apps/api/db.ts';
import {apiServer} from '../apps/api/server.ts';
import {approveMapping,searchCatalog} from '../apps/api/catalog.ts';
import {registryResolver} from '../apps/api/catalog-sources.ts';
import {loadSecretsKey} from '../apps/api/source-secrets.ts';
import {demoStoreClaim,demoStoreEmails} from '../apps/api/demo-store-owners.ts';
import {retailerCodOrders,retailerStorePolicies} from '../apps/api/retailer.ts';
import {retailerServer,seedRetailer} from '../apps/mock-retailer/server.ts';
import {orderEmailOf,seedDemoCheckouts} from '../apps/mock-retailer/shop-checkout.ts';
import {enqueueImport,runSourceJob} from '../apps/worker/jobs.ts';
import {scheduleDue} from '../apps/worker/scheduler.ts';
import {demoStores,demoStoreShops} from '../packages/contracts/demo-stores.ts';
import {marketplaceRetailerItems} from '../packages/contracts/retailer-fixture.ts';
import {defaultMapping,type Scope} from '../packages/contracts/catalog.ts';

test('DEMO_STORE_EMAILS names one address per sample store',()=>{
  assert.deepEqual([...demoStoreEmails(' may-studio=A@mail.example, street-style=b@mail.example ')],[['may-studio','a@mail.example'],['street-style','b@mail.example']]);
  assert.equal(demoStoreEmails(undefined).size,0);
  for(const bad of ['other=a@mail.example','may-studio=nobody','may-studio=a@mail.example,street-style=a@mail.example'])assert.throws(()=>demoStoreEmails(bad),/DEMO_STORE_EMAILS/);
});

test('the sample stores replace the shared feed, keep one product across stores and go to whoever signs in with their address',{timeout:240000},async t=>{
  const pg=await localPostgres(),pool=database(pg.databaseUrl),retailerDb=database(pg.retailerUrl);
  const scope:Scope={tenant:randomUUID(),environment:'demo'},token=randomUUID()+randomUUID();
  const shops=await startShopDatabases(pg.adminUrl,demoStoreShops('https://retailer.example'));
  const retailer=retailerServer(retailerDb,token,{shops:shops.catalogs,payOnDelivery:{mailer:async()=>{}}});
  const origin=await retailer.listen({host:'127.0.0.1',port:0});
  const keys=loadSecretsKey({SOURCE_SECRETS_KEY:randomBytes(32).toString('base64')}),registry=registryResolver(pool,scope,keys,shops.sources);
  const config={scope,sourceKeys:keys,shopSources:shops.sources,storePolicies:retailerStorePolicies(origin,token,true),codOrders:retailerCodOrders(origin,token,true)};
  const emails=demoStoreEmails('may-studio=may@mail.example,street-style=street@mail.example');
  // Stands in for Auth0: the token is the account's name.
  const accounts:Record<string,{sub:string;email:string;email_verified:boolean}>={
    may:{sub:'may',email:'May@mail.example',email_verified:true},
    unverified:{sub:'unverified',email:'street@mail.example',email_verified:false},
    stranger:{sub:'stranger',email:'stranger@mail.example',email_verified:true},
    second:{sub:'second',email:'may@mail.example',email_verified:true},
  };
  const userinfo=(async(_url:URL,init:{headers:{authorization:string}})=>{
    const account=accounts[init.headers.authorization.slice(7)];
    return account?Response.json(account):new Response('',{status:401});
  }) as unknown as typeof fetch;
  const api=apiServer(pool,{...config,origin:'https://api.example',issuer:'https://identity.example/',superAdminSubjects:['admin'],
    claimDemoStore:demoStoreClaim(pool,scope,'https://identity.example/',emails,userinfo),
    authenticate:async auth=>({subject:auth!.slice(7),client:'test',scopes:['catalog:read','catalog:write']})});
  t.after(async()=>{await api.close();await retailer.close();await shops.close();await pool.end();await retailerDb.end();await pg.postgres.stop()});
  const call=async(who:string,url:string)=>(await api.inject({url,headers:{host:'api.example',authorization:'Bearer '+who}})).json();

  // A database from before: the same sellers, imported from the shared feed.
  await scoped(pool,scope,async db=>{await db.query('INSERT INTO tenants VALUES($1,$2)',[scope.tenant,scope.environment]);await db.query('INSERT INTO catalogs(tenant_id,environment) VALUES($1,$2)',[scope.tenant,scope.environment])});
  await seedRetailer(retailerDb,marketplaceRetailerItems('https://retailer.example'),3);
  const shared=await approveMapping(pool,scope,defaultMapping,'bootstrap');
  await enqueueImport(pool,scope,shared);
  assert((await runSourceJob(pool,scope,{shared:{origin,token},allowLocal:true}))!.accepted>0);

  await seedDemoCheckouts(retailerDb,demoStores.map(store=>({id:store.code,name:store.name,fee:store.fee})));
  await setStoreEmails(pool,retailerDb,{scope},emails);
  assert.equal(await orderEmailOf(retailerDb,'may-studio'),'may@mail.example');
  assert.equal(await orderEmailOf(retailerDb,'saigon-basics'),'saigon-basics@shops.example','a store without an address keeps the one that receives nothing');
  assert(await retireSharedFeed(pool,{scope})>0);

  const imports=async()=>{await scheduleDue(pool,scope,registry);while(await runSourceJob(pool,scope,{registry,allowLocal:true,fixtures:shops.sources}));};
  await seedShopSources(pool,scope,registry,shops.sources);
  assert.deepEqual(await registerDemoStores(pool,config,emails,imports),demoStores.map(store=>store.name));
  assert.deepEqual(await registerDemoStores(pool,config,emails,imports),[],'nothing to do at the next start');

  // One product, sold by more than one store, and by no seller that nobody owns.
  const found=await searchCatalog(pool,scope,'blue tee',50);
  assert.deepEqual([...new Set(found.map(item=>item.seller!.id))].sort(),demoStores.map(store=>store.code).filter(code=>found.some(item=>item.seller!.id===code)).sort());
  const stores=new Map<string,Set<string>>();
  for(const item of found)stores.set(item.productId,(stores.get(item.productId)??new Set()).add(item.seller!.id));
  assert([...stores.values()].some(set=>set.size>1),'a product is still compared across stores');

  for(const who of ['unverified','stranger','nobody'])assert.equal((await call(who,'/admin/access')).access,null,who);
  const mine=await call('may','/admin/access');
  assert.deepEqual([mine.access.state,mine.access.role,mine.access.sellerId,mine.registration.name],['approved','operator','may-studio','Mây Studio']);
  assert.equal((await call('second','/admin/access')).access,null,'a store has one owner');
  assert.equal((await call('may','/admin/cod-orders')).state,'connected');
  assert.equal((await call('admin','/admin/cod-orders')).error,'admin_route_forbidden');

  // The addresses change in .env: at the next start a store that was taken over, and one that was not, both follow.
  accounts.next={sub:'next',email:'next@mail.example',email_verified:true};
  const contact=async(code:string)=>(await retailerDb.query('SELECT contact FROM seller_store_policies WHERE seller_id=$1',[code])).rows[0].contact;
  const change=async(value:string)=>{
    emails.clear();for(const [code,email] of demoStoreEmails(value))emails.set(code,email);
    return setStoreEmails(pool,retailerDb,{scope},emails);
  };
  assert.deepEqual(await change('may-studio=next@mail.example,street-style=other@mail.example'),['may-studio','street-style']);
  for(const [code,email] of emails)assert.deepEqual([await orderEmailOf(retailerDb,code),await contact(code)],[email,email]);
  const left=(await call('may','/admin/access')).access;
  assert.deepEqual([left.state,left.sellerId],['revoked',undefined],'the old address no longer opens the store');
  assert.equal((await call('next','/admin/access')).access.sellerId,'may-studio');
  assert.deepEqual(await change('may-studio=next@mail.example,street-style=other@mail.example'),[],'an unchanged address moves nothing');
  assert.equal((await call('next','/admin/access')).access.state,'approved');
  // An address the owner chose in the Portal stays; the old account may get the store back.
  await retailerDb.query("UPDATE seller_checkouts SET order_email='own@mail.example' WHERE seller_id='may-studio'");
  assert.deepEqual(await change('may-studio=may@mail.example,street-style=other@mail.example'),['may-studio']);
  assert.equal(await orderEmailOf(retailerDb,'may-studio'),'own@mail.example');
  const back=(await call('may','/admin/access')).access;
  assert.deepEqual([back.state,back.sellerId,back.reason],['approved','may-studio',undefined]);
});
