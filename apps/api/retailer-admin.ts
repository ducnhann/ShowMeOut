import type { FastifyInstance,FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { MappingSchema, type Scope } from '../../packages/contracts/catalog.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { preview, type CompleteSnapshot } from './catalog.ts';
import { scoped } from './db.ts';
import { fetchSnapshot,type retailerCheckoutPolicy,type retailerStorePolicies } from './retailer.ts';
import {StorePoliciesWriteSchema} from '../../packages/contracts/store-policies.ts';
import {CheckoutPolicyWriteSchema} from '../../packages/contracts/retailer-policy.ts';
import {channelPolicy,channelHistory,setChannelPolicy,sales} from './retailer-settings.ts';
import type {Principal} from './auth.ts';
import {orders} from './retailer-orders.ts';
import {sourceHealth,type Registry,type SourceResolver} from './catalog-sources.ts';
import {compareSnapshot} from './platform-sources.ts';
import type {readJson} from './retailer.ts';

// shopOf: the registered shop a signed-in operator works for, or undefined for the retailer's own staff and the super admin. A shop
// operator's reads and writes are about that shop only; which routes they reach at all is decided in admin-gate.ts.
export function registerRetailerAdmin(app: FastifyInstance, pool: Pool, scope: Scope,operator:(request:FastifyRequest)=>Principal, resolve: SourceResolver,policy?:ReturnType<typeof retailerCheckoutPolicy>,storePolicies?:ReturnType<typeof retailerStorePolicies>,
  shopOf:(request:FastifyRequest)=>string|undefined=()=>undefined,registry?:Registry,read?:typeof readJson,local=scope.environment!=='production') {
  app.get('/admin/channels',async request=>{operator(request);z.object({}).strict().parse(request.query);return channelPolicy(pool,scope);});
  app.get('/admin/channels/history',async request=>{operator(request);z.object({}).strict().parse(request.query);return channelHistory(pool,scope);});
  app.put('/admin/channels',async request=>{const principal=operator(request);return setChannelPolicy(pool,scope,request.body,`${principal.client}:${principal.subject}`);});
  app.get('/admin/sales',async request=>{operator(request);const query=z.object({days:z.enum(['7','30','90']).default('7')}).strict().parse(request.query);return sales(pool,scope,Number(query.days) as 7|30|90,new Date(),shopOf(request));});
  app.get('/admin/orders',async request=>{operator(request);return orders(pool,scope,request.query,new Date(),shopOf(request));});
  app.get('/admin/checkout-policy',async request=>{
    operator(request);
    z.object({}).strict().parse(request.query);
    return policy?{state:'connected',policy:await policy.read()}:{state:'not_configured'};
  });
  app.put('/admin/checkout-policy',async request=>{
    operator(request);
    const body=CheckoutPolicyWriteSchema.parse(request.body);
    if(!policy)throw new AppError('checkout_policy_not_configured',409);
    return {state:'connected',policy:await policy.write(body)};
  });
  // A shop reads and writes its own text; the retailer's staff the marketplace text every shop without its own falls back to.
  app.get('/admin/store-policies',async request=>{
    operator(request);z.object({}).strict().parse(request.query);
    if(!storePolicies)return {state:'not_configured'};
    const shop=shopOf(request);
    if(shop){const own=await storePolicies.readSeller(shop);return {state:'connected',policies:own.policies,own:own.own};}
    return {state:'connected',policies:await storePolicies.read()};
  });
  app.put('/admin/store-policies',async request=>{
    operator(request);const body=StorePoliciesWriteSchema.parse(request.body);
    if(!storePolicies)throw new AppError('store_policies_not_configured',409);
    const shop=shopOf(request);
    if(shop){const own=await storePolicies.writeSeller(shop,body);return {state:'connected',policies:own.policies,own:own.own};}
    return {state:'connected',policies:await storePolicies.write(body)};
  });
  const cached=new Map<string,{snapshot:CompleteSnapshot;checkedAt:number}>();
  const pending=new Map<string,Promise<CompleteSnapshot>>();
  async function sourceFor(shop?:string,id?:string){
    const record=shop&&registry?await registry.shopSource(shop,id):undefined;
    if(id&&!record)throw new AppError('source_not_found',404);
    const source=record?await registry!.resolveSource(record.id,shop!,record.configVersion)
      :await resolve.resolveSource(shop??'shared',shop??'');
    if(source.kind!=='retailer_rest'||!source.secret)throw new AppError('source_not_configured',409);
    return {origin:source.config.origin,token:source.secret.token,key:JSON.stringify([shop??null,source.id,source.configVersion]),
      local:!!source.localDemo||!record&&local};
  }
  async function snapshot(from:Awaited<ReturnType<typeof sourceFor>>){
    const {key}=from,hit=cached.get(key);
    if(hit&&Date.now()-hit.checkedAt<60000)return hit.snapshot;
    if(!pending.has(key))pending.set(key,fetchSnapshot(from.origin,from.token,from.local,read).then(value=>{
      cached.set(key,{snapshot:value,checkedAt:Date.now()});return value;
    }).finally(()=>pending.delete(key)));
    return pending.get(key)!;
  }
  app.get('/admin/source-health',async request=>{
    operator(request);
    z.strictObject({}).parse(request.query);
    const seller=shopOf(request);
    if(!seller)throw new AppError('shop_scope_forbidden',403);
    const health=await scoped(pool,scope,async db=>(await sourceHealth(db,[seller])).get(seller));
    if(!health)throw new AppError('shop_not_found',404);
    return health;
  });
  app.get('/admin/source',async request=>{
    operator(request);
    const {sourceId}=z.strictObject({sourceId:z.uuid().optional()}).parse(request.query);
    const shop=shopOf(request);
    let from;
    try{from=await sourceFor(shop,sourceId)}catch(error){
      if(error instanceof AppError && error.code==='source_not_configured')return {state:'not_configured',fields:[]};
      if(error instanceof AppError && error.code==='source_superseded'&&!sourceId)return {state:'unavailable',fields:[]};
      throw error;
    }
    try {
      const data=await snapshot(from);
      const fields=[...new Set(data.items.slice(0,100).flatMap(row=>row&&typeof row==='object'&&!Array.isArray(row)?Object.keys(row):[]))]
        .filter(key=>/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key)).sort().slice(0,100);
      return {state:'connected',origin:from.origin,fields,total:data.total,revision:data.revision,checkedAt:new Date(cached.get(from.key)!.checkedAt).toISOString()};
    }catch {return {state:'unavailable',origin:from.origin,fields:[],error:'source_snapshot_unavailable'};}
  });
  app.post('/admin/source/verify',async request=>{
    operator(request);
    const seller=shopOf(request);
    if(!seller)throw new AppError('shop_scope_forbidden',403);
    z.strictObject({}).parse(request.query);
    const {mappingId}=z.strictObject({mappingId:z.uuid()}).parse(request.body);
    const mapping=await scoped(pool,scope,async db=>(await db.query('SELECT source_id,definition FROM mappings WHERE id=$1 AND seller_id=$2',[mappingId,seller])).rows[0]);
    if(!mapping)throw new AppError('mapping_not_found',404);
    const from=await sourceFor(seller,mapping.source_id);
    const data=await fetchSnapshot(from.origin,from.token,from.local,read);
    return compareSnapshot(pool,scope,seller,data,MappingSchema.parse(mapping.definition));
  });
  app.post('/admin/source/preview',async request=>{
    operator(request);
    const body=z.object({mapping:MappingSchema}).strict().parse(request.body);
    const {sourceId}=z.strictObject({sourceId:z.uuid().optional()}).parse(request.query);
    const data=await snapshot(await sourceFor(shopOf(request),sourceId));
    const fields=new Set(data.items.slice(0,100).flatMap(row=>row&&typeof row==='object'?Object.keys(row):[]));
    if(Object.values(body.mapping.fields).some(key=>key!==undefined&&!fields.has(key)))throw new AppError('source_field_not_found',400);
    // Keep the validated sample within the portal's HTTP read budget.
    const rows=preview(data.items.slice(0,100),body.mapping).map(({item,issue})=>{
      if(!item)return {item:null,issue};
      const {title,variantId,priceMinor,currency,availability}=item;
      return {item:{title,variantId,priceMinor,currency,availability},issue};
    });
    return {rows,total:data.total,revision:data.revision,sampled:Math.min(data.items.length,100)};
  });
  app.get('/admin/mappings',async request=>{
    operator(request);
    z.object({}).strict().parse(request.query);
    // Each source's own mappings: a shop's, or the shared feed's for the retailer's staff.
    const shop=shopOf(request)??null;
    return scoped(pool,scope,async db=>({mappings:(await db.query('SELECT id,definition,approved_at FROM mappings WHERE seller_id IS NOT DISTINCT FROM $1 ORDER BY approved_at DESC LIMIT 20',[shop])).rows}));
  });
  app.get('/admin/mappings/:id',async request=>{
    operator(request);
    const {id}=z.object({id:z.string().uuid()}).parse(request.params);
    return scoped(pool,scope,async db=>{
      const mapping=(await db.query('SELECT id,definition,approved_at FROM mappings WHERE id=$1 AND seller_id IS NOT DISTINCT FROM $2',[id,shopOf(request)??null])).rows[0];
      if(!mapping)throw new AppError('mapping_not_found',404);
      return mapping;
    });
  });
  app.get('/admin/imports/:id',async request=>{
    operator(request);
    const {id}=z.object({id:z.string().uuid()}).parse(request.params);
    return scoped(pool,scope,async db=>{
      const job=(await db.query('SELECT id,mapping_id,state,attempts,error_code FROM jobs WHERE id=$1 AND seller_id IS NOT DISTINCT FROM $2',[id,shopOf(request)??null])).rows[0];
      if(!job)throw new AppError('import_not_found',404);
      return job;
    });
  });
}
