import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {z} from 'zod';
import {defaultMapping,MappingSchema,SourcePageSchema,type Mapping,type Scope} from '../../packages/contracts/catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {briefLocks,scoped} from './db.ts';
import {sourceAudit,type CatalogSourceRecord,type Registry} from './catalog-sources.ts';
import {compareSnapshot} from './platform-sources.ts';
import {fetchSnapshot,readJson} from './retailer.ts';

export const sourceProblems=['unauthorized','unreachable','timeout','invalid_snapshot','missing_fields'] as const;
export type SourceProblem=typeof sourceProblems[number];
// What went wrong while reading a source, in words a shop can act on. Nothing the source sent is repeated.
export function sourceProblem(error:unknown):SourceProblem{
  const {name,code}=(error??{}) as {name?:unknown;code?:unknown};
  if(code==='source_unauthorized')return 'unauthorized';
  if(name==='TimeoutError'||name==='AbortError'||code==='ETIMEDOUT')return 'timeout';
  if(error instanceof AppError)return ['private_source_address','https_required','unsafe_source_url'].includes(error.code)?'unreachable':'invalid_snapshot';
  // Node names DNS, connection and certificate failures with a code.
  return typeof code==='string'&&/^[A-Z_0-9]+$/.test(code)?'unreachable':'invalid_snapshot';
}
const fieldsOf=(items:unknown[])=>new Set(items.flatMap(row=>row&&typeof row==='object'&&!Array.isArray(row)?Object.keys(row):[]));
const missing=(items:unknown[],mapping:Mapping)=>{
  const fields=fieldsOf(items);
  return items.length?Object.values(mapping.fields).filter(name=>name!==undefined&&!fields.has(name)):[];
};
const CHECKS_PER_MINUTE=6;
// Each check reads the shop's own server, up to 100 pages or one whole file.
export function checkLimit(){
  const checks=new Map<string,number[]>();
  return (seller:string)=>{
    const now=Date.now();
    for(const [shop,times] of checks)if(times.every(at=>at<=now-60000))checks.delete(shop);
    const recent=(checks.get(seller)??[]).filter(at=>at>now-60000);
    if(recent.length>=CHECKS_PER_MINUTE)throw new AppError('rate_limited',429);
    checks.set(seller,[...recent,now]);
  };
}

// A shop connects its own adapter for the first time. Replacing a source that is already in use stays with a super admin.
export function registerShopSource(app:FastifyInstance,pool:Pool,scope:Scope,operator:(r:FastifyRequest)=>{seller:string;actor:string},registry?:Registry,read=readJson){
  const path='/admin/catalog-source';
  const need=()=>{if(!registry)throw new AppError('source_registry_unavailable',503);return registry};
  async function candidate(seller:string){
    if(await need().incumbent(seller))throw new AppError('replacement_required',409);
    const source=await need().getSource(seller);
    return source?.kind==='retailer_rest'&&source.state==='draft'?source:undefined;
  }
  const origin=(source:CatalogSourceRecord)=>(source.config as {origin:string}).origin;
  const shown=(source:CatalogSourceRecord)=>({id:source.id,kind:source.kind,state:source.state,origin:origin(source),hasSecret:source.hasSecret});
  app.get(path,async request=>{
    const {seller}=operator(request);
    z.strictObject({}).parse(request.query);
    if(await need().incumbent(seller))return {replaceable:false,source:null};
    const source=await candidate(seller);
    return {replaceable:true,source:source?shown(source):null};
  });
  app.put(path,async request=>{
    const {seller,actor}=operator(request);
    const body=z.strictObject({kind:z.literal('retailer_rest'),origin:z.string().max(2048),token:z.string().max(4096).optional()}).parse(request.body);
    const input={kind:body.kind,config:{origin:body.origin},...(body.token?{secret:{token:body.token}}:{})};
    return shown(await need().connectFirst(seller,input,actor));
  });

  const admit=checkLimit();
  for(const action of ['test','verify'] as const)app.post(path+'/'+action,async request=>{
    const {seller,actor}=operator(request);
    const {mapping}=z.strictObject({mapping:MappingSchema.optional()}).parse(request.body??{});
    const source=await candidate(seller);
    if(!source)throw new AppError('source_not_configured',409);
    const from=await need().resolveSource(source.id,seller,source.configVersion);
    if(from.kind!=='retailer_rest'||!from.secret)throw new AppError('source_credentials_missing',409);
    const {config:{origin},secret:{token},localDemo}=from;
    admit(seller);
    let result;
    try{
      if(action==='test'){
        const page=SourcePageSchema.parse(await read(new URL('/catalog/snapshot',origin),token,!!localDemo));
        const fields=[...fieldsOf(page.items)].filter(name=>/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)&&!name.includes(token)).sort().slice(0,100);
        // Without a mapping only a source without any usable field is a problem. The shop chooses the fields in the next step.
        const absent=mapping?missing(page.items,mapping):[];
        result=absent.length||page.items.length&&!fields.length?{ok:false,errorCode:'missing_fields' as const,missing:absent}:{ok:true,total:page.total,fields};
      }else{
        const data=await fetchSnapshot(origin,token,!!localDemo,read),chosen=mapping??defaultMapping,absent=missing(data.items,chosen);
        result=absent.length?{ok:false,errorCode:'missing_fields' as const,missing:absent}:data;
      }
    }catch(error){result={ok:false,errorCode:sourceProblem(error)}}
    const answer='items' in result?await compareSnapshot(pool,scope,seller,result,mapping??defaultMapping):result;
    await scoped(pool,scope,async db=>{
      await briefLocks(db);
      const same=await db.query('SELECT FROM catalog_sources WHERE id=$1 AND seller_id=$2 AND config_version=$3 FOR SHARE',[source.id,seller,source.configVersion]);
      if(!same.rowCount)throw new AppError('source_superseded',409);
      await sourceAudit(db,scope,source,actor,action+(answer.ok?'_ok':'_failed'));
    });
    return answer;
  });
}
