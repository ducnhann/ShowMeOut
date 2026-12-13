import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {localPostgres} from '../scripts/local-postgres.ts';
import {database,scoped} from '../apps/api/db.ts';
import {registryResolver,staticResolver} from '../apps/api/catalog-sources.ts';
import {loadSecretsKey} from '../apps/api/source-secrets.ts';

test('source changes preserve secrets and fence concurrent edits, tenant, environment and shop',async t=>{
  const pg=await localPostgres(),pool=database(pg.databaseUrl);
  t.after(async()=>{await pool.end();await pg.postgres.stop()});
  const scope={tenant:randomUUID(),environment:'test' as const};
  const keys=loadSecretsKey({SOURCE_SECRETS_KEY:randomBytes(32).toString('base64')});
  const r=registryResolver(pool,scope,keys);
  await scoped(pool,scope,async db=>{
    await db.query("INSERT INTO tenants VALUES($1,'test')",[scope.tenant]);
    await db.query("INSERT INTO shops(tenant_id,environment,seller_id,name,contact_name,email,phone,owner_subject,terms_version,state) SELECT *,'store','Store','AA','a@b','1234567','owner','1','active' FROM tenants");
  });
  const config={origin:'https://adapter.example'},input={kind:'retailer_rest',config};
  const secret={token:randomUUID()};
  const draft=await r.createSource('store',{...input,secret},'actor');
  assert(draft.hasSecret);assert.equal(draft.refreshSeconds,300);assert.equal(await r.activeSource('store'),undefined);
  for(const origin of ['http://example.com','https://example.com/path','https://example.com/?token=x','https://127.0.0.1','https://a:b@example.com'])
    await assert.rejects(r.createSource('store',{...input,config:{origin}},'actor'));
  await assert.rejects(r.createSource('store',{...input,refreshSeconds:451},'actor'),/invalid_refresh/);
  await assert.rejects(r.setState(draft,'active','actor'),/activation_required/);
  await assert.rejects(r.updateSource(draft,{...input,config:{origin:'https://evil.example'}},'actor'),/replacement_required/);
  const updated=await r.updateSource(draft,{...input,refreshSeconds:240},'actor');
  assert.equal(updated.configVersion,2);
  await assert.rejects(r.updateSource(draft,input,'actor'),/source_superseded/);
  const resolved=await r.resolveSource(draft.id,'store',2);
  assert(resolved.kind==='retailer_rest');assert.deepEqual(resolved.secret,secret);
  const fixture=await staticResolver({origin:config.origin,...secret}).resolveSource('shared','');
  assert(!JSON.stringify([draft,updated,resolved,fixture]).includes(secret.token));
  await assert.rejects(r.resolveSource(draft.id,'other'),/source_not_found/);
  for(const other of [{...scope,environment:'demo' as const},{...scope,tenant:randomUUID()}])
    await assert.rejects(registryResolver(pool,other,keys).resolveSource(draft.id,'store'),/source_not_found/);
  const next=await r.updateSource(updated,{...input,secret:{token:'replacement'}},'actor');
  assert.equal(next.configVersion,3);
  await assert.rejects(r.resolveSource(draft.id,'store',2),/source_superseded/);
  await r.recordRun(next.id,{ok:true,version:3,startedAt:new Date(2000)});
  await r.recordRun(next.id,{ok:false,version:3,startedAt:new Date(1000),revision:200});
  assert.equal((await r.getSource('store'))?.lastErrorCode,null);
  assert.equal((await r.getSource('store'))?.lastRevision,null);
  assert.deepEqual(await r.dueSources(new Date(),5),[]);
});
