import type { FastifyInstance,FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { MappingSchema, type Scope } from '../../packages/contracts/catalog.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { preview, type CompleteSnapshot } from './catalog.ts';
import { scoped } from './db.ts';
import { fetchSnapshot, type CatalogSource,type retailerCheckoutPolicy,type retailerStorePolicies } from './retailer.ts';
import {StorePoliciesWriteSchema} from '../../packages/contracts/store-policies.ts';
import {CheckoutPolicyWriteSchema} from '../../packages/contracts/retailer-policy.ts';
import {channelPolicy,channelHistory,setChannelPolicy,sales} from './retailer-settings.ts';
import type {Principal} from './auth.ts';
import {orders} from './retailer-orders.ts';

export function registerRetailerAdmin(app: FastifyInstance, pool: Pool, scope: Scope,operator:(request:FastifyRequest)=>Principal, source?: CatalogSource,policy?:ReturnType<typeof retailerCheckoutPolicy>,storePolicies?:ReturnType<typeof retailerStorePolicies>) {
  app.get('/admin/channels',async request=>{operator(request);z.object({}).strict().parse(request.query);return channelPolicy(pool,scope);});
  app.get('/admin/channels/history',async request=>{operator(request);z.object({}).strict().parse(request.query);return channelHistory(pool,scope);});
  app.put('/admin/channels',async request=>{const principal=operator(request);return setChannelPolicy(pool,scope,request.body,`${principal.client}:${principal.subject}`);});
  app.get('/admin/sales',async request=>{operator(request);const query=z.object({days:z.enum(['7','30','90']).default('7')}).strict().parse(request.query);return sales(pool,scope,Number(query.days) as 7|30|90);});
  app.get('/admin/orders',async request=>{operator(request);return orders(pool,scope,request.query);});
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
  app.get('/admin/store-policies',async request=>{
    operator(request);z.object({}).strict().parse(request.query);
    return storePolicies?{state:'connected',policies:await storePolicies.read()}:{state:'not_configured'};
  });
  app.put('/admin/store-policies',async request=>{
    operator(request);const body=StorePoliciesWriteSchema.parse(request.body);
    if(!storePolicies)throw new AppError('store_policies_not_configured',409);
    return {state:'connected',policies:await storePolicies.write(body)};
  });
  let cached: { snapshot: CompleteSnapshot; checkedAt: number } | undefined;
  let pending: Promise<CompleteSnapshot> | undefined;
  const snapshot = async () => {
    if (!source) throw new AppError('source_not_configured',409);
    if (cached && Date.now()-cached.checkedAt<60000) return cached.snapshot;
    pending ??= fetchSnapshot(source.origin,source.token,scope.environment!=='production').then(value=>{
      cached={snapshot:value,checkedAt:Date.now()}; return value;
    }).finally(()=>{pending=undefined;});
    return pending;
  };
  app.get('/admin/source',async request=>{
    operator(request);
    z.object({}).strict().parse(request.query);
    if(!source)return {state:'not_configured',fields:[]};
    try {
      const data=await snapshot();
      const fields=[...new Set(data.items.slice(0,100).flatMap(row=>row&&typeof row==='object'&&!Array.isArray(row)?Object.keys(row):[]))]
        .filter(key=>/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key)).sort().slice(0,100);
      return {state:'connected',origin:source.origin,fields,total:data.total,revision:data.revision,checkedAt:new Date(cached!.checkedAt).toISOString()};
    }catch {return {state:'unavailable',origin:source.origin,fields:[],error:'source_snapshot_unavailable'};}
  });
  app.post('/admin/source/preview',async request=>{
    operator(request);
    const body=z.object({mapping:MappingSchema}).strict().parse(request.body);
    const data=await snapshot();
    const fields=new Set(data.items.slice(0,100).flatMap(row=>row&&typeof row==='object'?Object.keys(row):[]));
    if(Object.values(body.mapping.fields).some(key=>!fields.has(key)))throw new AppError('source_field_not_found',400);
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
    return scoped(pool,scope,async db=>({mappings:(await db.query('SELECT id,definition,approved_at FROM mappings ORDER BY approved_at DESC LIMIT 20')).rows}));
  });
  app.get('/admin/mappings/:id',async request=>{
    operator(request);
    const {id}=z.object({id:z.string().uuid()}).parse(request.params);
    return scoped(pool,scope,async db=>{
      const mapping=(await db.query('SELECT id,definition,approved_at FROM mappings WHERE id=$1',[id])).rows[0];
      if(!mapping)throw new AppError('mapping_not_found',404);
      return mapping;
    });
  });
  app.get('/admin/imports/:id',async request=>{
    operator(request);
    const {id}=z.object({id:z.string().uuid()}).parse(request.params);
    return scoped(pool,scope,async db=>{
      const job=(await db.query('SELECT id,mapping_id,state,attempts,error_code FROM jobs WHERE id=$1',[id])).rows[0];
      if(!job)throw new AppError('import_not_found',404);
      return job;
    });
  });
}
