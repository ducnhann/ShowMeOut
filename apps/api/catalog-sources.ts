import {createHash,randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {catalogTTL,defaultMapping,type Scope} from '../../packages/contracts/catalog.ts';
import {FileColumnsSchema} from '../../packages/contracts/catalog-file.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {briefLocks,scoped} from './db.ts';
import {openSecret,sealSecret,type SecretsKey} from './source-secrets.ts';
import type {CatalogSource} from './retailer.ts';
import {stable} from './source-approval.ts';

const url = (file:boolean)=>z.string().max(2048).transform((raw,ctx)=>{
  const u=URL.parse(raw);
  if(!u || u.protocol!=='https:' || u.username || u.password || /[?#\\\s]/.test(raw) ||
    (!file && (!/^https:\/\/[^/]+\/?$/i.test(raw) || u.pathname!=='/')) ||
    /^(localhost\.?|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|\[.*\])$/i.test(u.hostname)){
    ctx.addIssue({code:'custom',message:'invalid_source_url'});return z.NEVER;
  }
  return file?u.href:u.origin;
});
const token=z.string().min(1).max(4096).regex(/^[!-~]+$/);
const manual={descriptiveDays:z.number().int().min(1).max(30).optional()};
const fileColumns={fileColumns:FileColumnsSchema.optional()};
const base={
  refreshSeconds:z.number().int().min(120).max(86400).nullable().optional(),
  state:z.enum(['draft','active','paused','disabled']).optional()
};
export const SourceInput=z.discriminatedUnion('kind',[
  z.strictObject({...base,kind:z.literal('retailer_rest'),config:z.strictObject({origin:url(false)}),secret:z.strictObject({token}).optional()}),
  z.strictObject({...base,kind:z.literal('file_feed'),config:z.strictObject({...manual,...fileColumns,url:url(true),mode:z.enum(['partial','full_snapshot']).default('partial'),
    // The CSV column that holds the export time, the same in every row. exporterSetsLastModified is the super admin's statement about a checked exporter.
    observedColumn:z.string().trim().min(1).max(200).optional(),exporterSetsLastModified:z.literal(true).optional()}),secret:z.strictObject({authorization:z.string().min(1).max(4096).regex(/^[ -~]+$/)}).optional()}),
  z.strictObject({...base,kind:z.literal('kiotviet'),config:z.strictObject({retailer:z.string().regex(/^[\w-]{1,100}$/)}),secret:z.strictObject({clientId:token,clientSecret:token}).optional()}),
  z.strictObject({...base,kind:z.literal('push_api'),config:z.strictObject(manual)}),
  z.strictObject({...base,kind:z.literal('file_upload'),config:z.strictObject({...manual,...fileColumns})})
]);
export type SourceInput=z.infer<typeof SourceInput>;
export type CatalogSourceRecord = Pick<SourceInput,'kind'|'config'> & {
  id:string;sellerId:string;state:NonNullable<SourceInput['state']>;authoritative:boolean;
  configVersion:number;hasSecret:boolean;refreshSeconds:number|null;
  nextRunAt:Date|null;lastRunAt:Date|null;lastSuccessAt:Date|null;lastObservedAt:Date|null;lastRevision:string|null;lastErrorCode:string|null;
};
const columns=`id,seller_id AS "sellerId",kind,state,authoritative,config,config_version AS "configVersion",
  secret_ciphertext IS NOT NULL AS "hasSecret",refresh_seconds AS "refreshSeconds",next_run_at AS "nextRunAt",
  last_run_at AS "lastRunAt",last_success_at AS "lastSuccessAt",last_observed_at AS "lastObservedAt",
  last_revision AS "lastRevision",last_error_code AS "lastErrorCode"`;

const shopMade="EXISTS(SELECT FROM operators o WHERE o.subject=c.created_by AND o.seller_id=c.seller_id AND o.role='operator')";

function interval(input:SourceInput,previous?:CatalogSourceRecord){
  const live=input.kind==='retailer_rest'||input.kind==='kiotviet';
  const scheduled=live||input.kind==='file_feed';
  const value=input.refreshSeconds===undefined ? previous?.refreshSeconds ?? (live?300:scheduled?3600:null) : input.refreshSeconds;
  if(scheduled!==(value!==null) || (live && value!==null && value>catalogTTL.live.commercial/2))throw new AppError('invalid_refresh_interval');
  return value;
}
function identity(input:Pick<SourceInput,'kind'|'config'>){
  const c=input.config;
  return 'origin' in c?c.origin:'url' in c?c.url:'retailer' in c?c.retailer:undefined;
}
// How a feed's file is understood. Its address, its schedule and its credential are not part of that.
export const reading=(config:object)=>{const {url:_,descriptiveDays:__,...rest}=config as Record<string,unknown>;return stable(rest)};
export const aad=(s:Scope,id:string)=>[s.tenant,s.environment,id].join('|');
export async function sourceAudit(db:PoolClient,scope:Scope,source:Pick<CatalogSourceRecord,'id'|'sellerId'|'state'>,actor:string,action:string){
  await db.query(`INSERT INTO platform_events(tenant_id,environment,kind,target,state,reason,actor_hash)
    VALUES($1,$2,'source',$3,$4,$5,$6)`,[scope.tenant,scope.environment,source.sellerId+'/'+source.id,source.state,action,createHash('sha256').update(actor).digest('hex')]);
}
// Only the worker waits for as long as it takes.
export async function lockShop(db:PoolClient,scope:Scope,seller:string,wait=false){
  if(!wait)await briefLocks(db);
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[[scope.tenant,scope.environment,seller].join('|')]);
  const shop=(await db.query("SELECT seller_id AS id,name FROM shops WHERE seller_id=$1 AND state='active' FOR UPDATE",[seller])).rows[0];
  if(!shop)throw new AppError('shop_not_found',404);
  return shop as {id:string;name:string};
}

export type ResolvedSource = SourceInput & {id:string;configVersion:number;sellerId:string;localDemo?:true};
export type SourceResolver = {resolveSource(id:string,seller:string,version?:number):Promise<ResolvedSource>};
export function staticResolver(shared?:CatalogSource,shops:Record<string,CatalogSource>={}):SourceResolver{
  return {async resolveSource(id,seller,version=1){
    const source=seller?Object.hasOwn(shops,seller)&&shops[seller]:shared;
    if(!source)throw new AppError('source_not_configured',409);
    return resolved({id,sellerId:seller,configVersion:version,kind:'retailer_rest',config:{origin:source.origin},secret:{token:source.token}});
  }};
}
function resolved(value:ResolvedSource):ResolvedSource{
  return Object.defineProperty(value,'secret',{enumerable:false,value:'secret' in value?value.secret:undefined});
}
export function registryResolver(pool:Pool,scope:Scope,keys:SecretsKey,demos:Record<string,CatalogSource>={}){
  // Only the local launcher supplies this per-process map. Never infer trust from a submitted URL.
  const demoFor=(seller:string)=>scope.environment!=='production' && Object.hasOwn(demos,seller)?demos[seller]:undefined;
  async function seedDemo(db:PoolClient,seller:string){
    const demo=demoFor(seller);
    if(!demo)return;
    if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(demo.origin))throw new AppError('invalid_demo_origin');
    const rows=(await db.query('SELECT id,authoritative,created_by FROM catalog_sources WHERE seller_id=$1 ORDER BY id FOR UPDATE',[seller])).rows;
    const prior=rows.find(s=>s.authoritative);
    if(prior?!['static-fixture','local-demo'].includes(prior.created_by):rows.length>0)return;
    const id=prior?.id??randomUUID();
    const box=sealSecret({token:demo.token},keys,aad(scope,id));
    const args=[scope.tenant,scope.environment,seller,id,{origin:demo.origin},box.ciphertext,box.keyId];
    const source=(await db.query<CatalogSourceRecord>(prior?
      `UPDATE catalog_sources SET config=$5,secret_ciphertext=$6,secret_key_id=$7,config_version=config_version+1,
        created_by='local-demo',refresh_seconds=300,next_run_at=NULL,updated_at=now()
        WHERE (tenant_id,environment,seller_id,id)=($1,$2,$3,$4) RETURNING ${columns}`:
      `INSERT INTO catalog_sources(tenant_id,environment,seller_id,id,config,secret_ciphertext,secret_key_id,
        kind,state,authoritative,refresh_seconds,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,'retailer_rest','active',true,300,'local-demo')
        RETURNING ${columns}`,args)).rows[0]!;
    await db.query('INSERT INTO shop_catalogs(tenant_id,environment,seller_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',args.slice(0,3));
    await db.query(`INSERT INTO mappings(tenant_id,environment,seller_id,source_id,definition,approved_by)
      SELECT $1,$2,$3,$4,$5,'local-demo' WHERE NOT EXISTS(SELECT FROM mappings WHERE source_id=$4)`,
      [scope.tenant,scope.environment,seller,id,defaultMapping]);
    await sourceAudit(db,scope,source,'local-demo',prior?'demo_restart':'demo_seed');
  }
  async function getSource(seller:string,id?:string,active=false){
    return scoped(pool,scope,async db=>(await db.query<CatalogSourceRecord>(`SELECT ${columns} FROM catalog_sources
      WHERE seller_id=$1 AND created_by<>'static-fixture' AND ($2::uuid IS NULL OR id=$2) AND (NOT $3 OR (authoritative AND state='active'))
      -- A key or a file creates its own draft. Neither may hide the connection that is working or being set up.
      ORDER BY (state='draft' AND created_by<>'migration-017' AND kind NOT IN ('push_api','file_upload','file_feed')) DESC,authoritative DESC,updated_at DESC,id LIMIT 1`,[seller,id??null,active])).rows[0]);
  }
  // The connection a shop is setting up. Beside a source in use that is only the shop's own: ShowMeOut's drafts are its own preparations.
  async function candidate(seller:string,kind:'retailer_rest'|'file_feed'){
    return scoped(pool,scope,async db=>(await db.query<CatalogSourceRecord>(`SELECT ${columns} FROM catalog_sources c WHERE seller_id=$1 AND kind=$2 AND state='draft'
      AND (${shopMade} OR NOT EXISTS(SELECT FROM catalog_sources i WHERE i.seller_id=$1 AND i.authoritative))
      ORDER BY created_by<>'migration-017' DESC,updated_at DESC,id LIMIT 1`,[seller,kind])).rows[0]);
  }
  async function save(seller:string,raw:unknown,actor:string,id?:string,expected?:number){
    return scoped(pool,scope,async db=>{
      await lockShop(db,scope,seller);
      return write(db,seller,raw,actor,id,expected);
    });
  }
  // The shop's own adapter or feed: its first source, or the one it prepares to replace the source in use, which keeps running.
  // Everything is decided under the shop lock, where no import can make a source active.
  async function connect(seller:string,raw:unknown,actor:string){
    const input=SourceInput.parse(raw);
    return scoped(pool,scope,async db=>{
      await lockShop(db,scope,seller);
      const rows=(await db.query<CatalogSourceRecord&{changed:Date;own:boolean}>(`SELECT ${columns},updated_at AS changed,${shopMade} AS own FROM catalog_sources c WHERE seller_id=$1
        AND (authoritative OR kind IN ('retailer_rest','file_feed') AND (state='draft' OR state='disabled' AND last_revision IS NOT NULL)) ORDER BY id FOR UPDATE`,[seller])).rows;
      const matches=rows.filter(s=>s.kind===input.kind&&identity(s)===identity(input)),used=rows.find(s=>s.authoritative);
      // The feed in use keeps its address, and write() keeps how it is read. Its credential and its schedule may change.
      const running=matches.find(s=>s.authoritative);
      if(running&&running.kind!=='file_feed')throw new AppError('source_in_use',409);
      const drafts=rows.filter(s=>s.state==='draft'&&(!used||s.own));
      // ShowMeOut's staff may have left several drafts of this address. The newest one that has a token is the one in use.
      const newest=(list:typeof rows)=>list.sort((a,b)=>Number(b.hasSecret)-Number(a.hasSecret)||b.changed.getTime()-a.changed.getTime())[0];
      // An address the shop used before comes back with its history, so it cannot bring older data as if it were new.
      const same=running??newest(drafts.filter(s=>matches.includes(s)))??newest(matches.filter(s=>s.state==='disabled')),secret='secret' in input&&input.secret;
      // Another address is another source. It never inherits the saved token.
      if(input.kind==='retailer_rest'&&!secret&&!same?.hasSecret)throw new AppError('source_credentials_missing');
      // Saved columns and a super admin's statement about the exporter stay with the address they were made for.
      if(input.kind==='file_feed'&&same){
        const {fileColumns,exporterSetsLastModified,descriptiveDays}=same.config as typeof input.config;
        input.config={...(fileColumns?{fileColumns}:{}),...(exporterSetsLastModified?{exporterSetsLastModified}:{}),...(descriptiveDays?{descriptiveDays}:{}),...input.config};
      }
      // An older draft may have no address at all, so it is switched off without reading its settings.
      // Changing the feed in use says nothing about the draft that may replace it.
      for(const old of running?[]:drafts)if(old!==same){
        await db.query("UPDATE catalog_sources SET state='disabled',config_version=config_version+1,updated_at=now() WHERE id=$1",[old.id]);
        await sourceAudit(db,scope,{...old,state:'disabled'},actor,'update');
      }
      // A source that returns is this shop's draft now, whoever made it first.
      if(same?.state==='disabled')await db.query('UPDATE catalog_sources SET created_by=$2,review=NULL WHERE id=$1',[same.id,actor]);
      return write(db,seller,same?.state==='disabled'?{...input,state:'draft'}:input,actor,same?.id,same?.configVersion);
    });
  }
  // The caller holds the shop lock.
  async function write(db:PoolClient,seller:string,raw:unknown,actor:string,id?:string,expected?:number){
      const input=SourceInput.parse(raw);
      const prev=id?(await db.query<CatalogSourceRecord>(`SELECT ${columns} FROM catalog_sources WHERE seller_id=$1 AND id=$2 FOR UPDATE`,[seller,id])).rows[0]:undefined;
      if(id&&!prev)throw new AppError('source_not_found',404);
      if(prev && expected!==prev.configVersion)throw new AppError('source_superseded',409);
      if(prev && (prev.kind!==input.kind||identity(input)!==identity(prev)))throw new AppError('replacement_required',409);
      const state=input.state??prev?.state??'draft';
      // How a running feed is read was confirmed on a preview. Another way of reading it needs its own.
      if(prev?.authoritative&&input.kind==='file_feed'&&reading(prev.config)!==reading(input.config))throw new AppError('activation_required',409);
      if(state==='active' && (!prev?.authoritative||!prev.hasSecret && ['retailer_rest','kiotviet'].includes(input.kind)) ||
        prev?.authoritative && !['active','paused'].includes(state))throw new AppError('activation_required',409);
      const uuid=prev?.id??randomUUID(),refresh=interval(input,prev);
      const box='secret' in input&&input.secret?sealSecret(input.secret,keys,aad(scope,uuid)):undefined;
      const args=[scope.tenant,scope.environment,uuid,seller,input.kind,input.config,state,refresh,box?.ciphertext,box?.keyId];
      const saved=(await db.query<CatalogSourceRecord>(prev?
        `UPDATE catalog_sources SET config=$6,state=$7,refresh_seconds=$8,config_version=config_version+1,updated_at=now(),
          next_run_at=CASE WHEN $7='active' AND $8::integer IS NOT NULL THEN now() END,
          secret_ciphertext=coalesce($9,secret_ciphertext),secret_key_id=coalesce($10,secret_key_id)
          WHERE (tenant_id,environment,id,seller_id,kind)=($1,$2,$3,$4,$5) RETURNING ${columns}`:
        `INSERT INTO catalog_sources(tenant_id,environment,id,seller_id,kind,config,state,refresh_seconds,secret_ciphertext,secret_key_id,created_by)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING ${columns}`,prev?args:[...args,actor])).rows[0]!;
      await sourceAudit(db,scope,saved,actor,prev?'update':'create');
      return saved;
  }
  async function resolveSource(id:string,seller:string,version?:number):Promise<ResolvedSource>{
    return scoped(pool,scope,async db=>{
      const row=(await db.query('SELECT id,config_version,kind,config,secret_ciphertext,secret_key_id,state,created_by FROM catalog_sources WHERE id=$1 AND seller_id=$2',[id,seller])).rows[0];
      if(!row)throw new AppError('source_not_found',404);
      if(!['draft','active'].includes(row.state)||version!==undefined&&row.config_version!==version)throw new AppError('source_superseded',409);
      const secret=row.secret_ciphertext?openSecret({keyId:row.secret_key_id,ciphertext:row.secret_ciphertext},keys,aad(scope,row.id)):undefined;
      if(row.created_by==='local-demo'){
        const demo=demoFor(seller);
        if(!demo||row.kind!=='retailer_rest'||demo.origin!==row.config.origin||demo.token!==secret?.token)
          throw new AppError('source_not_configured',409);
        return resolved({id:row.id,sellerId:seller,configVersion:row.config_version,kind:'retailer_rest',
          config:{origin:demo.origin},secret:{token:demo.token},localDemo:true});
      }
      const input=SourceInput.parse({kind:row.kind,config:row.config,...(secret?{secret}:{})});
      return resolved({...input,id:row.id,sellerId:seller,configVersion:row.config_version});
    });
  }
  const incumbent=(seller:string)=>scoped(pool,scope,async db=>(await db.query<CatalogSourceRecord>(`SELECT ${columns} FROM catalog_sources WHERE seller_id=$1 AND authoritative`,[seller])).rows[0]);
  return {
    getSource,resolveSource,seedDemo,connect,candidate,
    // What a shop's own pages are about: the adapter it is setting up, otherwise the source in use. ShowMeOut's draft beside a source in use needs its ID.
    shopSource:async(seller:string,id?:string)=>id?getSource(seller,id):await candidate(seller,'retailer_rest')??await getSource(seller,(await incumbent(seller))?.id),
    incumbent,
    activeSource:(seller:string)=>getSource(seller,undefined,true),
    createSource:(seller:string,input:unknown,actor:string)=>save(seller,input,actor),
    updateSource:(source:CatalogSourceRecord,input:unknown,actor:string)=>save(source.sellerId,input,actor,source.id,source.configVersion),
    setState:(s:CatalogSourceRecord,state:CatalogSourceRecord['state'],actor:string)=>save(s.sellerId,{kind:s.kind,config:s.config,state},actor,s.id,s.configVersion),
    dueSources:(now:Date,limit:number)=>scoped(pool,scope,async db=>(await db.query<CatalogSourceRecord>(`SELECT ${columns} FROM catalog_sources c
      WHERE authoritative AND state='active' AND refresh_seconds IS NOT NULL AND coalesce(next_run_at,'-infinity')<=$1
        AND EXISTS(SELECT FROM shops s WHERE s.seller_id=c.seller_id AND s.state='active')
      ORDER BY next_run_at NULLS FIRST,id LIMIT $2`,[now,limit])).rows),
    recordRun:(id:string,run:{ok:boolean;version:number;startedAt:Date;errorCode?:string;observedAt?:Date;revision?:number})=>
      scoped(pool,scope,async db=>{
        // Accepted revision and observation belong exclusively to the activation transaction.
        await db.query(`UPDATE catalog_sources SET last_run_at=$3,last_success_at=CASE WHEN $4 THEN $3 ELSE last_success_at END,last_error_code=$5
          WHERE id=$1 AND config_version=$2 AND (last_run_at IS NULL OR last_run_at<$3)`,
          [id,run.version,run.startedAt,run.ok,run.ok?null:run.errorCode??'source_error']);
      })
  };
}
export type Registry=ReturnType<typeof registryResolver>;

export const healthStates=['never_synced','paused','failing','expired','stale','degraded','healthy'] as const;
export type HealthState=typeof healthStates[number];
// A change into one of these is worth interrupting someone for.
export const alertStates:readonly HealthState[]=['failing','expired','stale'];
const MANUAL_CADENCE=168*3600;
export const SourceHealthSchema=z.strictObject({
  // Whether reading works and what shoppers can see are separate questions. status answers with the more serious one first.
  status:z.enum(healthStates).nullable(),failedAttempts:z.number().int().min(0).max(3),overdue:z.boolean(),
  alert:z.strictObject({status:z.enum(healthStates),since:z.iso.datetime()}).nullable(),
  kind:z.enum(['retailer_rest','push_api','file_upload','file_feed','kiotviet']).nullable(),
  state:z.enum(['not_configured','draft','active','paused','disabled']),
  lastSuccessAt:z.iso.datetime().nullable(),lastObservedAt:z.iso.datetime().nullable(),
  lastErrorCode:z.string().max(120).nullable(),nextRunAt:z.iso.datetime().nullable(),
  offers:z.strictObject({total:z.number().int(),commercialFresh:z.number().int(),commercialStale:z.number().int(),descriptiveExpired:z.number().int()})
});
export type SourceHealth=z.infer<typeof SourceHealthSchema>;

// One scoped query serves both the platform list and a single shop. Include hidden offers and exclude tombstones.
export async function sourceHealth(db:PoolClient,sellers:string[]){
  return new Map((await healthRows(db,sellers)).map(r=>[r.seller,r.health]));
}
export async function healthRows(db:PoolClient,sellers:string[]){
  const result=await db.query(`WITH chosen AS (
      SELECT DISTINCT ON (seller_id) seller_id,id,authoritative,kind,state,last_run_at,last_success_at,last_observed_at,last_error_code,next_run_at,
        refresh_seconds,health_status,health_since
      FROM catalog_sources WHERE seller_id=ANY($1::text[])
      ORDER BY seller_id,authoritative DESC,(state='draft') DESC,updated_at DESC,id
    ), counts AS (
      SELECT split_part(source_id,':',2) AS seller_id,count(*)::int AS total,
        count(*) FILTER(WHERE commercial_expires_at>now())::int AS fresh,
        count(*) FILTER(WHERE descriptive_expires_at<=now())::int AS expired
      FROM variants WHERE tombstone_revision IS NULL AND starts_with(source_id,'shop:')
        AND split_part(source_id,':',2)=ANY($1::text[]) GROUP BY 1
    ) SELECT s.seller_id,c.id,c.authoritative,c.kind,c.state,c.last_run_at,c.last_success_at,c.last_observed_at,c.last_error_code,c.next_run_at,
      c.health_status,c.health_since,n.total,n.fresh,n.expired,f.failed,
      c.state='active' AND coalesce(c.last_success_at,'-infinity')<now()-coalesce(2*c.refresh_seconds,$2)*interval '1 second' AS overdue
    FROM shops s LEFT JOIN chosen c USING(seller_id) LEFT JOIN counts n USING(seller_id)
    -- Attempts in a row that failed, newest first, up to three. Work that another decision cancelled says nothing about the source,
    -- and neither does a feed that returned to contents it had before.
    LEFT JOIN LATERAL (SELECT coalesce(min(n) FILTER(WHERE NOT bad)-1,count(*))::int AS failed FROM (
        SELECT row_number() OVER(ORDER BY r.started_at DESC,r.finished_at DESC) AS n,r.outcome IN ('failed','rejected') AS bad FROM sync_runs r
        WHERE r.seller_id=c.seller_id AND r.source_id=c.id AND r.job_id IS NOT NULL
          AND coalesce(r.error_code,'') NOT IN ('source_superseded','job_lease_lost','snapshot_out_of_order','undated_replay')
        ORDER BY r.started_at DESC,r.finished_at DESC LIMIT 3) last) f ON true
    WHERE s.seller_id=ANY($1::text[])`,[sellers,MANUAL_CADENCE]);
  return result.rows.map(r=>{
    const total=r.total??0,stale=total-(r.fresh??0),expired=r.expired??0;
    const status:HealthState|null=!r.kind?null:['paused','disabled'].includes(r.state)?'paused':!r.last_run_at?'never_synced':r.failed>=3?'failing':
      total&&expired===total?'expired':stale*2>total?'stale':stale||r.overdue||!r.last_success_at?'degraded':'healthy';
    const alert=status&&alertStates.includes(status)&&r.health_status===status?{status,since:r.health_since.toISOString()}:null;
    return {seller:r.seller_id as string,sourceId:r.id as string|null,watched:!!r.authoritative,status,stored:r.health_status as string|null,health:SourceHealthSchema.parse({
    status,failedAttempts:r.failed??0,overdue:!!r.overdue&&!!r.last_run_at,alert,
    kind:r.kind,state:r.state??'not_configured',lastSuccessAt:r.last_success_at?.toISOString()??null,
    lastObservedAt:r.last_observed_at?.toISOString()??null,lastErrorCode:r.last_error_code,nextRunAt:r.next_run_at?.toISOString()??null,
    offers:{total,commercialFresh:r.fresh??0,commercialStale:stale,descriptiveExpired:expired}
  })}});
}
