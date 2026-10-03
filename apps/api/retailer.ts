import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
import { SourcePageSchema } from '../../packages/contracts/catalog.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import type { CompleteSnapshot } from './catalog.ts';
import { RetailerOperationSchema, RetailerOutcomeSchema } from '../../packages/contracts/commerce.ts';
import type { RetailerCommerce } from './operations.ts';

const blocked = new BlockList();
for (const [address, prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.168.0.0',16],['198.18.0.0',15],['224.0.0.0',4],['240.0.0.0',4]] as const) blocked.addSubnet(address,prefix,'ipv4');
for (const [address, prefix] of [['::',128],['::1',128],['::ffff:0:0',96],['fc00::',7],['fe80::',10],['ff00::',8]] as const) blocked.addSubnet(address,prefix,'ipv6');

async function requestJson(url: URL, token: string, allowLocal = false, method: 'GET' | 'POST' = 'GET', body?: unknown) {
  if (url.username || url.password || url.hash || !['https:', 'http:'].includes(url.protocol)) throw new AppError('unsafe_source_url');
  const local = allowLocal && url.hostname === '127.0.0.1';
  if (!local && url.protocol !== 'https:') throw new AppError('https_required');
  const addresses = isIP(url.hostname) ? [{ address: url.hostname, family: isIP(url.hostname) }] : await lookup(url.hostname, { all: true });
  if (!addresses.length || (!local && addresses.some(item => blocked.check(item.address, item.family === 4 ? 'ipv4' : 'ipv6')))) throw new AppError('private_source_address');
  const selected = addresses[0]!;
  const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
      method, family: selected.family,
      lookup: (_hostname, _options, callback) => callback(null, selected.address, selected.family),
      headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'accept-encoding': 'identity',
        ...(payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {}) },
      signal: AbortSignal.timeout(5000),
    }, response => {
      if (!response.statusCode || response.statusCode < 200 || response.statusCode > 599 || !response.headers['content-type']?.startsWith('application/json') || response.headers['content-encoding']) {
        response.resume(); reject(new AppError('source_response_rejected', 502)); return;
      }
      let size = 0; const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 1024 * 1024) request.destroy(new AppError('source_payload_limit', 502));
        else chunks.push(chunk);
      });
      response.on('end', () => { try { resolve({ status: response.statusCode, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); } catch { reject(new AppError('invalid_source_json', 502)); } });
      response.on('error', reject);
    });
    request.on('error', reject); request.end(payload);
  });
}

export async function readJson(url: URL, token: string, allowLocal = false): Promise<unknown> {
  const response = await requestJson(url, token, allowLocal) as { status: number; body: unknown };
  if (response.status !== 200) throw new AppError('source_response_rejected', 502);
  return response.body;
}

export function retailerOperations(origin: string, token: string, allowLocal = false): RetailerCommerce {
  const endpoint = new URL(origin);
  if (endpoint.pathname !== '/' || endpoint.search || endpoint.hash) throw new AppError('invalid_source_origin');
  return {
    guarantee: 'durable_idempotency',
    execute: async operation => {
      const response = await requestJson(new URL('/commerce/operations', endpoint), token, allowLocal, 'POST', RetailerOperationSchema.parse(operation)) as { status: number; body: unknown };
      if (response.status !== 200) throw new AppError('retailer_response_rejected', 502);
      return RetailerOutcomeSchema.parse(response.body);
    },
    lookup: async (operationId, ownerKey) => {
      const url = new URL(`/commerce/operations/${encodeURIComponent(operationId)}`, endpoint); url.searchParams.set('ownerKey', ownerKey);
      const response = await requestJson(url, token, allowLocal) as { status: number; body: unknown };
      if (response.status === 404) return null;
      if (response.status !== 200) throw new AppError('retailer_response_rejected', 502);
      return RetailerOutcomeSchema.parse(response.body);
    },
    getCart: async (id, ownerKey) => {
      const url = new URL(`/commerce/carts/${encodeURIComponent(id)}`, endpoint); url.searchParams.set('ownerKey', ownerKey);
      const response = await requestJson(url, token, allowLocal) as { status: number; body: unknown };
      if (response.status !== 200 || !response.body || typeof response.body !== 'object') throw new AppError('retailer_response_rejected', 502);
      return response.body as Record<string, unknown>;
    },
    getCheckout: async (id, ownerKey) => {
      const url = new URL(`/commerce/checkouts/${encodeURIComponent(id)}`, endpoint); url.searchParams.set('ownerKey', ownerKey);
      const response = await requestJson(url, token, allowLocal) as { status: number; body: unknown };
      if (response.status !== 200 || !response.body || typeof response.body !== 'object') throw new AppError('retailer_response_rejected', 502);
      return response.body as Record<string, unknown>;
    },
    getOrder: async (id, ownerKey) => {
      const url = new URL(`/commerce/orders/${encodeURIComponent(id)}`, endpoint); url.searchParams.set('ownerKey', ownerKey);
      const response = await requestJson(url, token, allowLocal) as { status: number; body: unknown };
      if (response.status !== 200 || !response.body || typeof response.body !== 'object') throw new AppError('retailer_response_rejected', 502);
      return response.body as Record<string, unknown>;
    },
  };
}

export async function fetchSnapshot(origin: string, token: string, allowLocal = false): Promise<CompleteSnapshot> {
  const base = new URL(origin);
  if (base.pathname !== '/' || base.search) throw new AppError('invalid_source_origin');
  const items: unknown[] = []; const visited = new Set<string>();
  let cursor: string | null = null; let snapshotId: string | undefined; let revision: number | undefined; let total: number | undefined;
  for (let pageNumber = 0; pageNumber < 100; pageNumber++) {
    const url = new URL('/catalog/snapshot', base);
    if (cursor) url.searchParams.set('cursor', cursor);
    const page = SourcePageSchema.parse(await readJson(url, token, allowLocal));
    snapshotId ??= page.snapshot_id; revision ??= page.revision; total ??= page.total;
    if (page.snapshot_id !== snapshotId || page.revision !== revision || page.total !== total) throw new AppError('snapshot_changed', 409);
    items.push(...page.items);
    if (items.length > total) throw new AppError('source_count_mismatch', 409);
    if (page.complete) {
      if (items.length !== total) throw new AppError('incomplete_snapshot', 409);
      return { source: 'retailer-rest-v1', mode: 'full_snapshot', items, revision, total, complete: true };
    }
    cursor = page.next_cursor;
    if (!cursor || visited.has(cursor)) throw new AppError('cursor_loop', 409);
    visited.add(cursor);
  }
  throw new AppError('source_page_limit', 502);
}
