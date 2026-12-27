import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { commerceResponseValidator, requestSchema } from '../../packages/contracts/ucp/commerce.ts';
import { ucpValidator } from '../../packages/contracts/ucp/validate.ts';
import { requestUcpJson, UcpHttpError, UcpProfileError } from '../../packages/contracts/ucp/remote.ts';
import { businessProfile, negotiate, type ClientTransport } from './ucp.ts';
import { CommerceJournal, type JournalEntry } from './journal.ts';

type Transport = typeof requestUcpJson;
export type CommerceReadFailure = { step: 'profile' | 'shopping_session' | 'active_cart' | 'checkout' | 'shopping_state';
  category: 'http_error' | 'invalid_response' | 'invalid_profile' | 'request_failed'; httpStatus?: number };
export class CommerceReadError extends Error {
  constructor(readonly failure: CommerceReadFailure) { super(); }
}
async function profile(config: { businessProfileUrl: string } & ClientTransport) {
  try {
    const value = await businessProfile(config) as Parameters<typeof negotiate>[0];
    return { endpoint: negotiate(value, config.businessProfileUrl) };
  } catch (error) {
    if (error instanceof CommerceReadError) throw error;
    if (error instanceof UcpProfileError) throw new CommerceReadError({ step: 'profile', category: error.category, ...(error.httpStatus ? { httpStatus: error.httpStatus } : {}) });
    if (error instanceof UcpHttpError) throw new CommerceReadError({ step: 'profile', category: 'http_error', httpStatus: error.httpStatus });
    throw new CommerceReadError({ step: 'profile', category: error instanceof Error && error.message === 'ucp_negotiation_failed' ? 'invalid_profile' : 'request_failed' });
  }
}
async function requestRead(config: { transport?: Transport }, address: string, method: 'GET' | 'POST', headers: Record<string, string>, body: unknown, limit: number,
  step: CommerceReadFailure['step']) {
  try { return await (config.transport ?? requestUcpJson)(address, method, headers, body, limit); }
  catch (error) {
    if (error instanceof UcpHttpError) throw new CommerceReadError({ step, category: 'http_error', httpStatus: error.httpStatus });
    throw new CommerceReadError({ step, category: 'request_failed' });
  }
}
const credentials = (value: string): Record<string, string> => value.startsWith('Guest ') ? { 'x-shopping-session': value.slice(6) } : { authorization: `Bearer ${value}` };
export function responseRevision(value: { etag?: string }) {
  const tag = value.etag;
  if (!tag || !/^"[1-9][0-9]{0,15}"$/.test(tag)) return;
  const revision = Number(tag.slice(1,-1));
  return Number.isSafeInteger(revision) ? revision : undefined;
}
export async function readActiveCommerce(config: { businessProfileUrl: string; platformProfileUrl: string } & ClientTransport, accessToken: string) {
  const { endpoint } = await profile(config);
  const response = await requestRead(config, `${endpoint}/active-cart`, 'GET', { ...credentials(accessToken),
    'ucp-agent': `profile="${config.platformProfileUrl}"`, 'request-id': randomUUID() }, undefined, 262144, 'active_cart');
  if (response.status !== 200) throw new CommerceReadError({ step: 'active_cart', category: 'http_error', httpStatus: response.status });
  if (!response.body || typeof response.body !== 'object' || !('cart' in response.body)) throw new CommerceReadError({ step: 'active_cart', category: 'invalid_response' });
  const cart = (response.body as {cart:unknown}).cart;
  if (cart !== null) try { await validateCommerceResponse('cart', cart); }
  catch { throw new CommerceReadError({ step: 'active_cart', category: 'invalid_response' }); }
  return { cart, ...(response.etag ? { etag: response.etag } : {}) };
}
// Opens the guest's session at the API, or keeps it alive. Every other commerce request keeps it alive too, so a guest opened moments
// ago is not opened again before each action. again: the API said it does not know the guest.
const BOOTSTRAP_TTL = 30000;
const opened = new WeakMap<object, Map<string, number>>();
export async function bootstrapGuest(config: { businessProfileUrl: string; platformProfileUrl: string } & ClientTransport, value: string, again = false) {
  if (!value.startsWith('Guest ')) return;
  let guests = opened.get(config);
  if (!guests) opened.set(config, guests = new Map());
  if (!again && Date.now() - (guests.get(value) ?? 0) < BOOTSTRAP_TTL) return;
  guests.delete(value);
  const { endpoint } = await profile(config);
  const response = await requestRead(config, `${endpoint}/shopping-sessions`, 'POST', { ...credentials(value), 'ucp-agent': `profile="${config.platformProfileUrl}"` }, {}, 4096, 'shopping_session');
  if (response.status !== 200) throw new CommerceReadError({ step: 'shopping_session', category: 'http_error', httpStatus: response.status });
  if (guests.size >= 2000) guests.clear();
  guests.set(value, Date.now());
}
export async function validateCommerceResponse(kind: 'cart' | 'checkout', body: unknown) {
  const validate = commerceResponseValidator(await ucpValidator(), kind);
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
  const profile = await businessProfile(config) as Parameters<typeof negotiate>[0];
  const endpoint = negotiate(profile, config.businessProfileUrl);
  const kind = path.startsWith('/carts') ? 'cart' : 'checkout';
  if (!profile.ucp.capabilities?.[`dev.ucp.shopping.${kind}`]?.some(entry => entry.version === '2026-08-25'))
    throw new Error('ucp_commerce_not_negotiated');
  if (!path.endsWith('/cancel')) {
    const action = path.endsWith('/complete') ? 'complete' : method === 'PUT' ? 'update' : 'create';
    const ajv = await ucpValidator();
    if (!ajv.compile(requestSchema(ajv, kind, action))(body)) throw new Error('invalid_commerce_request');
  }
  return journal.prepare({ key, owner, endpoint, method, path, body, expectedRevision, actionInput });
}
export async function readCommerce(config: { businessProfileUrl: string; platformProfileUrl: string } & ClientTransport, accessToken: string, kind: 'cart' | 'checkout', id: string) {
  const { endpoint } = await profile(config);
  const path = `/${kind === 'cart' ? 'carts' : 'checkout-sessions'}/${id}`;
  const response = await requestRead(config, `${endpoint}${path}`, 'GET', { ...credentials(accessToken),
    'ucp-agent': `profile="${config.platformProfileUrl}"`, 'request-id': randomUUID() }, undefined, 262144, 'checkout');
  if (response.status !== 200) throw new CommerceReadError({ step: 'checkout', category: 'http_error', httpStatus: response.status });
  try { await validateCommerceResponse(kind, response.body); }
  catch { throw new CommerceReadError({ step: 'checkout', category: 'invalid_response' }); }
  return response;
}
