import type {Pool} from 'pg';
import {defaultMapping,observationSchema,observationTime,type Scope} from '../../../packages/contracts/catalog.ts';
import {fileFields,fileLimits,parseCsv,type FileError} from '../../../packages/contracts/catalog-file.ts';
import {AppError} from '../../../packages/contracts/errors.ts';
import {z} from 'zod';
import {activate,type FeedState} from '../../api/catalog.ts';
import {compareFile,fileSnapshot} from '../../api/catalog-file.ts';
import {reading,type ResolvedSource} from '../../api/catalog-sources.ts';
import {scoped} from '../../api/db.ts';
import {storableBody} from '../../api/ingest.ts';
import {readFeed} from '../../api/retailer.ts';
import {lockedCatalog} from '../../api/source-approval.ts';
import {logRun} from '../../api/sync-runs.ts';

export type FeedSource=Extract<ResolvedSource,{kind:'file_feed'}>;
export type FeedFile={headers:string[];errors:FileError[];format:'csv'|'json'};
// rows: the row number, then the cells of a CSV row or the one object of a JSON row.
export type Feed={file:FeedFile;rows:[number,...unknown[]][];total:number;observed?:string;
  // The file itself says how many rows it has, and it has them.
  complete:boolean};

const JsonFeed=z.union([z.array(z.unknown()),z.object({observed_at:z.string().optional(),total:z.number().int().min(0).optional(),items:z.array(z.unknown())})]);
export function parseFeed(body:Buffer,observedColumn?:string):Feed{
  let text:string;
  if(body.length>fileLimits.bytes)throw new AppError('file_too_large',413);
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(body)}catch{throw new AppError('file_encoding')}
  if(!/^\s*[[{]/.test(text)){
    const csv=parseCsv(text);
    let observed:string|undefined;
    if(observedColumn){
      const at=csv.headers.indexOf(observedColumn);
      if(at<0)throw new AppError('observed_column_missing');
      const times=new Set(csv.rows.map(r=>r.cells[at]));
      // One export has one time. Rows from different exports cannot be dated together.
      if(times.size>1)throw new AppError('inconsistent_observation');
      [observed]=times;
    }
    return {file:{headers:csv.headers,errors:csv.errors,format:'csv'},rows:csv.rows.map(r=>[r.row,...r.cells]),total:csv.rows.length+csv.errors.length,observed,complete:false};
  }
  let json:unknown;
  try{json=JSON.parse(text)}catch{throw new AppError('invalid_source_json')}
  const parsed=JsonFeed.safeParse(json);
  if(!parsed.success)throw new AppError('invalid_source_json');
  const {items,total,observed_at}:{items:unknown[];total?:number;observed_at?:string}=Array.isArray(parsed.data)?{items:parsed.data}:parsed.data;
  if(total!==undefined&&total!==items.length)throw new AppError('incomplete_snapshot');
  if(!items.length)throw new AppError('file_empty');
  if(items.length>fileLimits.rows)throw new AppError('too_many_rows');
  const rows:Feed['rows']=[],errors:FileError[]=[];
  for(const [i,item] of items.entries()){
    if(Buffer.byteLength(JSON.stringify(item))>fileLimits.rowBytes)errors.push({row:i+1,code:'row_too_long'});
    else if(!storableBody(item))errors.push({row:i+1,code:'invalid_value'});
    else rows.push([i+1,item]);
  }
  return {file:{headers:[...fileFields],errors,format:'json'},rows,total:items.length,observed:observed_at,complete:total!==undefined};
}

export type Fetched=Feed&{receivedAt:Date;etag?:string;lastModified?:string};
// Undefined: the server says nothing changed since the fetch these validators came from.
export async function fetchFeed({config,secret}:FeedSource,known:Pick<FeedState,'etag'|'lastModified'>|undefined,read=readFeed,timeout?:number):Promise<Fetched|undefined>{
  const authorization=secret?.authorization;
  const answer=await read(new URL(config.url),{authorization,etag:known?.etag,lastModified:known?.lastModified},timeout);
  if(!answer.modified)return undefined;
  const receivedAt=new Date();
  const feed=parseFeed(answer.body,config.observedColumn),{etag,lastModified}=answer;
  // A server may echo what it was sent. Nothing of the credential may reach previews or storage, however the file spelled it.
  const kept=JSON.stringify([feed.file.headers,feed.rows,feed.observed,etag,lastModified]);
  for(const value of [authorization,authorization?.split(' ').at(-1)])
    if(value&&value.length>=8&&kept.includes(JSON.stringify(value).slice(1,-1)))throw new AppError('source_response_rejected',502);
  // An HTTP date says when a file was published. Only an exporter we have checked sets it to the time the data was read.
  if(feed.observed===undefined&&config.exporterSetsLastModified&&lastModified){
    const at=Date.parse(lastModified);
    if(Number.isFinite(at))feed.observed=new Date(at).toISOString();
  }
  if(feed.observed!==undefined)try{observationTime(observationSchema.parse(feed.observed),receivedAt.getTime());feed.observed=new Date(feed.observed).toISOString()}
  catch{throw new AppError('invalid_observation')}
  // A removed product never comes back under its ID, so a replacement must prove that it is the whole list.
  if(config.mode==='full_snapshot'&&!feed.complete)throw new AppError('full_needs_total');
  return {...feed,receivedAt,etag,lastModified};
}

type Job={id:string;lease:string;mapping_id:string;source_config_version:number;started_at:Date;total?:number};
export async function runFeed(pool:Pool,scope:Scope,job:Job,source:FeedSource,generation:number,shop:{id:string;name:string},read?:typeof readFeed){
  const {feed:saved,standard}=await scoped(pool,scope,async db=>(await db.query('SELECT feed,(SELECT definition=$3::jsonb FROM mappings WHERE id=$2) AS standard FROM catalog_sources WHERE id=$1',
    [source.id,job.mapping_id,defaultMapping])).rows[0]) as {feed:FeedState|null;standard:boolean};
  // The columns were confirmed on a preview and the rows already carry the contract's names. Another mapping would give them another meaning.
  if(!standard)throw new AppError('standard_mapping_required',409);
  const how=reading(source.config),known=saved?.reading===how?saved:undefined;
  const feed=await fetchFeed(source,known,read);
  const same=async(validators:Partial<FeedState>)=>scoped(pool,scope,async db=>{
    const locked=await db.query(`SELECT FROM catalog_sources WHERE id=$1 AND config_version=$2 AND authoritative AND state='active' FOR UPDATE`,[source.id,source.configVersion]);
    if(!locked.rowCount)throw new AppError('source_superseded',409);
    const done=await db.query(`UPDATE jobs SET state='succeeded',lease_until=NULL,error_code=NULL WHERE id=$1 AND lease=$2 AND state='running' AND lease_until>clock_timestamp()`,[job.id,job.lease]);
    if(!done.rowCount)throw new AppError('job_lease_lost',409);
    // Only the check moves. Observation, expiry and catalog stay as they are.
    await db.query(`UPDATE catalog_sources SET last_run_at=clock_timestamp(),last_success_at=clock_timestamp(),last_error_code=NULL,feed=feed||$2::jsonb WHERE id=$1`,[source.id,JSON.stringify(validators)]);
    await logRun(db,job.id,{startedAt:job.started_at,outcome:'not_modified',observedAt:known?.observedAt?new Date(known.observedAt):null});
    return {importId:undefined,generation,accepted:0,quarantined:0,notModified:true as const};
  });
  if(!feed)return same({});
  job.total=feed.total;
  const observed=feed.observed??null;
  const {result,revision}=await scoped(pool,scope,async db=>{
    const locked=await lockedCatalog(db,scope,shop.id,source.id,true);
    if(locked.source.config_version!==source.configVersion)throw new AppError('source_superseded',409);
    const result=await compareFile(db,locked,{id:job.id,mode:source.config.mode,observed_at:observed&&new Date(observed),file:feed.file,total:feed.total,rows:feed.rows});
    const highest=(await db.query('SELECT max(revision) AS n FROM ingest_snapshots WHERE source_id=$1',[source.id])).rows[0].n;
    return {result,revision:Math.max(Number(locked.source.last_revision??0),Number(highest??0))+1};
  });
  if(known&&(known.observedAt??null)===observed){
    if(known.rows===result.rows)return same({etag:feed.etag,lastModified:feed.lastModified});
    if(observed)throw new AppError('same_revision_conflict',409);
  }
  if(result.blockers.length)throw Object.assign(new AppError(result.blockers[0]!,409),{rowErrors:result.rowErrors});
  const snapshot=fileSnapshot({mode:source.config.mode,observed_at:observed&&new Date(observed),created_at:feed.receivedAt},result.items,revision,
    {etag:feed.etag,lastModified:feed.lastModified,rows:result.rows,observedAt:observed,reading:how});
  return activate(pool,scope,job.mapping_id,generation,snapshot,{jobId:job.id,token:job.lease,startedAt:job.started_at,total:feed.total,rowErrors:result.rowErrors},shop);
}
