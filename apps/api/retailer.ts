import { lookup } from 'node:dns/promises';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
import { z, type ZodType } from 'zod';
import { SourcePageSchema, observationTime } from '../../packages/contracts/catalog.ts';
import { fileLimits } from '../../packages/contracts/catalog-file.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import type { CompleteSnapshot } from './catalog.ts';
import { RetailerOperationSchema, RetailerOutcomeSchema, RetailerCartSchema, RetailerCheckoutSchema,
  CodChangesSchema, RetailerOrderSchema, type RetailerOperation } from '../../packages/contracts/commerce.ts';
import type { RetailerCommerce } from './operations.ts';
import {CheckoutPolicySchema,CheckoutPolicyWriteSchema} from '../../packages/contracts/retailer-policy.ts';
import {CaseFileSchema,CasePageSchema,CaseSchema,CodOrderSchema,NoticeListSchema,OrderPageSchema,type CaseAction,type CaseQuery,type CodScope,type OrderQuery,type ShopAction} from '../../packages/contracts/cod-orders.ts';
import {ShopCheckoutViewSchema,type ShopCheckoutAction} from '../../packages/contracts/shop-checkout.ts';
import {StorePoliciesSchema,StorePoliciesWriteSchema} from '../../packages/contracts/store-policies.ts';

const blocked = new BlockList();
export type CatalogSource = {origin:string;token:string};
export function catalogSource(env:NodeJS.ProcessEnv):CatalogSource|undefined {
  const dedicated=Boolean(env.CATALOG_SOURCE_ORIGIN?.trim()||env.CATALOG_SOURCE_TOKEN?.trim());
  const origin=(dedicated?env.CATALOG_SOURCE_ORIGIN:env.RETAILER_ORIGIN)?.trim(),token=(dedicated?env.CATALOG_SOURCE_TOKEN:env.RETAILER_TOKEN)?.trim();
  if(!origin&&!token)return;
  if(!origin||!token){if(dedicated)throw new AppError('catalog_source_configuration_incomplete');return;}
  let url:URL;try{url=new URL(origin);}catch{throw new AppError('invalid_catalog_source_origin');}
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new AppError('invalid_catalog_source_origin');
  return {origin:url.origin,token};
}
// Whether an address the deployer configured, never one a shop entered, may be read over plain loopback. Private development allows
// every port. Anywhere else the exact address must be listed.
export function allowsLoopback(env:NodeJS.ProcessEnv,origin:string|undefined):boolean {
  const trusted=(env.TRUSTED_SOURCE_HOSTS??'').split(',').map(host=>host.trim()).filter(Boolean);
  if(trusted.some(host=>!/^127\.0\.0\.1:[1-9]\d{0,4}$/.test(host)))throw new Error('TRUSTED_SOURCE_HOSTS takes exact 127.0.0.1:port entries');
  if(!origin||env.APP_ENVIRONMENT==='production')return false;
  return env.ALLOW_LOCAL_SOURCES==='true'||trusted.includes(new URL(origin).host);
}
function parseRetailer<T>(schema: ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) throw new AppError('retailer_response_rejected', 502);
  return result.data;
}
for (const [address, prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.168.0.0',16],['198.18.0.0',15],['224.0.0.0',4],['240.0.0.0',4]] as const) blocked.addSubnet(address,prefix,'ipv4');
for (const [address, prefix] of [['::',128],['::1',128],['::ffff:0:0',96],['fc00::',7],['fe80::',10],['ff00::',8],['64:ff9b::',96],['64:ff9b:1::',48],['2002::',16]] as const) blocked.addSubnet(address,prefix,'ipv6');

// Every outbound request starts here: checked address, resolved once, connected to exactly that address. Redirects are never followed.
async function connection(url: URL, allowLocal: boolean) {
  if (url.username || url.password || url.hash || !['https:', 'http:'].includes(url.protocol)) throw new AppError('unsafe_source_url');
  const local = allowLocal && url.hostname === '127.0.0.1';
  if (!local && url.protocol !== 'https:') throw new AppError('https_required');
  const addresses = isIP(url.hostname) ? [{ address: url.hostname, family: isIP(url.hostname) }] : await lookup(url.hostname, { all: true });
  if (!addresses.length || (!local && addresses.some(item => blocked.check(item.address, item.family === 4 ? 'ipv4' : 'ipv6')))) throw new AppError('private_source_address');
  const selected = addresses[0]!;
  const pinned: LookupFunction = (_hostname, _options, callback) => callback(null, selected.address, selected.family);
  return { send: url.protocol === 'https:' ? httpsRequest : httpRequest, options: { family: selected.family, lookup: pinned } };
}
async function requestJson(url: URL, token: string, allowLocal = false, method: 'GET' | 'POST' | 'PUT' = 'GET', body?: unknown, limit = 1024 * 1024) {
  const { send, options } = await connection(url, allowLocal);
  const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const request = send(url, {
      method, ...options,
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
        if (size > limit) request.destroy(new AppError('source_payload_limit', 502));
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
  if (response.status === 401 || response.status === 403) throw new AppError('source_unauthorized', 502);
  if (response.status !== 200) throw new AppError('source_response_rejected', 502);
  return response.body;
}

// A shop's scheduled file. The same connection rules as every other source, with room for a full CSV.
export type FeedAnswer={modified:false}|{modified:true;body:Buffer;etag?:string;lastModified?:string};
export async function readFeed(url:URL,{authorization,etag,lastModified}:{authorization?:string;etag?:string;lastModified?:string}={},timeout=30000,allowLocal=false):Promise<FeedAnswer>{
  // One time limit for everything, the name lookup included.
  const signal=AbortSignal.timeout(timeout);
  const {send,options}=await Promise.race([connection(url,allowLocal),new Promise<never>((_,late)=>signal.addEventListener('abort',()=>late(signal.reason),{once:true}))]);
  return new Promise((resolve,reject)=>{
    const request=send(url,{method:'GET',...options,signal,headers:{accept:'text/csv, application/json;q=0.9, */*;q=0.1','accept-encoding':'identity',
      ...(authorization?{authorization}:{}),...(etag?{'if-none-match':etag}:{}),...(lastModified?{'if-modified-since':lastModified}:{})}},response=>{
      const refuse=(code:string)=>{response.resume();request.destroy();reject(new AppError(code,502))};
      const status=response.statusCode;
      if(status===401||status===403)return refuse('source_unauthorized');
      if(status===304&&(etag||lastModified)){response.resume();return resolve({modified:false})}
      // A web page is a sign-in or an error, whatever its status says.
      if(status!==200||response.headers['content-encoding']||/^(text\/html|application\/xhtml)/i.test(response.headers['content-type']??''))return refuse('source_response_rejected');
      let size=0;const chunks:Buffer[]=[];
      response.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>fileLimits.bytes)refuse('file_too_large');else chunks.push(chunk)});
      const short=(value?:string)=>value&&value.length<=500?value:undefined;
      response.on('end',()=>resolve({modified:true,body:Buffer.concat(chunks),etag:short(response.headers.etag),lastModified:short(response.headers['last-modified'])}));
      response.on('error',reject);
    });
    request.on('error',reject);request.end();
  });
}

// A public page of a shop's website: its status, where it redirects to, and the first few characters. Never followed and never kept.
export type PageAnswer={status:number;location?:string;text:string};
export async function readPage(url:URL,timeout=5000):Promise<PageAnswer>{
  const signal=AbortSignal.timeout(timeout);
  const {send,options}=await Promise.race([connection(url,false),new Promise<never>((_,late)=>signal.addEventListener('abort',()=>late(signal.reason),{once:true}))]);
  return new Promise((resolve,reject)=>{
    const request=send(url,{method:'GET',...options,signal,headers:{accept:'text/html, text/plain;q=0.9, */*;q=0.1','accept-encoding':'identity','user-agent':'ShowMeOut-link-check'}},response=>{
      let size=0;const chunks:Buffer[]=[],done=()=>resolve({status:response.statusCode??0,...(response.headers.location?{location:response.headers.location}:{}),text:Buffer.concat(chunks).subarray(0,1024).toString('utf8')});
      response.on('data',(chunk:Buffer)=>{size+=chunk.length;chunks.push(chunk);if(size>=1024){done();request.destroy()}});
      response.on('end',done);response.on('error',reject);
    });
    request.on('error',reject);request.end();
  });
}

export function retailerCheckoutPolicy(origin:string,token:string,allowLocal=false){
  const base=catalogSource({CATALOG_SOURCE_ORIGIN:origin,CATALOG_SOURCE_TOKEN:token})!;
  const call=async(method:'GET'|'PUT',body?:unknown)=>{
    const response=await requestJson(new URL('/commerce/checkout-policy',base.origin),base.token,allowLocal,method,body) as {status:number;body:unknown};
    if(response.status!==200)throw new AppError(response.status===409?'checkout_policy_conflict':'checkout_policy_unavailable',response.status===409?409:502);
    return parseRetailer(CheckoutPolicySchema,response.body);
  };
  return {read:()=>call('GET'),write:(body:unknown)=>call('PUT',CheckoutPolicyWriteSchema.parse(body))};
}
// Retailer-owned shipping, returns, contact and FAQ text over the same fixed retailer HTTP configuration as the checkout policy.
export function retailerStorePolicies(origin:string,token:string,allowLocal=false){
  const base=catalogSource({CATALOG_SOURCE_ORIGIN:origin,CATALOG_SOURCE_TOKEN:token})!;
  const call=async(method:'GET'|'PUT',body?:unknown)=>{
    const response=await requestJson(new URL('/commerce/store-policies',base.origin),base.token,allowLocal,method,body) as {status:number;body:unknown};
    if(response.status!==200)throw new AppError(response.status===409?'store_policies_conflict':'store_policies_unavailable',response.status===409?409:502);
    return parseRetailer(StorePoliciesSchema,response.body);
  };
  // One shop's own text: {policies, own}; own is false while the shop still reads the marketplace text.
  const seller=async(sellerId:string,method:'GET'|'PUT',body?:unknown)=>{
    if(!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(sellerId))throw new AppError('invalid_seller',400);
    const response=await requestJson(new URL('/commerce/store-policies/sellers/'+sellerId,base.origin),base.token,allowLocal,method,body) as {status:number;body:unknown};
    if(response.status!==200)throw new AppError(response.status===409?'store_policies_conflict':'store_policies_unavailable',response.status===409?409:502);
    return parseRetailer(z.object({policies:StorePoliciesSchema,own:z.boolean()}).strict(),response.body);
  };
  return {read:()=>call('GET'),write:(body:unknown)=>call('PUT',StorePoliciesWriteSchema.parse(body)),
    readSeller:(sellerId:string)=>seller(sellerId,'GET'),writeSeller:(sellerId:string,body:unknown)=>seller(sellerId,'PUT',StorePoliciesWriteSchema.parse(body))};
}

// Refusals of the retailer that a person can act on. Anything else says only that the retailer did not answer.
const codRefusals=new Set(['order_changed','order_not_found','adjust_lines_mismatch','adjust_only_lower','adjust_nothing_changed','adjust_nothing_left','nudge_too_soon','case_changed','case_not_found','case_not_allowed','case_full','photo_not_found',
  'shop_checkout_conflict','shop_checkout_incomplete','email_code_wrong','email_code_expired','email_code_wait','email_code_limit','email_code_failed','logo_unreadable','logo_not_found','invalid_request']);
// Orders paid on delivery (ADR 0016), kept by the retailer with each shop's settings for them. A retailer that does not take such orders
// has no such address and answers 404.
export function retailerCodOrders(origin:string,token:string,allowLocal=false){
  const base=catalogSource({CATALOG_SOURCE_ORIGIN:origin,CATALOG_SOURCE_TOKEN:token})!;
  async function call<T>(schema:ZodType<T>,path:string,body?:unknown):Promise<T>{
    const response=await requestJson(new URL('/commerce/'+path,base.origin),base.token,allowLocal,body===undefined?'GET':'POST',body,8*1024*1024) as {status:number;body:{error?:unknown}|null};
    if(response.status===200)return parseRetailer(schema,response.body);
    const code=response.body?.error;
    throw typeof code==='string'&&codRefusals.has(code)?new AppError(code,response.status):new AppError('cod_orders_unavailable',502);
  }
  const missing=async <T>(work:Promise<T>)=>{try{return await work}catch(error){if(error instanceof AppError&&error.code==='cod_orders_unavailable')return undefined;throw error}};
  const settings=(seller:string)=>{if(!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(seller))throw new AppError('invalid_seller',400);return 'shop-checkout/'+seller};
  return {
    list:(query:OrderQuery,scope:CodScope)=>call(OrderPageSchema,'cod-orders/list',{query,scope}),
    read:(id:string,scope:CodScope)=>call(CodOrderSchema,`cod-orders/${id}/read`,{scope}),
    act:(id:string,scope:CodScope,action:ShopAction,actor:string)=>call(CodOrderSchema,'cod-orders/'+id,{scope,action,actor}),
    changes:async(after:number)=>(await missing(call(CodChangesSchema,'cod-orders/changes?after='+after)))?.changes??[],
    cases:(query:CaseQuery)=>call(CasePageSchema,'cod-cases/list',query),
    caseFile:(id:string)=>call(CaseFileSchema,'cod-cases/'+id),
    // Without a scope ShowMeOut acts, not a shop.
    caseAct:(id:string,action:CaseAction,actor:string,scope?:CodScope)=>call(CaseSchema,'cod-cases/'+id,{action,actor,...(scope?{scope}:{})}),
    photo:async(id:string,by:{scope:CodScope}|{admin:true})=>(await call(z.strictObject({image:z.string()}),'cod-photos/'+id,by)).image,
    notices:(audience:'shop'|'admin',scope:CodScope,read=false,limit=50)=>call(NoticeListSchema,'cod-notices',{audience,scope,read,limit}),
    logo:async(seller:string)=>(await call(z.strictObject({image:z.string()}),settings(seller)+'/logo')).image,
    settings:(seller:string)=>call(ShopCheckoutViewSchema,settings(seller)),
    change:(seller:string,name:string,actor:string,change:ShopCheckoutAction)=>call(ShopCheckoutViewSchema,settings(seller),{name,actor,change}),
  };
}

export function retailerOperations(origin: string, token: string, allowLocal = false, hostedOrigin = 'https://retailer.example'): RetailerCommerce {
  const endpoint = new URL(origin);
  if (endpoint.pathname !== '/' || endpoint.search || endpoint.hash) throw new AppError('invalid_source_origin');
  const hosted = new URL(hostedOrigin);
  if (hosted.protocol !== 'https:' || hosted.username || hosted.password || hosted.pathname !== '/' || hosted.search || hosted.hash)
    throw new AppError('invalid_hosted_origin');
  const checkoutResult = (raw: unknown) => {
    const checkout = parseRetailer(RetailerCheckoutSchema, raw);
    if (checkout.continueUrl) {
      const url = new URL(checkout.continueUrl);
      if (url.origin !== hosted.origin || url.username || url.password || url.hash) throw new AppError('retailer_response_rejected', 502);
    }
    return checkout;
  };
  const outcomeResult = (raw: unknown, operation?: RetailerOperation) => {
    const outcome = parseRetailer(RetailerOutcomeSchema, raw);
    if (outcome.status === 'failed_confirmed') return outcome;
    const checkoutOperation = operation?.type.includes('checkout');
    if ('checkout' in outcome) {
      checkoutResult(outcome.checkout);
      if (operation && (!checkoutOperation || ('checkoutId' in operation && outcome.checkout.id !== operation.checkoutId) ||
        // A per-seller checkout of a multi-seller cart names the split-off cart and the open cart it came from.
        ('cartId' in operation && (outcome.checkout.sourceCartId ?? outcome.checkout.cartId) !== operation.cartId) ||
        (outcome.checkout.sourceCartId !== undefined && (operation.type !== 'create_checkout' || outcome.checkout.cartId === operation.cartId)) ||
        (operation.type === 'create_checkout' && !outcome.checkout.continueUrl) ||
        ('checkoutId' in operation && outcome.checkout.revision !== operation.expectedRevision + 1) ||
        (operation.type === 'cancel_checkout' ? outcome.checkout.status !== 'canceled' : outcome.checkout.status !== 'requires_buyer')))
        throw new AppError('retailer_response_rejected', 502);
      // Only a canceled checkout hands lines back, and only to an open cart.
      if (outcome.cart && ((operation && (operation.type !== 'cancel_checkout' || !operation.returnToCart)) || outcome.cart.status !== 'active' || outcome.checkout.status !== 'canceled'))
        throw new AppError('retailer_response_rejected', 502);
    } else if (operation && (checkoutOperation || ('cartId' in operation && outcome.cart.id !== operation.cartId) ||
      ('cartId' in operation && outcome.cart.revision !== operation.expectedRevision + 1) ||
      (operation.type === 'cancel_cart' ? outcome.cart.status !== 'canceled' : outcome.cart.status !== 'active')))
      throw new AppError('retailer_response_rejected', 502);
    return outcome;
  };
  return {
    guarantee: 'durable_idempotency',
    execute: async operation => {
      const response = await requestJson(new URL('/commerce/operations', endpoint), token, allowLocal, 'POST', RetailerOperationSchema.parse(operation)) as { status: number; body: unknown };
      if (response.status !== 200) throw new AppError('retailer_response_rejected', 502);
      return outcomeResult(response.body, operation);
    },
    lookup: async (operationId, ownerKey, operation) => {
      const url = new URL(`/commerce/operations/${encodeURIComponent(operationId)}`, endpoint); url.searchParams.set('ownerKey', ownerKey);
      const response = await requestJson(url, token, allowLocal) as { status: number; body: unknown };
      if (response.status === 404) return null;
      if (response.status !== 200) throw new AppError('retailer_response_rejected', 502);
      return outcomeResult(response.body, operation);
    },
    getCart: async (id, ownerKey) => {
      const url = new URL(`/commerce/carts/${encodeURIComponent(id)}`, endpoint); url.searchParams.set('ownerKey', ownerKey);
      const response = await requestJson(url, token, allowLocal) as { status: number; body: unknown };
      if (response.status !== 200 || !response.body || typeof response.body !== 'object') throw new AppError('retailer_response_rejected', 502);
      const cart = parseRetailer(RetailerCartSchema, response.body);
      if (cart.id !== id) throw new AppError('retailer_response_rejected', 502);
      return cart;
    },
    getCheckout: async (id, ownerKey) => {
      const url = new URL(`/commerce/checkouts/${encodeURIComponent(id)}`, endpoint); url.searchParams.set('ownerKey', ownerKey);
      const response = await requestJson(url, token, allowLocal) as { status: number; body: unknown };
      if (response.status !== 200 || !response.body || typeof response.body !== 'object') throw new AppError('retailer_response_rejected', 502);
      const checkout = checkoutResult(response.body);
      if (checkout.id !== id || !checkout.cart || (checkout.status === 'requires_buyer' && !checkout.continueUrl) ||
        (checkout.status === 'completed' && !checkout.orderId))
        throw new AppError('retailer_response_rejected', 502);
      return checkout;
    },
    getOrder: async (id, ownerKey) => {
      const url = new URL(`/commerce/orders/${encodeURIComponent(id)}`, endpoint); url.searchParams.set('ownerKey', ownerKey);
      const response = await requestJson(url, token, allowLocal) as { status: number; body: unknown };
      if (response.status !== 200 || !response.body || typeof response.body !== 'object') throw new AppError('retailer_response_rejected', 502);
      const order = parseRetailer(RetailerOrderSchema, response.body);
      if (order.id !== id) throw new AppError('retailer_response_rejected', 502);
      return order;
    },
  };
}

export async function fetchSnapshot(origin: string, token: string, allowLocal = false, read=readJson): Promise<CompleteSnapshot> {
  const base = new URL(origin);
  if (base.pathname !== '/' || base.search) throw new AppError('invalid_source_origin');
  const started=Date.now();
  let observed:string|undefined,received=started;
  const items: unknown[] = []; const visited = new Set<string>();
  let cursor: string | null = null; let snapshotId: string | undefined; let revision: number | undefined; let total: number | undefined;
  for (let pageNumber = 0; pageNumber < 100; pageNumber++) {
    const url = new URL('/catalog/snapshot', base);
    if (cursor) url.searchParams.set('cursor', cursor);
    const page = SourcePageSchema.parse(await read(url, token, allowLocal));
    if(!pageNumber){observed=page.observed_at;received=Date.now()}
    else if(page.observed_at!==observed)throw new AppError('snapshot_changed',409);
    snapshotId ??= page.snapshot_id; revision ??= page.revision; total ??= page.total;
    if (page.snapshot_id !== snapshotId || page.revision !== revision || page.total !== total) throw new AppError('snapshot_changed', 409);
    // A source may echo the bearer value in a row or a field name. Reject it before preview or storage.
    if(token && JSON.stringify(page.items).includes(JSON.stringify(token).slice(1,-1)))throw new AppError('source_response_rejected',502);
    items.push(...page.items);
    if (items.length > total) throw new AppError('source_count_mismatch', 409);
    if (page.complete) {
      if (items.length !== total) throw new AppError('incomplete_snapshot', 409);
      let observedAt:string;
      try {observedAt=observed?observationTime(observed,received).toISOString():new Date(started).toISOString()}
      catch {throw new AppError('invalid_observation',409)}
      return { source: 'retailer-rest-v1', family:'live', observedAt, reportedAt:observed, receivedAt:new Date(received).toISOString(), mode: 'full_snapshot', items, revision, total, complete: true };
    }
    cursor = page.next_cursor;
    if (!cursor || visited.has(cursor)) throw new AppError('cursor_loop', 409);
    visited.add(cursor);
  }
  throw new AppError('source_page_limit', 502);
}
