import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { commerceResponseValidator, requestSchema } from '../../packages/contracts/ucp/commerce.ts';
import { ucpValidator } from '../../packages/contracts/ucp/validate.ts';
import { fetchUcpProfile, requestUcpJson } from '../../packages/contracts/ucp/remote.ts';
import { negotiate, type ClientTransport } from './ucp.ts';
import { CommerceJournal, type JournalEntry } from './journal.ts';

type Transport = typeof requestUcpJson;
const credentials = (value: string): Record<string, string> => value.startsWith('Guest ') ? { 'x-shopping-session': value.slice(6) } : { authorization: `Bearer ${value}` };
export function responseRevision(value: { etag?: string }) {
  const tag = value.etag;
  if (!tag || !/^"[1-9][0-9]{0,15}"$/.test(tag)) return;
  const revision = Number(tag.slice(1,-1));
  return Number.isSafeInteger(revision) ? revision : undefined;
}
export async function readActiveCommerce(config: { businessProfileUrl: string; platformProfileUrl: string } & ClientTransport, accessToken: string) {
  const profile = await (config.loadProfile ?? fetchUcpProfile)(config.businessProfileUrl, 'business') as Parameters<typeof negotiate>[0];
  const endpoint = negotiate(profile, config.businessProfileUrl);
  const response = await (config.transport ?? requestUcpJson)(`${endpoint}/active-cart`, 'GET', { ...credentials(accessToken),
    'ucp-agent': `profile="${config.platformProfileUrl}"`, 'request-id': randomUUID() }, undefined, 262144);
  if (response.status !== 200 || !response.body || typeof response.body !== 'object' || !('cart' in response.body)) throw new Error('ucp_active_cart_read_failed');
  const cart = (response.body as {cart:unknown}).cart;
  if (cart !== null) await validateCommerceResponse('cart', cart);
  return { cart, ...(response.etag ? { etag: response.etag } : {}) };
}
export async function bootstrapGuest(config: { businessProfileUrl: string; platformProfileUrl: string } & ClientTransport, value: string) {
  if (!value.startsWith('Guest ')) return;
  const profile = await (config.loadProfile ?? fetchUcpProfile)(config.businessProfileUrl, 'business') as Parameters<typeof negotiate>[0];
  const endpoint = negotiate(profile, config.businessProfileUrl);
  const response = await (config.transport ?? requestUcpJson)(`${endpoint}/shopping-sessions`, 'POST', { ...credentials(value), 'ucp-agent': `profile="${config.platformProfileUrl}"` }, {}, 4096);
  if (response.status !== 200) throw new Error(`shopping_session_bootstrap_failed:${response.status}`);
}
export async function validateCommerceResponse(kind: 'cart' | 'checkout', body: unknown, discount = true) {
  const validate = commerceResponseValidator(await ucpValidator(), kind, discount);
  if (!validate(body)) throw new Error('ucp_invalid_commerce_response');
}
export function redactExchange(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactExchange);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key,
    /authorization|access_token|id_token|secret|cookie|shopping.?session/i.test(key) ? '<redacted>' : /^continue_?url$/i.test(key) && typeof entry === 'string'
      ? entry.split('?')[0] : redactExchange(entry)]));
  return value;
}
export async function dispatchCommerce(journal: CommerceJournal, entry: JournalEntry, platformProfileUrl: string, accessToken: string,
  transport: Transport = requestUcpJson) {
  if (entry.response) return entry.response;
  if (Date.now() - entry.created > 24 * 3600000) throw new Error('retry_window_expired_read_resource_or_contact_operator');
  const response = await transport(`${entry.endpoint}${entry.path}`, entry.method, {
    ...credentials(accessToken), 'ucp-agent': `profile="${platformProfileUrl}"`, 'request-id': randomUUID(), 'idempotency-key': entry.key,
    ...(entry.expectedRevision === undefined ? {} : { 'if-match': `"${entry.expectedRevision}"` }),
  }, entry.body, 262144);
  if (response.status >= 200 && response.status < 300) {
    await validateCommerceResponse(entry.path.startsWith('/carts') ? 'cart' : 'checkout', response.body);
    journal.finish(entry.owner, entry.key, response);
  } else {
    // Network/5xx, auth expiry and in-flight slot conflicts retain the original request for recovery.
    const messages = (response.body as { messages?: { code?: string }[] })?.messages;
    const capability = entry.path.startsWith('/carts') ? 'dev.ucp.shopping.cart' : 'dev.ucp.shopping.checkout';
    // Only the server's complete no-dispatch denial makes a forbidden response certain.
    const channelRejected = response.status === 403 && z.object({
      ucp: z.object({ version: z.literal('2026-08-25'), status: z.literal('error'),
        capabilities: z.object({ [capability]: z.tuple([z.object({version:z.literal('2026-08-25')}).strict()]) }).strict() }).strict(),
      messages: z.tuple([z.object({type:z.literal('error'),code:z.literal('channel_disabled'),content:z.literal('channel_disabled'),severity:z.literal('unrecoverable')}).strict()]),
    }).strict().safeParse(response.body).success;
    const pending = response.status >= 500 || [401,429].includes(response.status) || response.status === 403 && !channelRejected || messages?.some(message => message.code === 'operation_slot_conflict');
    if (!pending) journal.finish(entry.owner, entry.key, response);
  }
  return response;
}
export async function prepareCommerce(journal: CommerceJournal, config: { businessProfileUrl: string } & ClientTransport, owner: string,
  key: string, method: 'POST' | 'PUT', path: string, body: unknown, expectedRevision?: number, actionInput?: unknown) {
  if (!/^\/(carts|checkout-sessions)(\/[0-9a-f-]{36}(\/(cancel|complete))?)?$/.test(path)) throw new Error('invalid_commerce_path');
  const existing = journal.get(owner, key);
  if (existing) return journal.prepare({ key, owner, endpoint: existing.endpoint, method, path, body, expectedRevision, actionInput });
  const profile = await (config.loadProfile ?? fetchUcpProfile)(config.businessProfileUrl, 'business') as Parameters<typeof negotiate>[0];
  const endpoint = negotiate(profile, config.businessProfileUrl);
  const kind = path.startsWith('/carts') ? 'cart' : 'checkout';
  if (![`dev.ucp.shopping.${kind}`, 'dev.ucp.shopping.discount'].every(name => profile.ucp.capabilities?.[name]?.some(entry => entry.version === '2026-08-25')))
    throw new Error('ucp_commerce_not_negotiated');
  if (!path.endsWith('/cancel')) {
    const action = path.endsWith('/complete') ? 'complete' : method === 'PUT' ? 'update' : 'create';
    const ajv = await ucpValidator();
    if (!ajv.compile(requestSchema(ajv, kind, action, true))(body)) throw new Error('invalid_commerce_request');
  }
  return journal.prepare({ key, owner, endpoint, method, path, body, expectedRevision, actionInput });
}
export async function readCommerce(config: { businessProfileUrl: string; platformProfileUrl: string } & ClientTransport, accessToken: string, kind: 'cart' | 'checkout', id: string) {
  const profile = await (config.loadProfile ?? fetchUcpProfile)(config.businessProfileUrl, 'business') as Parameters<typeof negotiate>[0];
  const endpoint = negotiate(profile, config.businessProfileUrl);
  const path = `/${kind === 'cart' ? 'carts' : 'checkout-sessions'}/${id}`;
  const response = await (config.transport ?? requestUcpJson)(`${endpoint}${path}`, 'GET', { ...credentials(accessToken),
    'ucp-agent': `profile="${config.platformProfileUrl}"`, 'request-id': randomUUID() }, undefined, 262144);
  if (response.status !== 200) throw new Error(`ucp_commerce_read_failed:${response.status}`);
  await validateCommerceResponse(kind, response.body);
  return response;
}
