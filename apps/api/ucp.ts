import {AppError} from '../../packages/contracts/errors.ts';
import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { normalizeSearch, searchableText, type Scope } from '../../packages/contracts/catalog.ts';
import { matchesSearch, mergeBounds, parseCatalogQuery } from '../../packages/contracts/search.ts';
import { photoNameOf } from '../../packages/contracts/retailer-fixture.ts';
import { ucpValidator } from '../../packages/contracts/ucp/validate.ts';
import { currentGeneration, listCatalogItems } from './catalog.ts';
import { commerceCapabilities } from '../../packages/contracts/ucp/commerce.ts';

const version = '2026-08-25';
const shopping = 'dev.ucp.shopping';
const search = 'dev.ucp.shopping.catalog.search';
const lookup = 'dev.ucp.shopping.catalog.lookup';
const schemaRoot = 'https://ucp.dev/2026-08-25/schemas/shopping/';
type Item = Awaited<ReturnType<typeof listCatalogItems>>[number];
type Profile = { ucp: { version: string; services: Record<string, { version: string; transport: string; endpoint?: string }[]>; capabilities?: Record<string, { version: string }[]> } };
export type UcpConfig = {
  platformProfileUrl: string;
  platformProfile: unknown;
};

export function businessProfile(origin: string, commerce = false) {
  return { ucp: { version,
    services: { [shopping]: [{ version, transport: 'rest', endpoint: `${origin}/ucp` }] },
    capabilities: {
      [search]: [{ version, spec: 'https://ucp.dev/2026-08-25/specification/shopping/catalog/search', schema: `${schemaRoot}catalog_search.json` }],
      [lookup]: [{ version, spec: 'https://ucp.dev/2026-08-25/specification/shopping/catalog/lookup', schema: `${schemaRoot}catalog_lookup.json` }],
      ...(commerce ? Object.fromEntries(commerceCapabilities.map(name => [name, [{ version,
        spec: `https://ucp.dev/2026-08-25/specification/shopping/${name.split('.').at(-1)}`,
        schema: `${schemaRoot}${name.split('.').at(-1)}.json`, ...(name.endsWith('.discount') ? { extends: ['dev.ucp.shopping.cart','dev.ucp.shopping.checkout'] } : {}) }]])) : {}),
    }, payment_handlers: {} } };
}
function metadata(capability: string, status: 'success' | 'error' = 'success') {
  return { version, status, capabilities: { [capability]: [{ version }] } };
}
function error(capability: string, code: string, content: string, status = 400) {
  return { status, body: { ucp: metadata(capability, 'error'), messages: [{ type: 'error', code, content, severity: 'unrecoverable' }] } };
}
function variant(item: Item, inputs?: { id: string; match: string }[]) {
  return { id: item.id, sku: item.retailerVariantId, title: item.title, description: { plain: item.title },
    price: { amount: item.priceMinor, currency: item.currency }, ...(item.retailerUrl ? { url: item.retailerUrl } : {}),
    availability: { available: item.availability === 'in_stock', status: item.availability },
    ...(item.options ? { options: Object.entries(item.options).map(([name, label]) => ({ name, label })) } : {}),
    ...(item.seller ? { seller: { name: item.seller.name } } : {}),
    metadata: { showmeout: { snapshotFresh: item.snapshotFresh, observedAt: item.observedAt, commercialExpiresAt: item.commercialExpiresAt,
      ...(item.rating?{rating:item.rating}:{}),
      ...(item.category ? { category: item.category } : {}), ...(item.attributes ? { attributes: item.attributes } : {}), ...(item.seller ? { sellerId: item.seller.id } : {}),
      // This shop sells on its own website: the offer cannot go in a cart here, and shopPage is where the buyer goes instead.
      ...(item.buyAtShop ? { buyAtShop: true, ...(item.shopPage ? { shopPage: item.shopPage } : {}) } : {}), ...(item.saleBlocked ? { saleBlocked: item.saleBlocked } : {}),
      // The name of a real photograph both ends of the demo ship, so a client can show it from its own origin.
      ...(photoNameOf(String(item.imageUrl ?? '')) ? { photo: photoNameOf(String(item.imageUrl))! } : {}),
      ...(item.delivery ? { delivery: item.delivery } : {}) } },
    media: [{ type: 'image', url: item.imageUrl, alt_text: item.title }], ...(inputs ? { inputs } : {}) };
}
function product(items: Item[], inputs?: Map<string, { id: string; match: string }[]>) {
  const prices = items.map(item => item.priceMinor as number);
  const first = items[0]!;
  return { id: first.productId, title: first.productTitle ?? first.title,
    description: { plain: first.attributes?.description ?? first.productTitle ?? first.title }, ...(first.retailerUrl ? { url: first.retailerUrl } : {}),
    price_range: { min: { amount: Math.min(...prices), currency: first.currency }, max: { amount: Math.max(...prices), currency: first.currency } },
    media: [{ type: 'image', url: first.imageUrl, alt_text: first.title }],
    // The system category every shop is mapped to (UCP search_filters.categories matches this value), the Google Product Taxonomy
    // node it is anchored to, the specific kind under it ("sandals" under "shoes"), and the shop's own word when it differs.
    ...(first.category || first.sourceCategory ? { categories: [
      ...(first.category ? [{ value: String(first.category), taxonomy: 'showmeout' }] : []),
      ...(first.googleCategory ? [{ value: String(first.googleCategory.id), taxonomy: 'google_product_category' }] : []),
      ...(first.attributes ? [{ value: first.attributes.type, taxonomy: 'showmeout_type' }] : []),
      ...new Set(items.map(item => item.sourceCategory).filter((word): word is string => Boolean(word)))].map(word => typeof word === 'string' ? { value: word, taxonomy: 'merchant' } : word) } : {}),
    // Occasions, season and audience as plain tags (UCP's own field for categorising and searching), and the full facts beside them.
    ...(first.attributes ? { tags: [...first.attributes.occasions, `season:${first.attributes.season}`, `for:${first.attributes.audience}`],
      metadata: { showmeout: { attributes: first.attributes } } } : {}),
    variants: items.map(item => variant(item, inputs?.get(item.id))) };
}
function groups(items: Item[]) {
  const byProduct = new Map<string, Item[]>();
  for (const item of items) {
    if (!item.snapshotFresh || item.priceMinor === null) continue;
    const group = byProduct.get(item.productId) ?? [];
    group.push(item); byProduct.set(item.productId, group);
  }
  return [...byProduct.values()].sort((a, b) => a[0]!.productId.localeCompare(b[0]!.productId));
}
function isRecord(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }

export function registerUcp(app: FastifyInstance, pool: Pool, scope: Scope, origin: string, config: UcpConfig, commerce = false) {
  const profile = businessProfile(origin, commerce);
  const validators = ucpValidator();
  app.get('/.well-known/ucp', async () => profile);
  for (const [path, capability, requestName, responseName] of [
    ['search', search, 'https://ucp.dev/schemas/shopping/catalog_search.json#/$defs/search_request', 'https://ucp.dev/schemas/shopping/catalog_search.json#/$defs/search_response'],
    ['lookup', lookup, 'https://ucp.dev/schemas/shopping/catalog_lookup.json#/$defs/lookup_request', 'https://ucp.dev/schemas/shopping/catalog_lookup.json#/$defs/lookup_response'],
    ['product', lookup, 'https://ucp.dev/schemas/shopping/catalog_lookup.json#/$defs/get_product_request', 'https://ucp.dev/schemas/shopping/catalog_lookup.json#/$defs/get_product_response'],
  ] as const) {
    app.post(`/ucp/catalog/${path}`, async (request, reply) => {
      const ajv = await validators;
      const validProfile = ajv.getSchema('https://ucp.dev/schemas/ucp.json#/$defs/platform_schema')!;
      if (!isRecord(config.platformProfile) || !validProfile(config.platformProfile.ucp)) throw new Error('Invalid configured UCP platform profile');
      const platform = config.platformProfile as Profile;
      const agent = request.headers['ucp-agent'];
      if (agent !== `profile="${config.platformProfileUrl}"` || platform.ucp.version !== version ||
        !platform.ucp.capabilities?.[capability]?.some(entry => entry.version === version) ||
        !platform.ucp.services[shopping]?.some(entry => entry.version === version && entry.transport === 'rest')) {
        const denied = error(capability, 'unsupported_platform', 'UCP platform profile or version is not supported');
        return reply.code(denied.status).send(denied.body);
      }
      if (typeof request.headers['request-id'] !== 'string' || !request.headers['request-id'] || request.headers['request-id'].length > 128) {
        const denied = error(capability, 'invalid_request', 'Request-Id is required');
        return reply.code(denied.status).send(denied.body);
      }
      const validateRequest = ajv.getSchema(requestName)!;
      if (!validateRequest(request.body)) {
        const denied = error(capability, 'invalid_request', 'Catalog request does not match the negotiated schema');
        return reply.code(denied.status).send(denied.body);
      }
      const body = request.body as Record<string, unknown>;
      const filters = isRecord(body.filters) ? body.filters : {};
      // Search takes price and category filters; lookups take price only (a category cannot narrow an id).
      if (Object.keys(filters).some(key => key !== 'price' && !(key === 'categories' && path === 'search'))) {
        const denied = error(capability, 'unsupported_filter', path === 'search' ? 'Only price and category filters are supported by this catalog' : 'Only price filters are supported by this catalog');
        return reply.code(denied.status).send(denied.body);
      }
      // Categories are the retailer's own words ("tops", "shoes"), matched whole and case-insensitively; any listed category matches.
      const categoryList = filters.categories === undefined ? [] : filters.categories;
      if (!Array.isArray(categoryList) || categoryList.length > 10 || categoryList.some(value => typeof value !== 'string' || !value.trim() || value.length > 40)) {
        const denied = error(capability, 'invalid_request', 'categories must be up to 10 names of at most 40 characters');
        return reply.code(denied.status).send(denied.body);
      }
      const categories = new Set((categoryList as string[]).map(value => value.trim().toLowerCase()));
      const price = isRecord(filters.price) ? filters.price : {};
      if (Object.keys(price).length && (!isRecord(body.context) || body.context.currency !== 'VND')) {
        const denied = error(capability, 'unsupported_currency', 'Price filters require VND context');
        return reply.code(denied.status).send(denied.body);
      }
      const matchesPrice = (item: Item) =>
        (price.min === undefined || (item.priceMinor as number) >= Number(price.min)) &&
        (price.max === undefined || (item.priceMinor as number) <= Number(price.max));
      let disabled=false;let items:Item[];
      try { items=await listCatalogItems(pool, scope, 'web_agent'); }
      catch(error){if(path!=='search'||!(error instanceof AppError)||error.code!=='channel_disabled')throw error;disabled=true;items=[];}
      const all = groups(items);
      // Offers whose price snapshot has expired are not offered for sale, so they are left out. When that empties the whole
      // catalogue the client would otherwise see a successful read with nothing in it; say what happened instead.
      const staleOnly = items.length > 0 && all.length === 0;
      let result: Record<string, unknown>;
      if (path === 'search') {
        const query = typeof body.query === 'string' ? body.query : '';
        if ((!normalizeSearch(query) && !Object.keys(filters).length) || query.length > 200) {
          const denied = error(capability, 'invalid_request', 'A query or supported filter is required');
          return reply.code(denied.status).send(denied.body);
        }
        const page = isRecord(body.pagination) ? body.pagination : {};
        const limit = page.limit === undefined ? 10 : Number(page.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
          const denied = error(capability, 'invalid_request', 'Page limit must be between 1 and 50');
          return reply.code(denied.status).send(denied.body);
        }
        // A price typed into the query ("tee over 200k") is a bound too; it joins filters.price. Each product keeps only the
        // variants that match, so "black jeans" does not show the white ones.
        const parsed = parseCatalogQuery(query);
        const bounds = mergeBounds(parsed, { ...(price.min === undefined ? {} : { min: Number(price.min) }), ...(price.max === undefined ? {} : { max: Number(price.max) }) });
        const terms = parsed.terms;
        const matching = all.map(group => group.filter(item => matchesSearch(searchableText({ ...item, variantId: item.retailerVariantId }), terms) &&
          (!categories.size || categories.has(String(item.category ?? '').toLowerCase()) || categories.has(String(item.attributes?.type ?? '').toLowerCase())) &&
          (bounds.min === undefined || (item.priceMinor as number) >= bounds.min) &&
          (bounds.max === undefined || (item.priceMinor as number) <= bounds.max))).filter(group => group.length);
        const generation = await currentGeneration(pool, scope) ?? 0;
        const fingerprint = createHash('sha256').update(JSON.stringify({ query, filters })).digest('hex').slice(0, 16);
        let offset = 0;
        if (page.cursor !== undefined) {
          try {
            const decoded = JSON.parse(Buffer.from(String(page.cursor), 'base64url').toString());
            if (decoded.g !== generation || decoded.f !== fingerprint || !Number.isInteger(decoded.o) || decoded.o < 0 || decoded.o > matching.length) throw new Error();
            offset = decoded.o;
          } catch {
            const denied = error(capability, 'invalid_cursor', 'Search cursor is invalid or stale');
            return reply.code(denied.status).send(denied.body);
          }
        }
        const next = offset + limit;
        result = { ucp: metadata(capability),
          ...(disabled?{messages:[{type:'info',content:'channel_disabled: Retailer disabled UCP discovery. Products are hidden until this channel is enabled.'}]}
            :staleOnly?{messages:[{type:'info',content:'catalog_snapshot_stale: The shop’s price snapshot has expired, so no offer can be sold right now. Tell the shopper to try again in a few minutes; this is not an empty shop.'}]}:{}),
          products: matching.slice(offset, next).map(group => product(group)),
          pagination: { has_next_page: next < matching.length, total_count: matching.length,
            ...(next < matching.length ? { cursor: Buffer.from(JSON.stringify({ g: generation, f: fingerprint, o: next })).toString('base64url') } : {}) } };
      } else if (path === 'lookup') {
        const ids = body.ids as string[];
        if (ids.length > 50) {
          const denied = error(capability, 'request_too_large', 'At most 50 identifiers may be looked up');
          return reply.code(denied.status).send(denied.body);
        }
        const found = new Map<string, { items: Map<string, Item>; inputs: Map<string, { id: string; match: string }[]> }>();
        for (const id of new Set(ids)) {
          const group = all.find(rows => rows[0]!.productId === id || rows.some(row => row.id === id));
          if (group) {
            const selected = group.find(row => row.id === id) ?? group[0]!;
            if (!matchesPrice(selected)) continue;
            const entry = found.get(group[0]!.productId) ?? { items: new Map(), inputs: new Map() };
            entry.items.set(selected.id, selected);
            entry.inputs.set(selected.id, [...entry.inputs.get(selected.id) ?? [], { id, match: id === selected.id ? 'exact' : 'featured' }]);
            found.set(group[0]!.productId, entry);
          }
        }
        result = { ucp: metadata(capability), products: [...found.values()].map(entry => product([...entry.items.values()], entry.inputs)) };
      } else {
        const id = body.id as string;
        const group = all.find(rows => rows[0]!.productId === id || rows.some(row => row.id === id))?.filter(matchesPrice);
        if (!group?.length) {
          const denied = error(capability, 'not_found', 'Product not found', 200);
          return reply.code(denied.status).send(denied.body);
        }
        if (Array.isArray(body.selected) && body.selected.length) {
          const denied = error(capability, 'unsupported_selection', 'This catalog has no configurable options');
          return reply.code(denied.status).send(denied.body);
        }
        result = { ucp: metadata(capability), product: product([...group].sort((a, b) => Number(b.id === id) - Number(a.id === id))) };
      }
      const validateResponse = ajv.getSchema(responseName)!;
      if (!validateResponse(result)) throw new Error(`Invalid UCP catalog response: ${JSON.stringify(validateResponse.errors)}`);
      return result;
    });
  }
}
