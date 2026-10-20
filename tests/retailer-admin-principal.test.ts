import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import Fastify from 'fastify';
import type {Pool} from 'pg';
import {AppError} from '../packages/contracts/errors.ts';
import {registerRetailerAdmin} from '../apps/api/retailer-admin.ts';

// Defence in depth: apiServer's onRequest hook binds the operator, but every /admin handler must also demand the bound principal
// itself, so a change to the hook can never let a handler run unbound. The hook is bypassed here entirely (bare Fastify, no hook)
// and the operator function throws as apiServer's adminPrincipal does when nothing was bound. Routes are collected as they are
// registered, so a new /admin route added without the check fails this test too.
test('every retailer /admin handler rejects before touching data when no operator is bound',async()=>{
  const touched:string[]=[];
  const trap=(name:string)=>new Proxy({},{get:(_target,key)=>{touched.push(`${name}.${String(key)}`);throw new Error(`${name}_used_without_operator`);}});
  const app=Fastify({logger:false});
  app.setErrorHandler((error,_request,reply)=>{void reply.code(error instanceof AppError?error.status:500).send({error:error instanceof AppError?error.code:'internal_error'});});
  const routes:{method:string;url:string}[]=[];
  app.addHook('onRoute',route=>{for(const method of [route.method].flat())if(method!=='HEAD')routes.push({method,url:route.url});});
  let calls=0;
  registerRetailerAdmin(app,trap('pool') as Pool,{tenant:randomUUID(),environment:'test'},()=>{calls++;throw new AppError('operator_not_bound',403);},
    trap('source') as never,trap('policy') as never);
  await app.ready();
  const gets=routes.filter(route=>route.method==='GET').map(route=>route.url);
  for(const url of ['/admin/channels','/admin/channels/history','/admin/sales','/admin/orders','/admin/checkout-policy','/admin/source','/admin/mappings','/admin/mappings/:id','/admin/imports/:id'])
    assert(gets.includes(url),`${url} is registered`);
  assert(routes.length>=gets.length&&routes.every(route=>route.url.startsWith('/admin/')));
  for(const route of routes){
    const before=calls;
    const response=await app.inject({method:route.method as 'GET',url:route.url.replace(':id',randomUUID()),...(route.method==='GET'?{}:{payload:{}})});
    assert.equal(response.statusCode,403,`${route.method} ${route.url} must reject without an operator`);
    assert.deepEqual(response.json(),{error:'operator_not_bound'},`${route.method} ${route.url}`);
    assert.equal(calls,before+1,`${route.method} ${route.url} asks for the operator itself`);
  }
  // Query validation must not run first either: a malformed query still gets the operator rejection.
  for(const url of ['/admin/channels?x=1','/admin/sales?days=1','/admin/orders?bogus=1'])assert.equal((await app.inject({url})).statusCode,403,url);
  assert.deepEqual(touched,[],'no pool, source or checkout policy access without an operator');
  await app.close();
});
