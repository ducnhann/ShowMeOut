import {createHash} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {z} from 'zod';
import type {Scope} from '../../packages/contracts/catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {scoped} from './db.ts';
import {lockShop,sourceAudit,type CatalogSourceRecord,type Registry} from './catalog-sources.ts';
import {describeFile,stageFile} from './catalog-file.ts';
import type {readFeed} from './retailer.ts';
import {checkLimit,sourceProblem} from './shop-source.ts';
import {fetchFeed} from '../worker/connectors/file-feed.ts';

// The Portal waits ten seconds for an answer, and the file still has to be read and stored.
const CHECK_TIMEOUT=6000;
// A shop's scheduled file (P2-01). The check fetches it once, and what it found goes through the same preview and confirmation as
// an uploaded file. Beside a source in use it is a candidate, and only a whole catalog may replace that source (P2-05).
export function registerCatalogFeed(app:FastifyInstance,pool:Pool,scope:Scope,operator:(r:FastifyRequest)=>{seller:string;actor:string},registry?:Registry,read?:typeof readFeed){
  const path='/admin/catalog-feed',admit=checkLimit();
  const need=()=>{if(!registry)throw new AppError('source_registry_unavailable',503);return registry};
  async function current(seller:string){
    const incumbent=await need().incumbent(seller);
    const source=await need().candidate(seller,'file_feed')??(incumbent?.kind==='file_feed'?incumbent:undefined);
    return {replaces:!!incumbent&&incumbent.id!==source?.id,source};
  }
  const shown=(s:CatalogSourceRecord)=>{
    const {url,mode,observedColumn}=s.config as {url:string;mode:'partial'|'full_snapshot';observedColumn?:string};
    return {id:s.id,state:s.state,url,mode,observedColumn:observedColumn??null,refreshSeconds:s.refreshSeconds,hasSecret:s.hasSecret};
  };
  app.get(path,async req=>{
    const {seller}=operator(req);
    z.strictObject({}).parse(req.query);
    const {replaces,source}=await current(seller);
    const file=source&&await scoped(pool,scope,async db=>{
      const s=(await db.query("SELECT * FROM ingest_snapshots WHERE source_id=$1 AND origin='file_feed' ORDER BY created_at DESC LIMIT 1",[source.id])).rows[0];
      return s&&describeFile(db,s);
    });
    return {replaces,source:source?shown(source):null,file:file??null};
  });
  app.put(path,async req=>{
    const {seller,actor}=operator(req);
    const {authorization,refreshSeconds,...config}=z.strictObject({url:z.string().max(2048),mode:z.enum(['partial','full_snapshot']),observedColumn:z.string().max(200).optional(),
      refreshSeconds:z.number().int(),authorization:z.string().max(4096).optional()}).parse(req.body);
    return shown(await need().connect(seller,{kind:'file_feed',config,refreshSeconds,...(authorization?{secret:{authorization}}:{})},actor));
  });
  app.post(path+'/check',async req=>{
    const {seller,actor}=operator(req);
    z.strictObject({}).parse(req.body??{});
    const {source}=await current(seller);
    if(!source)throw new AppError('source_not_configured',409);
    if(source.state!=='draft')throw new AppError('activation_required',409);
    const from=await need().resolveSource(source.id,seller,source.configVersion);
    if(from.kind!=='file_feed')throw new AppError('source_not_configured',409);
    admit(seller);
    let feed:Awaited<ReturnType<typeof fetchFeed>>,errorCode:string|undefined;
    try{feed=await fetchFeed(from,undefined,read,CHECK_TIMEOUT)}
    // What is wrong with the file is said exactly. What is wrong with the server has a few readable causes.
    catch(error){const problem=sourceProblem(error);errorCode=problem==='invalid_snapshot'&&error instanceof AppError&&error.code!=='source_response_rejected'?error.code:problem}
    return scoped(pool,scope,async db=>{
      await lockShop(db,scope,seller);
      const same=(await db.query('SELECT * FROM catalog_sources WHERE id=$1 AND config_version=$2 FOR UPDATE',[source.id,source.configVersion])).rows[0];
      if(!same||same.state!=='draft')throw new AppError('source_superseded',409);
      await sourceAudit(db,scope,source,actor,feed?'test_ok':'test_failed');
      if(!feed)return {ok:false,errorCode:errorCode??'invalid_snapshot'};
      await db.query('INSERT INTO shop_catalogs(tenant_id,environment,seller_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[scope.tenant,scope.environment,seller]);
      const s=await stageFile(db,scope,same,{origin:'file_feed',mode:from.config.mode,observed:feed.observed?new Date(feed.observed):null,total:feed.total,rows:feed.rows,
        hash:createHash('sha256').update(JSON.stringify(feed.rows)).digest('hex'),file:{...feed.file,feed:{etag:feed.etag,lastModified:feed.lastModified}},actor,receivedAt:feed.receivedAt});
      return {ok:true,file:await describeFile(db,s)};
    });
  });
}
