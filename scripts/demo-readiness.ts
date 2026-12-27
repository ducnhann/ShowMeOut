import type { Pool } from 'pg';
import { scoped } from '../apps/api/db.ts';
import { channelPolicy, setChannelPolicy } from '../apps/api/retailer-settings.ts';
import { VISIBLE_OFFER } from '../apps/api/platform-admin.ts';
import { catalogCall, categoriesCall, type ClientTransport } from '../apps/demo-client/ucp.ts';
import { demoStores } from '../packages/contracts/demo-stores.ts';
import type { Scope } from '../packages/contracts/catalog.ts';

// Only the bundled catalog opts in. A dedicated retailer or an empty tenant keeps its own policy.
export function seededDemoChannels(env: NodeJS.ProcessEnv, combined: boolean) {
  const seeded = env.APP_ENVIRONMENT === 'demo' && env.LIVE_EMPTY_CATALOG !== '1' &&
    !env.CATALOG_SOURCE_ORIGIN?.trim() && !env.CATALOG_SOURCE_TOKEN?.trim();
  return {
    web_agent: seeded && combined && env.UCP_COMMERCE_DEMO === 'enabled',
    claude: seeded && env.MCP_COMMERCE_DEMO === 'enabled',
  };
}

export async function enableDemoChannels(pool: Pool, scope: Scope, requested: { web_agent: boolean; claude: boolean }) {
  if (scope.environment !== 'demo') throw new Error('Channel bootstrap requires a demo tenant');
  const { revision, channels } = await channelPolicy(pool, scope);
  const next = { web_agent: channels.web_agent || requested.web_agent, claude: channels.claude || requested.claude };
  if (next.web_agent !== channels.web_agent || next.claude !== channels.claude) {
    await setChannelPolicy(pool, scope, { expectedRevision: revision, channels: next }, 'local-demo-bootstrap');
  }
}

// Keep subsequent /ready checks local. A shop import alone must not mask missing mock data.
export async function demoCatalogAvailable(pool: Pool, scope: Scope) {
  return scoped(pool, scope, async db => (await db.query(`SELECT 1 FROM variants
    WHERE tombstone_revision IS NULL AND (NOT starts_with(source_id,'shop:') OR split_part(source_id,':',2)=ANY($1::text[]))
    AND descriptive_expires_at > now() AND commercial_expires_at > now()
    AND EXISTS (SELECT 1 FROM retailer_settings WHERE web_agent)
    AND ${VISIBLE_OFFER} LIMIT 1`, [demoStores.map(store => store.code)])).rowCount === 1);
}

// Exercise the same negotiated HTTPS paths as chat without spending a model turn.
export async function probeDemoCatalog(config: ClientTransport & {businessProfileUrl: string; platformProfileUrl: string}) {
  const { total, categories } = await categoriesCall(config);
  if (!total || !categories.length) throw new Error('No visible demo categories');
  const { result } = await catalogCall(config, 'search', {
    query: '', filters: { categories: categories.slice(0, 6).map(c => c.name) }, pagination: { limit: 1 }
  });
  if (!Array.isArray(result.products) || !result.products.length) throw new Error('Web Agent search returned no visible offers');
  return total;
}
