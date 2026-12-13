import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {database,scoped} from '../apps/api/db.ts';
import {searchCatalog} from '../apps/api/catalog.ts';
import {aad} from '../apps/api/catalog-sources.ts';
import {loadSecretsKey,openSecret,type SecretsKey} from '../apps/api/source-secrets.ts';
import {ScopeSchema,type Scope} from '../packages/contracts/catalog.ts';

// Proves that a restored database is usable: credentials open with the recovery key, shops stay separate and search answers.
// The session is read-only and nothing is sent anywhere. Steps: docs/DEPLOY_DEMO.md
export async function verifyRestore(databaseUrl:string,scope:Scope,keys:SecretsKey){
  const url=new URL(databaseUrl);url.searchParams.set('options','-c default_transaction_read_only=on');
  const pool=database(url.href);
  try{
    const role=(await pool.query(`SELECT rolsuper OR rolbypassrls AS unsafe,current_setting('default_transaction_read_only') AS readonly FROM pg_roles WHERE rolname=current_user`)).rows[0];
    if(role.unsafe)throw new Error('Use the application role. A superuser is not held to shop isolation');
    if(role.readonly!=='on')throw new Error('The session is not read-only');

    // Every table that names a tenant forces isolation and shows another tenant nothing. Ours must hold data, or this proves nothing.
    const tables=(await pool.query(`SELECT c.oid::regclass::text AS name,c.relrowsecurity AND c.relforcerowsecurity AS isolated FROM pg_class c
      JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname='tenant_id' AND NOT a.attisdropped
      WHERE c.relkind='r' AND c.relnamespace='public'::regnamespace AND has_table_privilege(c.oid,'SELECT') ORDER BY 1`)).rows as {name:string;isolated:boolean}[];
    const count=(who:Scope)=>scoped(pool,who,async db=>{
      let rows=0;for(const t of tables)rows+=(await db.query(`SELECT count(*)::int AS n FROM ${t.name}`)).rows[0].n;return rows});
    const open=tables.filter(t=>!t.isolated).map(t=>t.name);
    if(open.length)throw new Error('No forced isolation on '+open.join(', '));
    const rows=await count(scope),foreign=await count({...scope,tenant:randomUUID()});
    if(!rows)throw new Error('This TENANT_ID and environment have no data here');
    if(foreign)throw new Error('Another tenant can read '+foreign+' rows');

    const sealed=await scoped(pool,scope,async db=>(await db.query('SELECT id,secret_ciphertext,secret_key_id FROM catalog_sources WHERE secret_ciphertext IS NOT NULL')).rows);
    const locked=sealed.filter(s=>{try{openSecret({keyId:s.secret_key_id,ciphertext:s.secret_ciphertext},keys,aad(scope,s.id));return false}catch{return true}});
    if(locked.length)throw new Error(`${locked.length} of ${sealed.length} source credentials do not open with this key`);

    // A backup older than the display time of its products finds nothing, which is the intended behaviour and not a failed restore.
    const products=(await scoped(pool,scope,async db=>(await db.query(`SELECT count(*)::int AS stored,count(*) FILTER(WHERE descriptive_expires_at>now())::int AS current
      FROM variants WHERE tombstone_revision IS NULL`)).rows[0])) as {stored:number;current:number};
    return {tables:tables.length,rows,credentials:sealed.length,variants:products.stored,unexpired:products.current,found:(await searchCatalog(pool,scope,'',50)).length};
  }finally{await pool.end()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL of the restored database is required');
  const scope=ScopeSchema.parse({tenant:process.env.TENANT_ID,environment:process.env.APP_ENVIRONMENT});
  console.log(JSON.stringify(await verifyRestore(process.env.DATABASE_URL,scope,loadSecretsKey(process.env))));
}
