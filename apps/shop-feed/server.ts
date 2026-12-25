import Fastify from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import { registerCatalogFeed } from '../mock-retailer/server.ts';
import type { ShopCatalog } from '../mock-retailer/commerce.ts';
import type { SourceItem } from '../../packages/contracts/catalog.ts';

// A registered shop's own product database, read two ways: ShowMeOut imports its catalog through this feed (same paged snapshot
// format as the retailer's), and the commerce engine prices that shop's cart lines from the same table, so the price a shopper
// pays is the shop's own.
export const SHOP_SCHEMA = `CREATE TABLE IF NOT EXISTS snapshots(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),revision bigint NOT NULL UNIQUE,items jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now())`;
export function shopFeedServer(pool: Pool, token: string) {
  if (token.length < 32) throw new Error('A shop feed token must have at least 32 characters');
  const app = Fastify({ logger: false, bodyLimit: 4096, requestTimeout: 10000, trustProxy: false });
  app.addHook('onRequest', async (request, reply) => {
    const value = Buffer.from(request.headers.authorization ?? ''); const expected = Buffer.from(`Bearer ${token}`);
    if (value.length !== expected.length || !timingSafeEqual(value, expected)) return reply.code(401).send({ error: 'unauthorized' });
  });
  registerCatalogFeed(app, pool);
  return app;
}
// The commerce engine's view of the same database: the latest snapshot's rows.
export function shopCatalog(pool: Pool, name: string): ShopCatalog {
  return { name, items: async () => (await pool.query('SELECT items FROM snapshots ORDER BY revision DESC LIMIT 1')).rows[0]?.items as SourceItem[] | undefined };
}
// Writes the shop's rows as a new snapshot revision when they changed (a saved database keeps its data between starts).
export async function seedShop(pool: Pool, items: (revision: number) => SourceItem[]) {
  await pool.query(SHOP_SCHEMA);
  const latest = (await pool.query('SELECT revision::int AS revision FROM snapshots ORDER BY revision DESC LIMIT 1')).rows[0] as { revision: number } | undefined;
  // Compared by the database: jsonb does not keep the order in which the fields were written.
  if (latest && (await pool.query('SELECT items=$2::jsonb AS same FROM snapshots WHERE revision=$1', [latest.revision, JSON.stringify(items(latest.revision))])).rows[0].same) return latest.revision;
  const revision = (latest?.revision ?? 0) + 1;
  await pool.query('INSERT INTO snapshots(revision,items) VALUES($1,$2)', [revision, JSON.stringify(items(revision))]);
  return revision;
}
