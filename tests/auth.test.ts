import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { authenticator } from '../apps/api/auth.ts';
import {apiServer} from '../apps/api/server.ts';
import type {Pool} from 'pg';
import {defaultMapping} from '../packages/contracts/catalog.ts';

test('every admin route binds an otherwise valid operator subject to the configured retailer before DB work',async()=>{
  const keys=await generateKeyPair('RS256'),jwk=await exportJWK(keys.publicKey);jwk.kid='operator-test';
  const authenticate=authenticator({issuer:'https://identity.example/',audience:'https://api.example/mcp',clients:['portal']},createLocalJWKSet({keys:[jwk]}));
  const issue=(sub:string)=>new SignJWT({sub,azp:'portal',scope:'catalog:read catalog:write',permissions:['catalog:read','catalog:write']})
    .setProtectedHeader({alg:'RS256',kid:'operator-test'}).setIssuer('https://identity.example/').setAudience('https://api.example/mcp').setIssuedAt().setExpirationTime('5m').sign(keys.privateKey);
  const foreign=await issue('foreign-operator');assert.equal((await authenticate('Bearer '+foreign,'catalog:write')).subject,'foreign-operator');
  let databaseWork=0;const pool={connect:async()=>{databaseWork++;throw new Error('admin denial must precede DB work');}} as unknown as Pool;
  const config={origin:'https://api.example',issuer:'https://identity.example/',scope:{tenant:'00000000-0000-4000-8000-000000000001',environment:'test' as const},authenticate,operatorSubjects:['retailer-operator']};
  const app=apiServer(pool,config);
  try{
    for(const [method,url,payload]of [['GET','/admin/capabilities',undefined],['GET','/admin/commerce-controls',undefined],['GET','/admin/shopping-status',undefined],['PUT','/admin/commerce-controls',{}],['POST','/admin/mappings/preview',{items:[]}],['POST','/admin/mappings',defaultMapping],['POST','/admin/imports',{mappingId:'00000000-0000-4000-8000-000000000002'}],['GET','/admin/imports',undefined],['GET','/admin/source',undefined],['POST','/admin/source/preview',{}],['GET','/admin/mappings',undefined]] as const){
      const response=await app.inject({method,url,headers:{host:'api.example',authorization:'Bearer '+foreign},...(payload===undefined?{}:{payload})});assert.equal(response.statusCode,403,url);
    }
    for(const url of ['/admin/imports/00000000-0000-4000-8000-000000000003','/admin/mappings/00000000-0000-4000-8000-000000000003','/admin/future'])assert.equal((await app.inject({url,headers:{host:'api.example',authorization:'Bearer '+foreign}})).statusCode,403,url);
    for(const method of ['GET','PUT'] as const)assert.equal((await app.inject({method,url:'/admin/checkout-policy',headers:{host:'api.example',authorization:'Bearer '+foreign},...(method==='PUT'?{payload:{}}:{})})).statusCode,403);
    assert.equal(databaseWork,0);
  }finally{await app.close();}
  const unbound=apiServer(pool,{...config,operatorSubjects:undefined});
  try{assert.equal((await unbound.inject({url:'/admin/capabilities',headers:{host:'api.example',authorization:'Bearer '+await issue('retailer-operator')}})).statusCode,403);assert.equal(databaseWork,0);}finally{await unbound.close();}
});

test('JWT auth verifies issuer, audience, client, expiry, scope and user permission', async () => {
  const keys = await generateKeyPair('RS256');
  const jwk = await exportJWK(keys.publicKey); jwk.kid = 'test';
  const auth = authenticator({ issuer: 'https://identity.example/', audience: 'https://demo.example/mcp', clients: ['claude'] }, createLocalJWKSet({ keys: [jwk] }));
  const issue = (claims: Record<string, unknown> = {}) => new SignJWT({ sub: 'person-a', azp: 'claude', scope: 'catalog:read', permissions: ['catalog:read'], ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' }).setIssuer('https://identity.example/').setAudience('https://demo.example/mcp').setIssuedAt().setExpirationTime('5m').sign(keys.privateKey);
  assert.equal((await auth(`Bearer ${await issue()}`, 'catalog:read')).subject, 'person-a');
  for (const permissions of [undefined, [], ['catalog:write']]) {
    await assert.rejects(auth(`Bearer ${await issue({ permissions })}`, 'catalog:read'), /insufficient_scope/);
  }
  assert.equal((await auth(`Bearer ${await issue({ azp: 'proxy', client_id: 'claude' })}`, 'catalog:read')).client, 'claude');
  for (const claims of [{ azp: 'foreign' }, { gty: 'client-credentials' }]) await assert.rejects(auth(`Bearer ${await issue(claims)}`, 'catalog:read'), /unauthorized/);
  await assert.rejects(auth(`Bearer ${await issue()}`, 'catalog:write'), /insufficient_scope/);
  await assert.rejects(auth('Bearer claimed-user', 'catalog:read'), /unauthorized/);
  const wrong = await new SignJWT({ sub: 'person-a', azp: 'claude', scope: 'catalog:read' }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setIssuer('https://attacker.example/').setAudience('https://demo.example/mcp').setIssuedAt().setExpirationTime('5m').sign(keys.privateKey);
  await assert.rejects(auth(`Bearer ${wrong}`, 'catalog:read'), /unauthorized/);
  for (const [audience, expiration] of [['https://foreign.example/mcp', '5m'], ['https://demo.example/mcp', '0']] as const) {
    const token = await new SignJWT({ sub: 'person-a', azp: 'claude', scope: 'catalog:read' }).setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer('https://identity.example/').setAudience(audience).setIssuedAt().setExpirationTime(expiration === '0' ? 0 : expiration).sign(keys.privateKey);
    await assert.rejects(auth(`Bearer ${token}`, 'catalog:read'), /unauthorized/);
  }
});
