import { randomUUID } from 'node:crypto';
import { database } from '../apps/api/db.ts';
import { seedShop, shopCatalog, shopFeedServer } from '../apps/shop-feed/server.ts';
import type { ShopCatalog } from '../apps/mock-retailer/commerce.ts';
import type { ShopSources } from '../apps/worker/jobs.ts';
import { demoShops, type DemoShop } from '../packages/contracts/demo-shops.ts';

// One live database per demo shop, in the same local Postgres cluster: showmeout_shop_<code>. Each holds only that shop's products
// (option A: carts, checkout and orders stay on the shared commerce engine, split per shop). A feed server per shop lets ShowMeOut
// import it, and the engine prices that shop's lines from the same database.
export async function startShopDatabases(adminUrl: string, shops: DemoShop[] = demoShops) {
  const admin = database(adminUrl);
  const pools: ReturnType<typeof database>[] = []; const servers: ReturnType<typeof shopFeedServer>[] = [];
  const sources: ShopSources = {}; const catalogs: Record<string, ShopCatalog> = {};
  try {
    for (const shop of shops) {
      const name = 'showmeout_shop_' + shop.code.replaceAll('-', '_');
      if (!(await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [name])).rowCount) await admin.query(`CREATE DATABASE ${name}`);
      const url = new URL(adminUrl); url.pathname = '/' + name;
      const pool = database(url.href); pools.push(pool);
      const revision = await seedShop(pool, shop.items);
      // The token lives only for this run, like the retailer's: nothing about a shop's source is written to ShowMeOut's database.
      const token = randomUUID() + randomUUID();
      const server = shopFeedServer(pool, token); servers.push(server);
      sources[shop.code] = { origin: await server.listen({ host: '127.0.0.1', port: 0 }), token };
      catalogs[shop.code] = shopCatalog(pool, shop.name);
      console.log(`Shop database ${name}: ${shop.name}, snapshot revision ${revision}, feed on ${sources[shop.code]!.origin}.`);
    }
  } finally { await admin.end(); }
  return { sources, catalogs, close: async () => { for (const server of servers) await server.close(); for (const pool of pools) await pool.end(); } };
}
