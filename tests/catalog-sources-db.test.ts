import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { localPostgres } from '../scripts/local-postgres.ts';
import { migrate } from '../scripts/migrate.ts';
import { database, scoped } from '../apps/api/db.ts';

test('016 upgrade binds historical rows, fences old jobs and enforces isolation and dedupe on replay', async t=>{
  const pg=await localPostgres();
  const root=database(pg.adminUrl);
  await root.query("CREATE DATABASE legacy");
  await root.end();
  const admin=database(pg.adminUrl.replace(/postgres$/, 'legacy'));
  const pool=database(pg.databaseUrl);
  t.after(async()=>{await pool.end();await admin.end();await pg.postgres.stop()});
  const scope={tenant:randomUUID(),environment:'test' as const};
  // Build the earlier schema in an isolated database of this disposable cluster.
  const client=await admin.connect();
  try {

    for(const name of ['001-catalog','012-operators','013-platform-admin','014-shop-registration','015-shops','016-shop-catalogs'])
      await client.query(await readFile(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
    await client.query(`INSERT INTO tenants VALUES($1,'test')`,[scope.tenant]);
    await client.query(`INSERT INTO shops(tenant_id,environment,seller_id,name,contact_name,email,phone,owner_subject,terms_version,state)
        SELECT *, 'store','Store','AA','a@b','1234567','owner','1','active' FROM tenants;
      INSERT INTO shop_catalogs SELECT *,'store',3,105,'hash',now() FROM tenants;
      INSERT INTO mappings(tenant_id,environment,definition,approved_by,seller_id) SELECT *,'{}','owner','store' FROM tenants;
      INSERT INTO jobs(tenant_id,environment,mapping_id,seller_id) SELECT tenant_id,environment,id,seller_id FROM mappings;`);
    const migration=await readFile(new URL('../migrations/017-catalog-sources.sql',import.meta.url),'utf8');
    await client.query(migration);
    await client.query(migration);
    const legacy=(await client.query('SELECT j.state,error_code,s.state AS source,last_revision FROM jobs j JOIN catalog_sources s ON s.id=j.source_id')).rows;
    assert.deepEqual(legacy,[{state:'dead',error_code:'source_superseded',source:'paused',last_revision:'105'}]);

  } finally { client.release() }
  const sql=(query:string,args:unknown[]=[],s:typeof scope | {tenant:string,environment:'demo'}=scope)=>scoped(pool,s,db=>db.query(query,args));
  await sql("INSERT INTO tenants VALUES($1,'test')",[scope.tenant]);
  await sql("INSERT INTO shops(tenant_id,environment,seller_id,name,contact_name,email,phone,owner_subject,terms_version,state) SELECT *, 'store','Store','AA','a@b','1234567','owner','1','active' FROM tenants");
  const insert="INSERT INTO catalog_sources(tenant_id,environment,seller_id,kind,state,authoritative,created_by) SELECT *,'store','retailer_rest','active',true,'test' FROM tenants RETURNING id";
  const id=(await sql(insert)).rows[0].id;
  await assert.rejects(sql(insert),{code:'23505'});
  await assert.rejects(sql('DELETE FROM catalog_sources'),{code:'42501'});
  for (const other of [{...scope,tenant:randomUUID()},{...scope,environment:'demo' as const}])
    assert.equal((await sql('SELECT * FROM catalog_sources WHERE id=$1',[id],other)).rowCount,0);
  await sql("INSERT INTO mappings(tenant_id,environment,definition,approved_by,seller_id,source_id) SELECT *,'{}','test','store',$1 FROM tenants",[id]);
  await assert.rejects(sql("INSERT INTO jobs(tenant_id,environment,mapping_id) SELECT tenant_id,environment,id FROM mappings"),{code:'23503'});
  const enqueue="INSERT INTO jobs(tenant_id,environment,mapping_id,seller_id,source_id,source_config_version,snapshot_ref) SELECT tenant_id,environment,id,seller_id,source_id,1,$1 FROM mappings";
  const ref=randomUUID();
  for(const arg of [null,ref,randomUUID()]) await sql(enqueue,[arg]);
  for(const arg of [null,ref]) await assert.rejects(sql(enqueue,[arg]),{code:'23505'});
  await sql("INSERT INTO platform_events(tenant_id,environment,kind,target,state,reason,actor_hash) SELECT *,'source','store','draft','test',repeat('a',64) FROM tenants");
  await migrate(pg.adminUrl);
  assert.equal((await sql("SELECT FROM jobs WHERE state='pending'")).rowCount,3);
});
