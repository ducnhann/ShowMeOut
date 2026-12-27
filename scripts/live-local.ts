import { pathToFileURL } from 'node:url';
import { randomUUID,randomBytes } from 'node:crypto';
import { liveDataRoot, localPostgres, persistentPostgres } from './local-postgres.ts';
import { database, scoped } from '../apps/api/db.ts';
import { authenticator } from '../apps/api/auth.ts';
import { apiServer } from '../apps/api/server.ts';
import { approveMapping, importedOffers } from '../apps/api/catalog.ts';
import { retailerServer, seedRetailer, seedShopSettings } from '../apps/mock-retailer/server.ts';
import { orderSettings } from '../apps/mock-retailer/mailer.ts';
import { seedBuyer } from '../apps/mock-retailer/hosted.ts';
import { retailerOperations, catalogSource,retailerCheckoutPolicy,retailerStorePolicies,retailerCodOrders } from '../apps/api/retailer.ts';
import { enqueueImport, runSourceJob } from '../apps/worker/jobs.ts';
import { scheduleDue } from '../apps/worker/scheduler.ts';
import { registryResolver } from '../apps/api/catalog-sources.ts';
import { loadSecretsKey } from '../apps/api/source-secrets.ts';
import { defaultMapping, MappingSchema, ScopeSchema } from '../packages/contracts/catalog.ts';
import { marketplaceRetailerItems } from '../packages/contracts/retailer-fixture.ts';
import { retailerPortal } from '../apps/retailer-portal/server.ts';
import { fetchUcpProfile } from '../packages/contracts/ucp/remote.ts';
import { demoCatalogAvailable, enableDemoChannels, seededDemoChannels, probeDemoCatalog } from './demo-readiness.ts';
import { startShopDatabases,seedShopSources } from './shop-databases.ts';
import {shopSources} from './shop-demo-sources.ts';
import {shopConsole} from './shop-demo-actions.ts';
import {platformProfile} from '../apps/demo-client/ucp.ts';
import {bootstrapShops} from './shop-demo-bootstrap.ts';
import {websiteProof} from '../packages/contracts/shop-checkout.ts';
import {heycupieAddress,openSite,registerHeycupie,shopsAt,siteReader} from './heycupie-setup.ts';
import {heycupiePort} from '../apps/heycupie/server.ts';
import {heycupieMailer} from '../apps/heycupie/mails.ts';
import {smtpMailer} from '../apps/mock-retailer/mailer.ts';
import {mailboxPort,testMailbox} from '../apps/mock-retailer/mailbox.ts';
import {shopEmail,shopOpen} from '../apps/api/shops.ts';
import {heycupieCode} from '../packages/contracts/heycupie-shop.ts';
import {demoStores,demoStoreShops,isDemoStore} from '../packages/contracts/demo-stores.ts';
import {demoStoreClaim,demoStoreEmails} from '../apps/api/demo-store-owners.ts';
import {registerDemoStores,retireSharedFeed,setStoreEmails} from './demo-store-setup.ts';
import {seedDemoCheckouts} from '../apps/mock-retailer/shop-checkout.ts';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHmac} from 'node:crypto';
import {csvFor} from '../packages/contracts/shop-demo-data.ts';

export async function runLive(signal?: AbortSignal,shopMode?:string,localShops=false) {
  const { PUBLIC_ORIGIN, AUTH_ISSUER, AUTH_AUDIENCE, AUTH_CLIENT_IDS } = process.env;
  if (!PUBLIC_ORIGIN || !AUTH_ISSUER || !AUTH_AUDIENCE || !AUTH_CLIENT_IDS) throw new Error('PUBLIC_ORIGIN and managed Auth0 settings are required');
  if (new URL(PUBLIC_ORIGIN).protocol !== 'https:' || AUTH_AUDIENCE !== `${new URL(PUBLIC_ORIGIN).origin}/mcp`) throw new Error('AUTH_AUDIENCE must be the public HTTPS origin plus /mcp');
  const scope = ScopeSchema.parse({ tenant: process.env.TENANT_ID, environment: process.env.APP_ENVIRONMENT });
  const subjectList=(value:string|undefined)=>value?.split(',').map(entry=>entry.trim()).filter(Boolean)??[];
  const operatorSubjects=subjectList(process.env.AUTH_OPERATOR_SUBJECTS);
  const superAdminSubjects=subjectList(process.env.AUTH_SUPER_ADMIN_SUBJECTS);
  if(!operatorSubjects.length&&!superAdminSubjects.length)throw new Error('AUTH_SUPER_ADMIN_SUBJECTS (or AUTH_OPERATOR_SUBJECTS) binding to this retailer scope is required');
  if (scope.environment === 'production') throw new Error('The local live stack cannot run as production');
  const configuredKeys = process.env.SOURCE_SECRETS_KEY === undefined ? undefined : loadSecretsKey(process.env);
  const commerceEnabled = process.env.MCP_COMMERCE_DEMO === 'enabled';
  const ucpCommerceEnabled = process.env.UCP_COMMERCE_DEMO === 'enabled';
  const anyCommerce = commerceEnabled || ucpCommerceEnabled;
  const mappingDefinition=(()=>{
    const raw=process.env.CATALOG_SOURCE_MAPPING?.trim();if(!raw)return defaultMapping;
    try{return MappingSchema.parse(JSON.parse(raw));}catch{throw new Error('Invalid trusted catalog mapping configuration');}
  })();
  const hostedOrigin = process.env.RETAILER_HOSTED_ORIGIN?.trim();
  const heycupie = heycupieAddress();
  const storeEmails = demoStoreEmails(process.env.DEMO_STORE_EMAILS);
  if (anyCommerce && !hostedOrigin) {
    throw new Error('Commerce demo requires RETAILER_HOSTED_ORIGIN');
  }

  try {
    const running = await fetch('http://127.0.0.1:3100/health', {
      headers: { host: new URL(PUBLIC_ORIGIN).host }, signal: AbortSignal.timeout(1000),
    });
    if (running.ok && (await running.json()).release === 'catalog-slice') {
      if (signal) throw new Error('Another ShowMeOut instance started on port 3100');
      console.log('ShowMeOut is already running on port 3100. Stop that process before restarting with new code or .env values.');
      return;
    }
    throw new Error('Port 3100 is occupied by another service');
  } catch (error) {
    if (!(error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError'))) throw error;
  }

  const platformProfileUrl = process.env.UCP_PLATFORM_PROFILE_URL?.trim();
  const ucp = platformProfileUrl ? {
    platformProfileUrl,
    // When the launcher owns the client, its local handler serves this exact profile.
    platformProfile: localShops ? platformProfile(ucpCommerceEnabled) : await fetchUcpProfile(platformProfileUrl).catch(error => {
      if (signal) console.error('[agent] Check the public UCP profile and the tunnel to port 3200. Use pnpm dev:full to start tunnels.');
      throw error;
    }) } : undefined;
  if (ucpCommerceEnabled && !ucp) throw new Error('UCP_COMMERCE_DEMO requires a platform profile');

  // By default the databases live in .cache/live and survive restarts (data, carts, orders, the operator's mapping and AI channels).
  // --fresh gives the old disposable stack; --reset deletes the saved data first and starts from the fixture again.
  const fresh = process.argv.includes('--fresh') || process.env.LIVE_FRESH === '1';
  const reset = process.argv.includes('--reset') || process.env.LIVE_RESET === '1';
  if (fresh && reset) throw new Error('Use either --fresh or --reset, not both');
  // LIVE_EMPTY_CATALOG=1 starts a retailer that has no catalog yet: no mapping is approved and nothing is imported until the operator
  // does it in the portal (source preview, mapping, import, channels). The retailer's own source still holds its products.
  const emptyCatalog = process.env.LIVE_EMPTY_CATALOG === '1';
  const demoChannels = seededDemoChannels(process.env, !!signal);
  const seededDemo = !!signal && demoChannels.web_agent;
  const businessProfileUrl = process.env.BUSINESS_PROFILE_URL?.trim();
  if (seededDemo && businessProfileUrl !== new URL('/.well-known/ucp', PUBLIC_ORIGIN).href)
    throw new Error('BUSINESS_PROFILE_URL must point to PUBLIC_ORIGIN/.well-known/ucp for the demo');
  const dataRoot = liveDataRoot(process.env.LIVE_DATA_DIR, { emptyCatalog });
  console.log(`Retailer tenant ${scope.tenant} (${scope.environment}); ${emptyCatalog ? 'catalog starts empty, import it from the portal' : 'catalog imported at start'}; data in ${fresh ? 'a disposable database' : dataRoot}.`);
  signal?.throwIfAborted();
  if (Boolean(process.env.DEMO_BUYER_SUBJECT) !== Boolean(process.env.DEMO_BUYER_SECRET)) throw new Error('Set both optional retailer buyer credentials or neither');
  const pg = fresh ? await localPostgres() : await persistentPostgres({ root: dataRoot, reset });
  console.log(fresh ? 'Database: disposable (--fresh); it is not kept.'
    : `Database: saved in ${dataRoot} (${'created' in pg && pg.created ? 'new' : 'reused'}). Use --reset to start over.`);
  const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  try {
    signal?.throwIfAborted();
    const sourceKeys=configuredKeys??loadSecretsKey({SOURCE_SECRETS_KEY:
      'sourceSecretsKey' in pg && typeof pg.sourceSecretsKey==='string'?pg.sourceSecretsKey:randomBytes(32).toString('base64')});
    const retailerToken = 'retailerToken' in pg && typeof pg.retailerToken === 'string' ? pg.retailerToken : randomUUID();
    // The registered demo shops' own databases (LIVE_SHOPS=0 turns them off): each shop that signs up with one of these codes imports
    // its catalog from its own database, and checkout prices its lines from there.
    const adapterToken=createHmac('sha256',retailerToken).update('dailymart').digest('hex');
    const manual=shopMode?await shopSources(pg.adminUrl,hostedOrigin!,adapterToken):undefined;
    // The demo sells from stores that each have an owner, never from the retailer's shared feed, which nobody signs in for.
    const ownStores = !shopMode && !emptyCatalog && scope.environment === 'demo' && process.env.LIVE_SHOPS !== '0' &&
      !process.env.CATALOG_SOURCE_ORIGIN?.trim() && !process.env.CATALOG_SOURCE_TOKEN?.trim();
    const shops = manual??(process.env.LIVE_SHOPS === '0' ? undefined : await startShopDatabases(pg.adminUrl,
      ownStores ? [...shopsAt(heycupie), ...demoStoreShops(anyCommerce ? hostedOrigin : undefined)] : shopsAt(heycupie)));
    const registry=registryResolver(pool,scope,sourceKeys,shops?.sources);
    // Orders at shops without a website are confirmed by email (ADR 0016). Without SMTP settings the emails stay on this computer.
    const smtp=anyCommerce?smtpMailer(process.env):undefined,cupieMailer=manual||!shops?undefined:heycupieMailer(process.env),
      mailbox=anyCommerce&&!smtp||shops&&!manual&&!cupieMailer?testMailbox():undefined;
    const retailer = retailerServer(retailerDb, retailerToken, { hostedOrigin: anyCommerce ? hostedOrigin : undefined, shops: shops?.catalogs,demoSources:manual,importedShops:importedOffers(pool,scope),
      payOnDelivery: anyCommerce ? { mailer: smtp ?? mailbox!.mailer, ...orderSettings(process.env), shopEmail: seller => shopEmail(pool, scope, seller), shopOpen: seller => shopOpen(pool, scope, seller) } : undefined });
    let terminal:ReturnType<typeof shopConsole>|undefined;
    let site: Awaited<ReturnType<typeof openSite>> | undefined;
    let api: ReturnType<typeof apiServer> | undefined; let portal: Awaited<ReturnType<typeof retailerPortal>> | undefined; let refresh: NodeJS.Timeout | undefined; let importPoll: NodeJS.Timeout | undefined; let refreshing = false;
    try {
      signal?.throwIfAborted();
      if(shops)await seedShopSources(pool,scope,registry,shops.sources);
      // The first start seeds the fixture. A saved database keeps its retailer data; only a changed fixture (for example a new
      // RETAILER_HOSTED_ORIGIN in the picture addresses, or the English catalog) is added as the next snapshot revision. Its items
      // carry that revision too: the import refuses an item whose content changed under the revision it already has. The first
      // seed is revision 3 with items of revision 3.
      const assetOrigin = anyCommerce ? hostedOrigin : undefined;
      const latest = (await retailerDb.query(`SELECT revision::int AS revision, (items->0->>'revision')::int AS "itemRevision" FROM snapshots
        ORDER BY revision DESC LIMIT 1`)).rows[0] as { revision: number; itemRevision: number | null } | undefined;
      // A snapshot whose items do not carry its own revision (written by an earlier start before this rule) is never reused.
      const same = latest && latest.itemRevision === latest.revision && (await retailerDb.query('SELECT items = $2::jsonb AS same FROM snapshots WHERE revision = $1',
        [latest.revision, JSON.stringify(marketplaceRetailerItems(assetOrigin, latest.revision))])).rows[0].same as boolean;
      if (!latest) await seedRetailer(retailerDb, marketplaceRetailerItems(assetOrigin), 3);
      else if (!same) await seedRetailer(retailerDb, marketplaceRetailerItems(assetOrigin, latest.revision + 1), latest.revision + 1);
      if (anyCommerce && process.env.DEMO_BUYER_SUBJECT && process.env.DEMO_BUYER_SECRET) await seedBuyer(retailerDb, process.env.DEMO_BUYER_SUBJECT!, process.env.DEMO_BUYER_SECRET!);
      signal?.throwIfAborted();
      if (mailbox) { await mailbox.listen(); console.log(`Test mailbox: http://127.0.0.1:${mailboxPort} shows the emails to buyers and shops. Fill in SMTP_HOST in .env to send real email.`); }
      // The shops that come with the demo have nobody to fill in their delivery settings. A shop that someone registers does it in the Portal.
      if (anyCommerce && ownStores) {
        await seedDemoCheckouts(retailerDb, demoStores.map(store => ({ id: store.code, name: store.name, fee: store.fee })));
        const moved = await setStoreEmails(pool, retailerDb, { scope }, storeEmails);
        if (moved.length) console.log('[stores] New owner address: ' + moved.join(', '));
      } else if (anyCommerce) await seedShopSettings(retailerDb, manual && Object.fromEntries(Object.entries(manual.catalogs).filter(([code]) => shopMode !== 'all' && shopMode !== code)));
      const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: anyCommerce ? 3101 : 0 });
      if(manual&&shopMode){
        await writeFile(join(dataRoot,'adapter-token.txt'),adapterToken,{mode:0o600});
        await writeFile(join(dataRoot,'saigon-street.csv'),csvFor((await manual.catalogs['saigon-street']!.items())!));
        console.log('CSV and private adapter-token.txt:',dataRoot,'\nAdapter:',hostedOrigin,'\nFeed:',hostedOrigin+'/demo-feed.json');
        const demoOrigin=new URL(hostedOrigin!).origin;
        // Only the two bundled fixtures can be read in-process. Never redirect an arbitrary shop URL to loopback.
        const sourceRead=localShops?async(url:URL,key:string)=>{
          if(url.origin!==demoOrigin||url.pathname!=='/catalog/snapshot'||key!==adapterToken)throw Error('Unexpected fixture');
          const res=await manual.adapter.inject({url:url.pathname+url.search,headers:{authorization:'Bearer '+key}});
          if(res.statusCode!==200)throw Error('Adapter unavailable');
          return res.json();
        }:undefined;
        const feedRead=localShops?async(url:URL)=>{
          if(url.href!==demoOrigin+'/demo-feed.json')throw Error('Unexpected feed');
          return {modified:true as const,body:Buffer.from(JSON.stringify(await manual.feed()))};
        }:undefined;
        await bootstrapShops(pool,{scope,sourceKeys,mcpEnabled:commerceEnabled,storePolicies:retailerStorePolicies(retailerOrigin,retailerToken,true),codOrders:anyCommerce?retailerCodOrders(retailerOrigin,retailerToken,true):undefined,sourceRead,feedRead},
          manual,shopMode,demoOrigin,adapterToken,()=>runSourceJob(pool,scope,{registry,read:sourceRead,readFeed:feedRead}));
        if(localShops)console.log('Local fixtures ready. Portal login, shop connections and Web Agent require the configured HTTPS tunnels. Add --tunnels to start ngrok.');
      }
      const source=catalogSource({CATALOG_SOURCE_ORIGIN:process.env.CATALOG_SOURCE_ORIGIN,CATALOG_SOURCE_TOKEN:process.env.CATALOG_SOURCE_TOKEN,RETAILER_ORIGIN:retailerOrigin,RETAILER_TOKEN:retailerToken})!;
      const runJob = (jobId?:string) => runSourceJob(pool,scope,{jobId,shared:ownStores?undefined:source,fixtures:shops?.sources,allowLocal:true,registry});
      // A saved database keeps the mapping the operator approved in the portal; the bootstrap mapping is only for an empty scope.
      const kept = fresh || ('created' in pg && pg.created) ? undefined
        : await scoped(pool, scope, async db => (await db.query('SELECT id FROM mappings WHERE seller_id IS NULL ORDER BY approved_at DESC LIMIT 1')).rows[0]?.id as string | undefined);
      const mapping = ownStores ? undefined : kept ?? (emptyCatalog ? undefined : await approveMapping(pool, scope, mappingDefinition, 'local-live-bootstrap'));
      if (ownStores) {
        const retired = await retireSharedFeed(pool, { scope });
        if (retired) console.log(`[catalog] Withdrew ${retired} offers of the old shared feed; the sample stores sell from their own databases now.`);
        // Prices from the last run have expired: every store is read again before the Web Agent is checked.
        const importAll = async () => { await scheduleDue(pool, scope, registry); while (await runSourceJob(pool, scope, { fixtures: shops!.sources, allowLocal: true, registry })); };
        const registered = await registerDemoStores(pool, { scope, sourceKeys, shopSources: shops!.sources, storePolicies: retailerStorePolicies(retailerOrigin, retailerToken, true),
          codOrders: anyCommerce ? retailerCodOrders(retailerOrigin, retailerToken, true) : undefined }, storeEmails, importAll);
        if (registered.length) console.log('[catalog] Sample stores registered: ' + registered.join(', '));
        await importAll();
        for (const store of demoStores) console.log(`[stores] ${store.name}: ${storeEmails.has(store.code) ? 'owner address set' : 'no owner address yet (DEMO_STORE_EMAILS)'}`);
        if (demoChannels.web_agent || demoChannels.claude) await enableDemoChannels(pool, scope, demoChannels);
      }
      if (mapping) {
        // Older shop jobs may have been superseded by the new demo endpoints.
        const imported = await runJob(await enqueueImport(pool, scope, mapping));
        if (demoChannels.web_agent || demoChannels.claude) {
          if (!imported?.accepted) throw new Error('Demo catalog import did not activate any variants');
          signal?.throwIfAborted();
          await enableDemoChannels(pool, scope, demoChannels);
          console.log(`[catalog] Imported ${imported.accepted} variants · ${imported.quarantined} quarantined`);
        }
      }
      // The shop's own website reads and writes the database that ShowMeOut imports the shop from.
      const store = manual ? undefined : shops?.stores.get(heycupieCode);
      if (store) {
        site = await openSite(store, heycupie, fresh ? undefined : dataRoot, websiteProof(scope.tenant, heycupieCode), cupieMailer ?? mailbox?.mailer);
        await site.listen({ host: '127.0.0.1', port: heycupiePort });
        console.log(`HeyCupie website: http://127.0.0.1:${heycupiePort}, for ${heycupie}. Product links in ShowMeOut lead to that address.`);
        // A catalog that starts empty is filled from the Portal, this shop included.
        if ((mapping || ownStores) && await registerHeycupie(pool, { scope, sourceKeys, shopSources: shops!.sources, storePolicies: retailerStorePolicies(retailerOrigin, retailerToken, true), websiteRead: siteReader(site) }, heycupie,
          async () => { await scheduleDue(pool, scope, registry); while (await runJob()); })) console.log('[catalog] HeyCupie is registered and shown to AI channels.');
      }
      if (demoChannels.claude || (shopMode === 'ready' && commerceEnabled))
        console.log(`[catalog] Claude channel enabled · connector ${new URL('/mcp', PUBLIC_ORIGIN).href}`);
      // An empty-catalog stack follows the operator: the refresh uses the newest approved mapping (none yet: nothing to refresh).
      const latestMapping = async () => emptyCatalog
        ? await scoped(pool, scope, async db => (await db.query('SELECT id FROM mappings WHERE seller_id IS NULL ORDER BY approved_at DESC LIMIT 1')).rows[0]?.id as string | undefined)
        : mapping;
      const authenticate = authenticator({ issuer: AUTH_ISSUER, audience: AUTH_AUDIENCE,
        clients: AUTH_CLIENT_IDS.split(',').map(value => value.trim()).filter(Boolean) });
      const commerceRetailer = anyCommerce ? retailerOperations(retailerOrigin, retailerToken, true, hostedOrigin!) : undefined;
      let verified = false;
      api = apiServer(pool, { origin: PUBLIC_ORIGIN, issuer: AUTH_ISSUER, scope, sourceKeys, operatorSubjects, superAdminSubjects, authenticate, ucp, catalogSource:source, shopSources: shops?.sources, guestShopping: anyCommerce,
        checkoutPolicy:retailerCheckoutPolicy(retailerOrigin,retailerToken,true),storePolicies:retailerStorePolicies(retailerOrigin,retailerToken,true),codOrders:anyCommerce?retailerCodOrders(retailerOrigin,retailerToken,true):undefined,
        commerce: commerceEnabled ? { retailer: commerceRetailer! } : undefined,
        claimDemoStore: ownStores ? demoStoreClaim(pool, scope, AUTH_ISSUER, storeEmails) : undefined,
        ucpCommerce: ucpCommerceEnabled ? { retailer: commerceRetailer!, clients: [] } : undefined,
        webCatalogReady: seededDemo ? async () => verified && demoCatalogAvailable(pool, scope) : undefined,
        requestLog: entry => console.log(JSON.stringify(signal ? { service: 'api', ...entry } : entry)) });
      signal?.throwIfAborted();
      await api.listen({ host: '127.0.0.1', port: 3100 });
      // The operator portal runs with the stack, so its Auth0 sign-in is there on the portal's own HTTPS origin (not on 127.0.0.1:3201).
      const { PORTAL_ORIGIN, PORTAL_CLIENT_ID, PORTAL_CLIENT_SECRET } = process.env;
      if (PORTAL_ORIGIN && PORTAL_CLIENT_ID && PORTAL_CLIENT_SECRET && !process.argv.includes('--no-portal')) {
        try {
          portal = await retailerPortal({ origin: PORTAL_ORIGIN, middlewareOrigin: PUBLIC_ORIGIN,
            journalPath:manual?join(dataRoot,'portal.sqlite'):undefined,
            login: { issuer: AUTH_ISSUER, audience: AUTH_AUDIENCE, clientId: PORTAL_CLIENT_ID, clientSecret: PORTAL_CLIENT_SECRET } });
          await portal.listen({ host: '127.0.0.1', port: 3201 });
          console.log(`Retailer portal is ready: open ${PORTAL_ORIGIN} (its HTTPS tunnel must point at 127.0.0.1:3201 and keep the Host header).`);
        } catch (error) {
          await portal?.close().catch(() => {}); portal = undefined;
          if (signal) throw error;
          if(manual)throw error;
          console.warn(`Retailer portal not started (${error instanceof Error ? error.message : 'unknown'}); run pnpm dev:retailer-portal separately or pass --no-portal.`);
        }
      } else console.log('Retailer portal not started: set PORTAL_ORIGIN, PORTAL_CLIENT_ID and PORTAL_CLIENT_SECRET (or run pnpm dev:retailer-portal).');
      if (seededDemo) {
        signal.throwIfAborted();
        if (!await demoCatalogAvailable(pool, scope)) throw new Error('No fresh, visible mock offers for Web Agent');
        const total = await probeDemoCatalog({ businessProfileUrl: businessProfileUrl!, platformProfileUrl: ucp!.platformProfileUrl });
        verified = true;
        console.log(`[catalog] Web Agent search verified · ${total} visible products`);
        if (!process.env.GEMINI_API_KEY?.trim() || !process.env.GEMINI_MODEL?.trim())
          console.warn('[agent] Chat unavailable. Configure GEMINI_API_KEY and GEMINI_MODEL to enable chat.');
      }
      refresh = setInterval(async () => {
        if (refreshing) return;
        refreshing = true;
        try {
          const current = await latestMapping();
          if (current) { await enqueueImport(pool, scope, current); await runJob(); }
        }
        catch (error) { console.error(error instanceof Error ? error.message : 'catalog_refresh_failed'); }
        finally { refreshing = false; }
      }, 5 * 60 * 1000);
      // The portal's Import button only queues a job. An empty-catalog stack, or one with registered shops, runs queued jobs within
      // seconds so the demo does not wait for the five-minute refresh; it shares the refresh's guard, so the two never run at once.
      let nextPoll = 0;
      importPoll = setInterval(async () => {
        if (refreshing) return;
        refreshing = true;
        try {
          if (Date.now()>=nextPoll) {
            nextPoll=Date.now()+30000;
            await scheduleDue(pool,scope,registry);
          }
          const result = await runJob();
          if (result) console.log(JSON.stringify(signal ? { service: 'worker', ...result } : result));
        }
        catch (error) { console.error(error instanceof Error ? error.message : 'import_failed'); }
        finally { refreshing = false; }
      }, 3000);
      signal?.throwIfAborted();
      if (signal) {
        console.log('[stack] PostgreSQL · Retailer ' + retailerOrigin + ' · API :3100 · Worker' + (portal ? ' · Portal :3201' : ''));
      }
      console.log('ShowMeOut is ready on http://127.0.0.1:3100 for the configured HTTPS tunnel. Press Ctrl+C to stop.');
      if(manual)terminal=shopConsole(manual,dataRoot,PUBLIC_ORIGIN,hostedOrigin!);
      await new Promise<void>(resolve => {
        if (signal) {
          signal.addEventListener('abort', () => resolve(), { once: true });
          return;
        }
        process.once('SIGINT', resolve); process.once('SIGTERM', resolve);
      });
    } finally {
      if (refresh) clearInterval(refresh); if (importPoll) clearInterval(importPoll);
      terminal?.close();
      await site?.close(); await portal?.close(); await api?.close(); await retailer.close(); await mailbox?.close(); await shops?.close();
    }
  } finally {
    try { await Promise.all([pool.end(), retailerDb.end()]); }
    finally { await pg.postgres.stop(); }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await runLive();
