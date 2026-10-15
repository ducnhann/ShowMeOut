import {prepareFixtureOperation as prepareOperation} from './fixtures/channels.ts';
import {approveFixtureMapping as approveMapping} from './fixtures/channels.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { rm, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { request as httpRequest } from 'node:http';
import { localPostgres } from '../scripts/local-postgres.ts';
import { database, scoped } from '../apps/api/db.ts';
import { apiServer } from '../apps/api/server.ts';
import { searchCatalog } from '../apps/api/catalog.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { retailerOperations } from '../apps/api/retailer.ts';
import { guestToken, guestOwner, ucpGuestClient } from '../apps/api/guest-shopping.ts';
import { executeOperation } from '../apps/api/operations.ts';
import { retailerItems } from '../packages/contracts/retailer-fixture.ts';
import { platformProfile } from '../apps/demo-client/ucp.ts';
import { businessProfile } from '../apps/api/ucp.ts';
import { defaultMapping } from '../packages/contracts/catalog.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { CommerceJournal } from '../apps/demo-client/journal.ts';
import { dispatchCommerce } from '../apps/demo-client/commerce.ts';

test('journal identity, restart, backup and dispatch preserve the reviewed revision', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'shopping-revision-')); const file = path.join(directory, 'journal.sqlite');
  let journal = new CommerceJournal(file); t.after(async () => { journal.close(); await rm(directory, { recursive: true, force: true }); });
  const request = { key: randomUUID(), owner: 'owner', endpoint: 'https://business.example/ucp', method: 'PUT' as const,
    path: '/carts/11111111-1111-4111-8111-111111111111', body: { line_items: [] }, expectedRevision: 7 };
  const entry = journal.prepare(request);
  assert.equal(entry.expectedRevision, 7);
  assert.throws(() => journal.prepare({ ...request, expectedRevision: 8 }), /journal_key_conflict/);
  journal.close(); journal = new CommerceJournal(file); assert.equal(journal.get('owner', request.key)!.expectedRevision, 7);
  const backup = path.join(directory, 'backup.sqlite'); journal.backupRequests(backup); const restored = new CommerceJournal(backup);
  assert.equal(restored.get('owner', request.key)!.expectedRevision, 7); restored.close();
  let sent: Record<string,string> = {};
  await dispatchCommerce(journal, journal.get('owner', request.key)!, 'https://platform.example/.well-known/ucp', 'Guest synthetic', async (_url, _method, headers) => {
    sent = headers!; return { status: 503, body: { messages: [] } };
  });
  assert.equal(sent['if-match'], '"7"'); assert.equal(journal.get('owner', request.key)!.response, undefined);
});

test('real UCP HTTP active cart, preconditions, replay and one-cart admission', { timeout: 120000 }, async t => {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl), retailerDb = database(pg.retailerUrl);
  const scope = { tenant: randomUUID(), environment: 'test' as const }; const token = randomUUID();
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example' });
  let api: ReturnType<typeof apiServer> | undefined;
  t.after(async () => { await api?.close(); await retailer.close(); await pool.end(); await retailerDb.end(); await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true }); });
  await seedRetailer(retailerDb); const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
  const mapping = await approveMapping(pool, scope, defaultMapping, 'shopping-test'); await enqueueImport(pool, scope, mapping); await runImportJob(pool, scope, retailerOrigin, token, true);
  const variant = (await searchCatalog(pool, scope, 'áo thun'))[0]!;
  const profile = 'https://platform.example/.well-known/ucp';
  api = apiServer(pool, { origin: 'https://business.example', issuer: 'https://identity.example/', scope, guestShopping: true,
    authenticate: async () => { throw new Error('no_operator'); }, ucp: { platformProfileUrl: profile, platformProfile: platformProfile(true) },
    ucpCommerce: { retailer: retailerOperations(retailerOrigin, token, true, 'https://retailer.example'), clients: [] } });
  const origin = await api.listen({ host: '127.0.0.1', port: 0 }); const proof = guestToken(), foreign = guestToken();
  const request = async (method: string, uri: string, body?: unknown, key: string = randomUUID(), etag?: string, owner = proof) => {
    return new Promise<{status:number;body:Record<string,any>;etag:string|null}>((resolve,reject) => {
    const sent = httpRequest(origin + '/ucp' + uri, { method, headers: { host: 'business.example', 'content-type': 'application/json',
      'ucp-agent': `profile="${profile}"`, 'request-id': randomUUID(), 'x-shopping-session': owner, 'idempotency-key': key, ...(etag ? { 'if-match': etag } : {}) },
      }, response => { const chunks: Buffer[]=[];response.on('data',chunk=>chunks.push(chunk));response.on('end',()=>resolve({status:response.statusCode!,body:JSON.parse(Buffer.concat(chunks).toString()),etag:response.headers.etag??null})); });
    sent.on('error',reject);sent.end(body === undefined ? undefined : JSON.stringify(body));
    });
  };
  assert.equal((await request('POST', '/shopping-sessions', {})).status, 200);
  assert.equal((await request('POST', '/shopping-sessions', {}, randomUUID(), undefined, foreign)).status, 200);
  assert.deepEqual((await request('GET', '/active-cart')).body, { cart: null });
  const lines = (quantity: number) => [{ item: { id: variant.id }, quantity }];
  const created = await request('POST', '/carts', { line_items: lines(1) }); assert.equal(created.status, 201); assert.equal(created.etag, '"1"');
  const id = created.body.id as string; assert.equal((await request('GET', '/active-cart')).body.cart.id, id);
  assert.equal((await request('POST', '/carts', { line_items: lines(2) })).status, 409);
  const missingKey = randomUUID(); assert.equal((await request('PUT', '/carts/'+id, { line_items: lines(2) }, missingKey)).status, 428);
  assert.equal((await scoped(pool, scope, db => db.query('SELECT count(*)::int AS n FROM ucp_requests WHERE key=$1', [missingKey]))).rows[0].n, 0);
  const key = randomUUID(); const changed = await request('PUT', '/carts/'+id, { line_items: lines(2) }, key, '"1"');
  assert.equal(changed.status, 200); assert.equal(changed.etag, '"2"');
  const replay = await request('PUT', '/carts/'+id, { line_items: lines(2) }, key, '"1"'); assert.deepEqual(replay, changed);
  assert.equal((await request('PUT', '/carts/'+id, { line_items: lines(2) }, key, '"2"')).status, 409);
  for (const tag of ['W/"2"','*','"0"','"9007199254740992"']) {
    const invalidKey=randomUUID();assert.equal((await request('PUT','/carts/'+id,{line_items:lines(3)},invalidKey,tag)).status,400);
    assert.equal((await scoped(pool,scope,db=>db.query('SELECT count(*)::int AS n FROM ucp_requests WHERE key=$1',[invalidKey]))).rows[0].n,0);
  }
  const staleKey = randomUUID(); assert.equal((await request('PUT', '/carts/'+id, { line_items: lines(4) }, staleKey, '"1"')).status, 412);
  assert.equal((await scoped(pool, scope, db => db.query('SELECT count(*)::int AS n FROM ucp_requests WHERE key=$1', [staleKey]))).rows[0].n, 0);
  assert.equal((await request('GET', '/carts/'+id, undefined, randomUUID(), undefined, foreign)).status, 403);
  const voucher = await request('PUT', '/carts/'+id, { line_items: lines(2), discounts: { codes: ['SAVE10','SALE10'] } }, randomUUID(), '"2"');
  assert(voucher.body.discounts.applied.some((entry: {code?:string}) => entry.code === 'SAVE10')); assert(voucher.body.messages.some((message: {code:string}) => message.code === 'discount_code_not_applied'));
  const checkout = await request('POST', '/checkout-sessions', { cart_id: id, line_items: [] }, randomUUID(), voucher.etag!);
  assert.equal(checkout.status, 201); assert.equal(checkout.body.status, 'requires_escalation'); assert(!checkout.body.order);
  assert.deepEqual((await request('GET', '/active-cart')).body, { cart: null });
  await t.test('controller merges one cart, fences stale tabs and recovers lost replies by original key', async () => {
    const { loadShoppingState, performShoppingAction, recoverShoppingAction } = await import('../apps/demo-client/shopping-controller.ts');
    const directory = await mkdtemp(path.join(tmpdir(), 'shopping-controller-')); const journal = new CommerceJournal(path.join(directory, 'journal.sqlite'));
    const session = { id: 'owner', owner: 'owner', csrf: 'csrf', accessToken: `Guest ${proof}`, account: 'Guest shopper' };
    journal.db.prepare('INSERT INTO guests(id,csrf,expires) VALUES(?,?,?)').run('owner', 'csrf', Date.now()+60000);
    let drop = false;
    const config = { businessProfileUrl: 'https://business.example/.well-known/ucp', platformProfileUrl: profile,
      loadProfile: async () => businessProfile('https://business.example', true),
      transport: async (address: string, method: 'GET'|'POST'|'PUT', headers: Record<string,string> = {}, body?: unknown) => {
        const response = await request(method, new URL(address).pathname.replace('/ucp',''), body, headers['idempotency-key'], headers['if-match'], headers['x-shopping-session']);
        if (drop && method === 'PUT') { drop=false;throw new Error('lost_reply_after_commit'); }
        return {status:response.status,body:response.body,...(response.etag?{etag:response.etag}:{})};
      } };
    try {
      const add = { action: 'add' as const, key: randomUUID(), items: [{ variantId: variant.id, quantity: 1 }] };
      assert.equal((await performShoppingAction(journal, config, session, add)).state, 'confirmed');
      const current = await loadShoppingState(journal, config, session); assert(current.cart);
      const currentId = current.cart.body.id;
      assert.equal((await performShoppingAction(journal, config, session, add)).state, 'confirmed');
      assert.equal((await loadShoppingState(journal, config, session)).cart!.body.line_items[0].quantity, 1);
      assert.equal((await performShoppingAction(journal, config, session, {...add,key:randomUUID(),expectedRevision:1})).state, 'confirmed');
      const staleKey=randomUUID();
      assert.equal((await performShoppingAction(journal, config, session, {action:'update',kind:'cart',id:currentId,key:staleKey,expectedRevision:1,items:[{variantId:variant.id,quantity:9}]})).state,'rejected');
      assert.equal(journal.get('owner',staleKey),undefined);
      const pendingKey=randomUUID(); drop=true;
      assert.equal((await performShoppingAction(journal, config, session, {action:'update',kind:'cart',id:currentId,key:pendingKey,expectedRevision:2,items:[{variantId:variant.id,quantity:3}]})).state,'pending');
      const effectCount=Number((await retailerDb.query('SELECT count(*) AS n FROM retailer_operations')).rows[0].n);
      assert.equal((await performShoppingAction(journal, config, session, {...add,key:randomUUID(),expectedRevision:2})).state,'pending');
      assert.equal((await recoverShoppingAction(journal, config, session, pendingKey)).state,'confirmed');
      assert.equal(Number((await retailerDb.query('SELECT count(*) AS n FROM retailer_operations')).rows[0].n),effectCount);
      assert.equal((await loadShoppingState(journal, config, session)).cart!.body.line_items[0].quantity,3);
      assert.equal(journal.get('owner',pendingKey)!.expectedRevision,2);
      const owner=await guestOwner(pool,scope,ucpGuestClient(profile),proof);
      const prepared=await prepareOperation(pool,scope,owner,{type:'create_cart',items:[{variantId:variant.retailerVariantId,quantity:1}]},randomUUID());
      const fenced=await executeOperation(pool,scope,owner,prepared.id,retailerOperations(retailerOrigin,token,true),{singleCart:true});
      assert.equal(fenced.state,'failed_confirmed');assert.equal(fenced.outcome!.error,'active_cart_exists');
      assert.equal(Number((await retailerDb.query('SELECT count(*) AS n FROM retailer_operations')).rows[0].n),effectCount);
      // Independent boundary cases start a fresh limiter window in this disposable database.
      await scoped(pool,scope,db=>db.query('DELETE FROM shopping_limits'));
      let state=await loadShoppingState(journal,config,session);
      const edit=async(action:'update'|'cancel'|'checkout',items?:{variantId:string;quantity:number}[],codes?:string[])=>{
        const result=await performShoppingAction(journal,config,session,{action,key:randomUUID(),kind:'cart',id:state.cart!.body.id,expectedRevision:Number(state.cart!.etag!.slice(1,-1)),...(items?{items}:{}),...(codes?{codes}:{})});
        state=await loadShoppingState(journal,config,session);return result;
      };
      assert.equal((await edit('update',undefined,['SAVE10'])).state,'confirmed');assert.equal(state.cart!.body.totals.at(-1).amount,405000);
      const rejected=await edit('update',undefined,['SALE10']);assert.equal(rejected.state,'rejected');assert(rejected.summary.includes('SALE10'));assert(!rejected.summary.includes('Added'));
      assert.equal((await edit('update',undefined,[])).state,'confirmed');assert.deepEqual(state.cart!.body.discounts.codes,[]);
      assert.equal((await edit('update',[{variantId:variant.id,quantity:0}])).state,'confirmed');assert.equal(state.cart!.body.line_items.length,0);
      assert.equal((await performShoppingAction(journal,config,session,{...add,key:randomUUID(),expectedRevision:Number(state.cart!.etag!.slice(1,-1))})).state,'confirmed');state=await loadShoppingState(journal,config,session);assert.equal(state.cart!.body.id,currentId);
      assert.equal((await edit('checkout')).state,'confirmed');assert(!state.cart);assert.equal(state.checkout!.body.status,'requires_escalation');assert(!state.checkout!.body.order);
      assert.equal((await performShoppingAction(journal,config,session,{action:'cancel',kind:'checkout',id:state.checkout!.body.id,key:randomUUID(),expectedRevision:Number(state.checkout!.etag!.slice(1,-1))})).state,'confirmed');
      state=await loadShoppingState(journal,config,session);assert.equal(state.checkout!.body.status,'canceled');assert(!state.cart);
      await scoped(pool,scope,db=>db.query('DELETE FROM shopping_limits'));
      await seedRetailer(retailerDb,retailerItems.map(item=>({...item,gia_ban:'180000'})),2);
      assert.equal((await performShoppingAction(journal,config,session,{...add,key:randomUUID()})).state,'confirmed');state=await loadShoppingState(journal,config,session);assert.equal(state.cart!.body.line_items[0].item.price,180000);
      const foreignSession={...session,owner:'foreign',id:'foreign',accessToken:`Guest ${foreign}`};journal.db.prepare('INSERT INTO guests(id,csrf,expires) VALUES(?,?,?)').run('foreign','csrf',Date.now()+60000);
      const foreignKey=randomUUID();assert.equal((await performShoppingAction(journal,config,foreignSession,{action:'update',kind:'cart',id:state.cart!.body.id,key:foreignKey,expectedRevision:1,items:[{variantId:variant.id,quantity:10}]})).state,'rejected');assert.equal(journal.get('foreign',foreignKey),undefined);
      await seedRetailer(retailerDb,retailerItems.map(item=>({...item,gia_ban:'180000',ton_kho:'tam_het' as const})),3);
      const stock=await edit('update',[{variantId:variant.id,quantity:2}]);assert.equal(stock.state,'rejected');assert(stock.summary.includes('out_of_stock'),stock.summary);assert.equal(state.cart!.body.line_items[0].quantity,1);assert.equal(state.cart!.body.totals.at(-1).amount,180000);
      assert.equal((await edit('cancel')).state,'confirmed');assert(!state.cart);
    } finally {journal.close();await rm(directory,{recursive:true,force:true});}
  });
});
