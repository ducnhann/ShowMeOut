import type { Pool } from 'pg';
import { scoped } from '../apps/api/db.ts';
import { channelPolicy, setChannelPolicy } from '../apps/api/retailer-settings.ts';
import { VISIBLE_OFFER } from '../apps/api/platform-admin.ts';
import { catalogCall, categoriesCall, type ClientTransport } from '../apps/demo-client/ucp.ts';
import type { Scope } from '../packages/contracts/catalog.ts';

// Only the combined launcher with the built-in demo feed opts in. The empty
// onboarding tenant and a dedicated retailer source retain their own policy.
export function isSeededDemo(env: NodeJS.ProcessEnv) {
  return env.APP_ENVIRONMENT === 'demo' && env.UCP_COMMERCE_DEMO === 'enabled' &&
    env.LIVE_EMPTY_CATALOG !== '1' && !env.CATALOG_SOURCE_ORIGIN?.trim() && !env.CATALOG_SOURCE_TOKEN?.trim();
}

export async function enableDemoWebAgent(pool: Pool, scope: Scope) {
  if (scope.environment !== 'demo') throw new Error('Web Agent bootstrap requires a demo tenant');
  const { revision, channels } = await channelPolicy(pool, scope);
  if (!channels.web_agent) {
    await setChannelPolicy(pool, scope, { expectedRevision: revision, channels: { ...channels, web_agent: true } }, 'local-demo-bootstrap');
  }
}

// Keep subsequent /ready checks local. A shop import alone must not mask missing mock data.
export async function demoCatalogAvailable(pool: Pool, scope: Scope) {
  return scoped(pool, scope, async db => (await db.query(`SELECT 1 FROM variants
    WHERE tombstone_revision IS NULL AND NOT starts_with(source_id,'shop:')
    AND descriptive_expires_at > now() AND commercial_expires_at > now()
    AND EXISTS (SELECT 1 FROM retailer_settings WHERE web_agent)
    AND ${VISIBLE_OFFER} LIMIT 1`)).rowCount === 1);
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
