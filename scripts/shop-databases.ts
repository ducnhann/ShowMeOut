import { randomUUID } from 'node:crypto';
import { database,scoped } from '../apps/api/db.ts';
import type {Pool} from 'pg';
import type {Scope} from '../packages/contracts/catalog.ts';
import {lockShop,type Registry} from '../apps/api/catalog-sources.ts';
import { seedShop, shopCatalog, shopFeedServer } from '../apps/shop-feed/server.ts';
import type { ShopCatalog } from '../apps/mock-retailer/commerce.ts';
import type { CatalogSource } from '../apps/api/retailer.ts';
import { demoShops, type DemoShop } from '../packages/contracts/demo-shops.ts';

// Rebind only previously approved demo shops. New registrations are seeded in the approval transaction.
export async function seedShopSources(pool:Pool,scope:Scope,registry:Registry,sources:Record<string,CatalogSource>){
  const shops=await scoped(pool,scope,async db=>(await db.query(
    "SELECT seller_id FROM shops WHERE state='active' AND seller_id=ANY($1::text[])",[Object.keys(sources)])).rows);
  for(const {seller_id} of shops)await scoped(pool,scope,async db=>{
    await lockShop(db,scope,seller_id);
    await registry.seedDemo(db,seller_id);
  });
}

// One live database per demo shop, in the same local Postgres cluster: showmeout_shop_<code>. Each holds only that shop's products
// (option A: carts, checkout and orders stay on the shared commerce engine, split per shop). A feed server per shop lets ShowMeOut
// import it, and the engine prices that shop's lines from the same database.
export async function startShopDatabases(adminUrl: string, shops: DemoShop[] = demoShops, manual = false) {
  const admin = database(adminUrl);
  const pools: ReturnType<typeof database>[] = []; const servers: ReturnType<typeof shopFeedServer>[] = [];
  const sources: Record<string,CatalogSource> = {}; const catalogs: Record<string, ShopCatalog> = {};
  const stores = new Map<string,Pool>();
  try {
    for (const shop of shops) {
      const name = 'showmeout_shop_' + shop.code.replaceAll('-', '_');
      if (!(await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [name])).rowCount) await admin.query(`CREATE DATABASE ${name}`);
      const url = new URL(adminUrl); url.pathname = '/' + name;
      const pool = database(url.href); pools.push(pool);
      stores.set(shop.code,pool);
      catalogs[shop.code] = shopCatalog(pool, shop.name);
      if(manual && (await pool.query("SELECT to_regclass('snapshots') AS existing")).rows[0].existing) continue;
      const revision = await seedShop(pool, shop.items);
      if(manual) continue;
      // Static demo credentials last for this run. Registered sources use ADR 0011.
      const token = randomUUID() + randomUUID();
      const server = shopFeedServer(pool, token); servers.push(server);
      sources[shop.code] = { origin: await server.listen({ host: '127.0.0.1', port: 0 }), token };
      console.log(`Shop database ${name}: ${shop.name}, snapshot revision ${revision}, feed on ${sources[shop.code]!.origin}.`);
    }
  } finally { await admin.end(); }
  return { sources, catalogs, stores, close: async () => { for (const server of servers) await server.close(); for (const pool of pools) await pool.end(); } };
}
