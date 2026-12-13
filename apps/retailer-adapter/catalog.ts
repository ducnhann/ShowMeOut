import {randomBytes,randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {z} from 'zod';
import {SourcePageSchema} from '../../packages/contracts/catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';

const identifier=z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/);
export const adapterConfigSchema=z.object({schema:identifier.default('public'),view:identifier,revisionView:identifier,
  columns:z.array(identifier).min(1).max(30).refine(values=>new Set(values).size===values.length),revisionColumn:identifier}).strict()
  .refine(config=>config.columns.includes(config.revisionColumn),'Revision column must be selected');
export type AdapterConfig=z.input<typeof adapterConfigSchema>;

export function catalogSnapshots(pool:Pool,input:AdapterConfig,now=Date.now) {
  const config=adapterConfigSchema.parse(input),relation=`"${config.schema}"."${config.view}"`,revisionRelation=`"${config.schema}"."${config.revisionView}"`;
  type Snapshot={observedAt?:string;id:string;expires:number;items?:Record<string,unknown>[];revision?:number;cursors:Map<string,number>;served?:true;used:number};
  const snapshots=new Map<string,Snapshot>();
  const page=(snapshot:Snapshot,offset:number)=>{
    if(!snapshot.items)throw new AppError('snapshot_not_ready',503);
    const end=Math.min(offset+100,snapshot.items.length);let next:string|null=null;
    if(end<snapshot.items.length){next=[...snapshot.cursors].find(([,position])=>position===end)?.[0]??randomBytes(32).toString('base64url');snapshot.cursors.set(next,end);}
    snapshot.used=now();
    if(next===null)snapshot.served=true;
    return SourcePageSchema.parse({snapshot_id:snapshot.id,observed_at:snapshot.observedAt,revision:snapshot.revision,items:snapshot.items.slice(offset,end),total:snapshot.items.length,complete:next===null,next_cursor:next});
  };
  return async(cursor?:string)=>{
    for(const [id,snapshot]of snapshots)if(snapshot.expires<=now())snapshots.delete(id);
    if(cursor){
      for(const snapshot of snapshots.values()){const offset=snapshot.cursors.get(cursor);if(offset!==undefined)return page(snapshot,offset);}
      throw new AppError('invalid_or_expired_cursor',400);
    }
    // At capacity, one that was read to the end gives up its place, or one that nobody continued: a reader asks for the next page at once.
    if(snapshots.size>=4)for(const [id,old]of snapshots)if(old.served||old.items&&old.used+30000<=now()){snapshots.delete(id);break;}
    if(snapshots.size>=4)throw new AppError('snapshot_capacity_reached',503);
    // Reserve synchronously, so concurrent SQL reads count toward the same four-session bound.
    const snapshot:Snapshot={id:randomUUID(),expires:now()+300000,used:now(),cursors:new Map()};snapshots.set(snapshot.id,snapshot);
    let client;
    try{
      client=await pool.connect();await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await client.query("SET LOCAL statement_timeout='3s'");
      snapshot.observedAt=(await client.query('SELECT transaction_timestamp() AS observed')).rows[0].observed.toISOString();
      const role=(await client.query(`SELECT rolsuper,rolcreatedb,rolcreaterole,rolbypassrls FROM pg_roles WHERE rolname=current_user`)).rows[0];
      const writable=(await client.query(`SELECT has_database_privilege(current_user,current_database(),'CREATE') OR
        EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND has_schema_privilege(current_user,n.oid,'CREATE')) OR
        EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE c.relkind IN ('r','p','v','m','f') AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
        AND has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) AS allowed`)).rows[0].allowed;
      if(!role||role.rolsuper||role.rolcreatedb||role.rolcreaterole||role.rolbypassrls||writable)throw new AppError('catalog_read_only_role_required',503);
      for(const name of [relation,revisionRelation]){
        const view=(await client.query('SELECT relkind FROM pg_class WHERE oid=to_regclass($1)',[name])).rows[0];
        if(!view||!['v','m'].includes(view.relkind))throw new AppError('catalog_view_required',503);
      }
      const revisions=(await client.query(`SELECT "${config.revisionColumn}"::text AS revision FROM ${revisionRelation} LIMIT 2`)).rows;
      if(revisions.length!==1||typeof revisions[0].revision!=='string'||!/^(0|[1-9]\d*)$/.test(revisions[0].revision)||!Number.isSafeInteger(Number(revisions[0].revision)))throw new AppError('invalid_snapshot_revision',502);
      const revision=Number(revisions[0].revision);
      // Preserve exact PostgreSQL numeric/bigint text instead of rounding through JSON numbers.
      const columns=config.columns.map(column=>`"${column}"::text AS "${column}"`).join(',');
      // Bound each row in SQL before it crosses the connection; do not transfer unbounded source text.
      const result=await client.query(`SELECT CASE WHEN octet_length(row_to_json(source)::text)<=8192 THEN row_to_json(source) ELSE NULL END AS item
        FROM (SELECT ${columns} FROM ${relation} LIMIT 10001) source`);
      if(result.rows.length>10000)throw new AppError('snapshot_row_limit',502);
      let bytes=0;const items:Record<string,unknown>[]=[];
      for(const record of result.rows){
        const row=record.item as Record<string,unknown>|null;if(!row)throw new AppError('snapshot_row_payload_limit',502);
        bytes+=Buffer.byteLength(JSON.stringify(row));if(bytes>8*1024*1024)throw new AppError('snapshot_payload_limit',502);
        const value=row[config.revisionColumn],parsed=typeof value==='string'&&/^(0|[1-9]\d*)$/.test(value)?Number(value):value;
        if(typeof parsed!=='number'||!Number.isSafeInteger(parsed)||parsed<0||parsed>revision)throw new AppError('invalid_source_revision',502);
        items.push(row);
      }
      await client.query('COMMIT');snapshot.items=items;snapshot.revision=revision;
      if(snapshot.expires<=now())throw new AppError('snapshot_expired',503);
      const first=page(snapshot,0);
      // Nobody can ask for another page of a one-page snapshot, so it does not use up the capacity.
      if(first.complete)snapshots.delete(snapshot.id);
      return first;
    }catch(error){
      snapshots.delete(snapshot.id);if(client)await client.query('ROLLBACK').catch(()=>{});
      if(error instanceof AppError)throw error;
      throw new AppError('catalog_source_unavailable',502);
    }finally{client?.release();}
  };
}
