import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {SourceItemSchema,observationSchema,observationTime,sourceIdentity,type Scope} from '../../packages/contracts/catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {scoped} from './db.ts';
import {lockShop,sourceAudit} from './catalog-sources.ts';
import {missingBaseline} from '../worker/staged.ts';

const root='/ingest/v1/snapshots';
const digest=(value:string|Buffer)=>createHash('sha256').update(value).digest();
const manifest=z.strictObject({mode:z.enum(['partial','full_snapshot']),revision:z.int().nonnegative(),
  observed_at:observationSchema,total:z.int().min(0).max(10000),
  tombstones:z.array(SourceItemSchema.shape.ma_bien_the.refine(storable)).max(10000).optional()});
const identifier=z.uuid();
const status=(s:Record<string,unknown>)=>({snapshot_id:s.id,state:s.state,outcome_code:s.outcome_code??undefined,
  rows_total:s.total,rows_quarantined:s.rows_quarantined??undefined});

export async function manualSource(db:PoolClient,scope:Scope,seller:string,kind:'push_api'|'file_upload',actor:string){
  await lockShop(db,scope,seller);
  await db.query('INSERT INTO shop_catalogs(tenant_id,environment,seller_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[scope.tenant,scope.environment,seller]);
  const existing=(await db.query(`SELECT * FROM catalog_sources WHERE seller_id=$1 AND kind=$2 AND (authoritative OR state='draft')
    ORDER BY authoritative DESC,created_at DESC LIMIT 1 FOR UPDATE`,[seller,kind])).rows[0];
  if(existing?.state==='paused')throw new AppError('source_superseded',409);
  if(existing)return existing;
  const source=(await db.query(`INSERT INTO catalog_sources(tenant_id,environment,seller_id,kind,created_by)
    VALUES($1,$2,$3,$4,$5) RETURNING *`,[scope.tenant,scope.environment,seller,kind,actor])).rows[0];
  await sourceAudit(db,scope,{id:source.id,sellerId:seller,state:source.state},actor,'create');
  return source;
}

export function registerKeys(app:FastifyInstance,pool:Pool,scope:Scope,operator:(r:FastifyRequest)=>{seller:string;actor:string}){
  const path='/admin/ingestion-keys';
  app.get(path,async req=>scoped(pool,scope,async db=>{
    const {seller}=operator(req);
    return {keys:(await db.query(`SELECT k.id,k.source_id,k.label,k.created_at,k.revoked_at,k.last_used_at
      FROM ingestion_keys k JOIN catalog_sources c ON c.id=k.source_id WHERE c.seller_id=$1 ORDER BY k.created_at DESC`,[seller])).rows};
  }));
  app.post(path,async req=>scoped(pool,scope,async db=>{
    const {seller,actor}=operator(req);
    const {label}=z.strictObject({label:z.string().trim().min(1).max(80)}).parse(req.body);
    const source=await manualSource(db,scope,seller,'push_api',actor);
    const id=randomUUID(),key='smo_ing_'+id+'_'+randomBytes(32).toString('base64url');
    await db.query(`INSERT INTO ingestion_keys(tenant_id,environment,id,source_id,key_hash,label,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,[scope.tenant,scope.environment,id,source.id,digest(key),label,actor]);
    return {id,source_id:source.id,key};
  }));
  const revoke=(req:FastifyRequest,input:unknown)=>scoped(pool,scope,async db=>{
    const {seller}=operator(req);
    const {id}=z.strictObject({id:identifier}).parse(input);
    const row=await db.query(`UPDATE ingestion_keys k SET revoked_at=coalesce(revoked_at,now()) FROM catalog_sources c
      WHERE k.id=$1 AND k.source_id=c.id AND c.seller_id=$2`,[id,seller]);
    if(!row.rowCount)throw new AppError('key_not_found',404);
    return {revoked:true};
  });
  app.delete(path,async req=>revoke(req,req.body));
  // The Portal's outbound client only sends GET, POST and PUT.
  app.post(path+'/:id/revoke',async req=>revoke(req,req.params));
}

async function authenticate(db:PoolClient,request:FastifyRequest){
  const token=request.headers.authorization?.match(/^Bearer (smo_ing_([a-f0-9-]{36})_[A-Za-z0-9_-]{43})$/);
  if(!token||!identifier.safeParse(token[2]).success)throw new AppError('unauthorized',401);
  const key=(await db.query(`SELECT k.id,k.key_hash,k.source_id,c.seller_id FROM ingestion_keys k
    JOIN catalog_sources c ON c.id=k.source_id JOIN shops s ON s.seller_id=c.seller_id
    WHERE k.id=$1 AND k.revoked_at IS NULL AND c.kind='push_api' AND c.state IN ('draft','active') AND s.state='active'
    FOR UPDATE OF k`,[token[2]])).rows[0];
  if(!timingSafeEqual(digest(token[1]!),key?.key_hash??Buffer.alloc(32))||!key)throw new AppError('unauthorized',401);
  const usage=await db.query(`UPDATE ingestion_keys SET last_used_at=now(),window_start=date_trunc('minute',now()),
    requests=CASE WHEN window_start=date_trunc('minute',now()) THEN requests+1 ELSE 1 END WHERE id=$1 RETURNING requests`,[key.id]);
  if(usage.rows[0].requests>60)throw new AppError('rate_limited',429);
  return {keyId:key.id,sourceId:key.source_id,seller:key.seller_id};
}

export function registerIngest(app:FastifyInstance,pool:Pool,scope:Scope){
  const keys=new WeakMap<FastifyRequest,Awaited<ReturnType<typeof authenticate>>>();
  const onRequest=async(req:FastifyRequest)=>{keys.set(req,await scoped(pool,scope,db=>authenticate(db,req)))};
  // One shop's requests wait for each other here, not on connections that every other shop needs.
  const turns=new Map<string,Promise<unknown>>();
  async function withSource<T>(req:FastifyRequest,run:(db:PoolClient,source:Record<string,any>)=>Promise<T>){
    const {seller,sourceId,keyId}=keys.get(req)!;
    const before=turns.get(seller)??Promise.resolve();
    const turn=before.catch(()=>{}).then(()=>scoped(pool,scope,async db=>{
      await lockShop(db,scope,seller);
      const source=(await db.query(`SELECT c.* FROM catalog_sources c JOIN ingestion_keys k ON c.id=k.source_id
        WHERE c.id=$1 AND c.seller_id=$2 AND k.id=$3 AND k.revoked_at IS NULL AND c.state IN ('draft','active')
        FOR UPDATE OF c FOR SHARE OF k`,[sourceId,seller,keyId])).rows[0];
      if(!source)throw new AppError('unauthorized',401);
      return run(db,source);
    }));
    turns.set(seller,turn);
    try{return await turn}finally{if(turns.get(seller)===turn)turns.delete(seller)}
  }
  // Room for 10,000 tombstones of 120 characters. The key is verified before the body is read.
  app.post(root,{onRequest,bodyLimit:4194304},async(req,reply)=>withSource(req,async(db,c)=>{
    const key=z.string().regex(/^[!-~]{1,128}$/).parse(req.headers['idempotency-key']);
    const body=manifest.parse(req.body);
    if(body.mode==='full_snapshot'&&body.tombstones)throw new AppError('invalid_tombstone');
    const hash=digest(JSON.stringify(body)).toString('hex');
    let row=(await db.query('SELECT * FROM ingest_snapshots WHERE source_id=$1 AND idempotency_key=$2',[c.id,key])).rows[0];
    if(row&&row.request_hash!==hash)throw new AppError('idempotency_conflict',409);
    if(!row){
      try{observationTime(body.observed_at)}catch{throw new AppError('invalid_observation')}
      if(body.mode==='partial'&&(!c.authoritative||await missingBaseline(db,c.id,body.revision)))throw new AppError('full_baseline_required',409);
      const counts=(await db.query(`SELECT max(revision) AS latest,count(*) FILTER(WHERE state='open' AND expires_at>now() AND source_config_version=$2) AS open
        FROM ingest_snapshots WHERE source_id=$1`,[c.id,c.config_version])).rows[0];
      if(body.revision<=Math.max(Number(c.last_revision??-1),Number(counts.latest??-1)))throw new AppError('stale_revision',409);
      if(Number(counts.open)>=3)throw new AppError('too_many_open_snapshots',429);
      row=(await db.query(`INSERT INTO ingest_snapshots(tenant_id,environment,source_id,source_config_version,origin,idempotency_key,
        request_hash,mode,revision,observed_at,total,tombstones) VALUES($1,$2,$3,$4,'push_api',$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [scope.tenant,scope.environment,c.id,c.config_version,key,hash,body.mode,body.revision,body.observed_at,body.total,JSON.stringify(body.tombstones??[])])).rows[0];
    }
    reply.code(201);
    return {snapshot_id:row.id,state:'open',expires_at:row.expires_at};
  }));
  async function snapshot(db:PoolClient,req:FastifyRequest,c:Record<string,any>){
    const {id}=z.object({id:identifier}).parse(req.params);
    const row=(await db.query("SELECT *,expires_at<=now() AS expired FROM ingest_snapshots WHERE id=$1 AND source_id=$2 FOR UPDATE",[id,c.id])).rows[0];
    if(!row)throw new AppError('snapshot_not_found',404);
    if(row.state==='open'){
      if(row.expired)throw new AppError('upload_expired',409);
      if(c.config_version!==row.source_config_version)throw new AppError('source_superseded',409);
    }
    return row;
  }
  // Status polling takes no lock, so it never waits for a running activation.
  app.get(root+'/:id',{onRequest},async req=>{
    const {id}=z.object({id:identifier}).parse(req.params);
    const row=await scoped(pool,scope,async db=>(await db.query('SELECT * FROM ingest_snapshots WHERE id=$1 AND source_id=$2',[id,keys.get(req)!.sourceId])).rows[0]);
    if(!row)throw new AppError('snapshot_not_found',404);
    return status(row);
  });
  app.addContentTypeParser('application/x-ndjson',{parseAs:'buffer'},(_req,body,done)=>done(null,body));
  app.put(root+'/:id/parts/:n',{onRequest,bodyLimit:1048576},async req=>withSource(req,async(db,c)=>{
    const s=await snapshot(db,req,c);
    const {n}=z.object({n:z.coerce.number().int().min(1).max(10000)}).parse(req.params);
    if(!Buffer.isBuffer(req.body))throw new AppError('ndjson_required',415);
    const hash=digest(req.body).toString('hex');
    const old=(await db.query('SELECT content_hash FROM ingest_parts WHERE snapshot_id=$1 AND n=$2',[s.id,n])).rows[0];
    if(old&&old.content_hash!==hash)throw new AppError('part_conflict',409);
    if(!old){
      if(s.state!=='open')throw new AppError('upload_closed',409);
      const rows=decodePart(req.body,Number(s.revision));
      const count=await db.query('SELECT sum(jsonb_array_length(rows)) AS n FROM ingest_parts WHERE snapshot_id=$1',[s.id]);
      if(Number(count.rows[0].n)+rows.length>s.total)throw new AppError('count_mismatch',409);
      await db.query('INSERT INTO ingest_parts VALUES($1,$2,$3,$4,$5,$6)',[scope.tenant,scope.environment,s.id,n,hash,JSON.stringify(rows)]);
    }
    return {part:n};
  }));
  app.post(root+'/:id/commit',{onRequest},async(req,reply)=>withSource(req,async(db,c)=>{
    const {parts}=z.strictObject({parts:z.int().min(0).max(10000)}).parse(req.body);
    const s=await snapshot(db,req,c);
    reply.code(202);
    if(s.state==='expired')throw new AppError('upload_expired',409);
    if(s.state!=='open')return status(s);
    if(c.last_revision!=null&&Number(s.revision)<=Number(c.last_revision))throw new AppError('stale_revision',409);
    if(s.mode==='partial'&&(!c.authoritative||await missingBaseline(db,c.id,Number(s.revision))))throw new AppError('full_baseline_required',409);
    const chunks=(await db.query('SELECT * FROM ingest_parts WHERE snapshot_id=$1 ORDER BY n',[s.id])).rows;
    if(parts!==chunks.length||chunks.some((p,i)=>p.n!==i+1))throw new AppError('parts_not_contiguous',409);
    const rows=chunks.flatMap(p=>p.rows);
    if(rows.length!==s.total)throw new AppError('count_mismatch',409);
    const ids=[...s.tombstones,...rows.map(row=>sourceIdentity(row))];
    if(new Set(ids).size!==ids.length)throw new AppError('duplicate_variant',409);
    const hash=digest(JSON.stringify([s.request_hash,chunks.map(p=>p.content_hash)])).toString('hex');
    if(!c.authoritative){
      const pending=await db.query(`SELECT FROM ingest_snapshots WHERE source_id=$1 AND source_config_version=$2
        AND state IN ('staged','previewed','queued','blocked')`,[c.id,c.config_version]);
      if(pending.rowCount)throw new AppError('baseline_pending',409);
      await db.query("UPDATE ingest_snapshots SET state='staged',outcome_code='awaiting_mapping',content_hash=$2 WHERE id=$1",[s.id,hash]);
      return {snapshot_id:s.id,state:'staged',reason:'awaiting_mapping'};
    }
    const mapping=await db.query('SELECT id FROM mappings WHERE source_id=$1 AND seller_id=$2 ORDER BY approved_at DESC LIMIT 1',[c.id,c.seller_id]);
    if(!mapping.rowCount)throw new AppError('mapping_not_approved',409);
    await db.query(`INSERT INTO jobs(tenant_id,environment,mapping_id,seller_id,source_id,source_config_version,snapshot_ref)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,[scope.tenant,scope.environment,mapping.rows[0].id,c.seller_id,c.id,c.config_version,s.id]);
    await db.query("UPDATE ingest_snapshots SET state='queued',content_hash=$2 WHERE id=$1",[s.id,hash]);
    return {snapshot_id:s.id,state:'queued'};
  }));
}

// PostgreSQL stores neither a NUL character nor half of a surrogate pair.
export function storable(text:string){return !/[\0\p{Surrogate}]/u.test(text)}
// The same for every text inside a JSON body.
export function storableBody(body:unknown){
  // A list instead of recursion: a small body can be nested deeper than the stack.
  const left=[body];
  while(left.length){
    const value=left.pop();
    if(typeof value==='string'&&!storable(value))return false;
    if(!value||typeof value!=='object'||Buffer.isBuffer(value))continue;
    for(const [key,inner] of Object.entries(value)){if(!storable(key))return false;left.push(inner)}
  }
  return true;
}
function decodePart(data:Buffer,revision:number){
  let rows;
  try{
    const lines=new TextDecoder('utf-8',{fatal:true}).decode(data).split(/\r?\n/);
    if(lines.at(-1)==='')lines.pop();
    if(!lines.length||lines.length>1000)throw new Error();
    rows=lines.map(line=>{
      const row=JSON.parse(line,(key,value)=>{
        if(!storable(key)||typeof value==='string'&&!storable(value))throw new Error();
        return value;
      });
      const id=sourceIdentity(row);
      // Keep only a validated row or the identity needed for quarantine.
      const result=SourceItemSchema.safeParse(row);
      return result.success?result.data:{ma_bien_the:id};
    });
  }catch{throw new AppError('invalid_part')}
  // Activation would reject the whole snapshot for this. Say so while the part can still be corrected.
  if(rows.some(row=>'revision' in row&&row.revision>revision))throw new AppError('inconsistent_revision');
  return rows;
}
