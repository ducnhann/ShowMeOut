import { randomUUID } from 'node:crypto';
import { ucpValidator } from '../../packages/contracts/ucp/validate.ts';
import { fetchUcpProfile, requestUcpJson } from '../../packages/contracts/ucp/remote.ts';
import { commerceCapabilities } from '../../packages/contracts/ucp/commerce.ts';
import { CatalogCategoriesSchema } from '../../packages/contracts/catalog-categories.ts';

export type ClientTransport = { transport?: typeof requestUcpJson; loadProfile?: typeof fetchUcpProfile };
const version = '2026-08-25';
const shopping = 'dev.ucp.shopping';
const search = 'dev.ucp.shopping.catalog.search';
const lookup = 'dev.ucp.shopping.catalog.lookup';
const schemaRoot = 'https://ucp.dev/2026-08-25/schemas/shopping/';
type Business = { ucp: { version: string; services: Record<string, { version: string; transport: string; endpoint?: string }[]>;
  capabilities?: Record<string, { version: string }[]> } };

export function platformProfile(commerce = false) {
  return { ucp: { version, services: { [shopping]: [{ version, transport: 'rest',
    spec: 'https://ucp.dev/2026-08-25/specification/overview',
    schema: 'https://ucp.dev/2026-08-25/services/shopping/rest.openapi.json' }] },
    capabilities: {
      [search]: [{ version, spec: 'https://ucp.dev/2026-08-25/specification/shopping/catalog/search', schema: `${schemaRoot}catalog_search.json` }],
      [lookup]: [{ version, spec: 'https://ucp.dev/2026-08-25/specification/shopping/catalog/lookup', schema: `${schemaRoot}catalog_lookup.json` }],
      ...(commerce ? Object.fromEntries(commerceCapabilities.map(name => [name, [{ version,
        spec: `https://ucp.dev/2026-08-25/specification/shopping/${name.split('.').at(-1)}`,
        schema: `${schemaRoot}${name.split('.').at(-1)}.json` }]])) : {}),
    }, payment_handlers: {} } };
}
export function negotiate(profile: Business, profileUrl: string) {
  const profileOrigin = new URL(profileUrl).origin;
  const endpoint = profile.ucp.services[shopping]?.find(entry => entry.version === version && entry.transport === 'rest')?.endpoint;
  if (profile.ucp.version !== version || !endpoint || new URL(endpoint).origin !== profileOrigin ||
    new URL(endpoint).pathname !== '/ucp' || new URL(endpoint).search || new URL(endpoint).hash ||
    ![search, lookup].every(name => profile.ucp.capabilities?.[name]?.some(entry => entry.version === version))) {
    throw new Error('ucp_negotiation_failed');
  }
  return endpoint;
}
// The business profile says where and how to call; it hardly ever changes, while one cart action needs it several times. An app keeps
// it for a minute, so an action costs its own requests and not a profile download before each of them.
const PROFILE_TTL = 60000;
const profiles = new WeakMap<object, { url: string; at: number; value: Promise<unknown> }>();
export function businessProfile(config: { businessProfileUrl: string } & ClientTransport): Promise<unknown> {
  const kept = profiles.get(config);
  if (kept && kept.url === config.businessProfileUrl && Date.now() - kept.at < PROFILE_TTL) return kept.value;
  const entry = { url: config.businessProfileUrl, at: Date.now(), value: (config.loadProfile ?? fetchUcpProfile)(config.businessProfileUrl, 'business') };
  profiles.set(config, entry);
  // A failed read is never kept: the next request asks again.
  entry.value.catch(() => { if (profiles.get(config) === entry) profiles.delete(config); });
  return entry.value;
}
export async function validateCatalogResponse(path: 'search' | 'lookup' | 'product', payload: unknown) {
  const schema = path === 'search' ? 'catalog_search.json#/$defs/search_response' :
    `catalog_lookup.json#/$defs/${path === 'lookup' ? 'lookup_response' : 'get_product_response'}`;
  const validate = (await ucpValidator()).getSchema(`https://ucp.dev/schemas/shopping/${schema}`)!;
  if (!validate(payload)) throw new Error('ucp_invalid_response');
  return payload as Record<string, unknown>;
}
export async function catalogCall(config: { businessProfileUrl: string; platformProfileUrl: string } & ClientTransport,
  path: 'search' | 'lookup' | 'product', body: unknown) {
  const profile = await businessProfile(config) as Business;
  const endpoint = negotiate(profile, config.businessProfileUrl);
  const capability = path === 'search' ? search : lookup;
  const requestId = randomUUID();
  const url = `${endpoint}/catalog/${path}`;
  const response = await (config.transport ?? requestUcpJson)(url, 'POST', { 'ucp-agent': `profile="${config.platformProfileUrl}"`, 'request-id': requestId }, body, 262144);
  const payload = response.body;
  if (response.status !== 200 || !payload || typeof payload !== 'object' ||
    !('ucp' in payload) || !payload.ucp || typeof payload.ucp !== 'object' ||
    !('status' in payload.ucp) || payload.ucp.status !== 'success') {
    throw new Error(`ucp_request_failed:${response.status}:${JSON.stringify(payload).slice(0, 500)}`);
  }
  return { profile, negotiated: [search, lookup], result: await validateCatalogResponse(path, payload),
    trace: { requestId, method: 'POST', path: `/catalog/${path}`, headers: { 'UCP-Agent': `profile="${config.platformProfileUrl}"`, 'Request-Id': requestId },
      request: body, status: response.status, response: payload, capability } };
}
// The categories the business's catalog really has (ShowMeOut taxonomy): a ShowMeOut extension next to the negotiated UCP endpoint.
export async function categoriesCall(config: { businessProfileUrl: string; platformProfileUrl: string } & ClientTransport) {
  const profile = await businessProfile(config) as Business;
  const endpoint = negotiate(profile, config.businessProfileUrl);
  const response = await (config.transport ?? requestUcpJson)(`${endpoint}/categories`, 'GET',
    { 'ucp-agent': `profile="${config.platformProfileUrl}"`, 'request-id': randomUUID() }, undefined, 65536);
  if (response.status !== 200) throw new Error(`categories_failed:${response.status}`);
  return CatalogCategoriesSchema.parse(response.body);
}

// Only translate known catalog notices. Never render free-form service text in the page.
export function catalogUnavailable(response: Record<string, unknown>) {
  if (!Array.isArray(response.products) || response.products.length || !Array.isArray(response.messages)) return;
  for (const message of response.messages) {
    if (typeof message?.content !== 'string') continue;
    if (message.content.startsWith('channel_disabled:')) return 'I can’t access the catalog right now. Please try again later.';
    if (message.content.startsWith('catalog_snapshot_stale:')) return 'Current prices are unavailable. Please try again in a few minutes.';
  }
}
