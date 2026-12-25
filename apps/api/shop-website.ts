import {createHash} from 'node:crypto';
import {resolveTxt} from 'node:dns/promises';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {z} from 'zod';
import type {CatalogItem,Scope} from '../../packages/contracts/catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {orderModes} from '../../packages/contracts/shop-profile.ts';
import {sameSite,shopPage} from '../../packages/contracts/readiness.ts';
import {websiteProof,websiteProofPath} from '../../packages/contracts/shop-checkout.ts';
import {shopSourcePrefix} from './catalog.ts';
import {lockShop} from './catalog-sources.ts';
import {scoped} from './db.ts';
import {readPage,type PageAnswer} from './retailer.ts';
import {checkLimit} from './shop-source.ts';

// A shop that sells on its own website (ADR 0016): it shows that the website is its own, then tries the page of each product. Buyers are
// sent to a verified website only, and never to a page that did not open.
export type WebsiteReader={page:(url:URL)=>Promise<PageAnswer>;txt:(host:string)=>Promise<string[]>};
export const publicReader:WebsiteReader={page:url=>readPage(url),txt:async host=>(await resolveTxt(host)).map(parts=>parts.join(''))};

const linkStates=['ok','no_link','not_found','elsewhere','unsure'] as const;
export const ShopWebsiteSchema=z.strictObject({mode:z.enum(orderModes),website:z.string().nullable(),verified:z.boolean(),verifiedAt:z.string().nullable(),proof:z.string(),proofPath:z.string(),
  // Offers whose page is not one of the shop's website, or did not open at the last try.
  links:z.strictObject({total:z.number().int(),broken:z.number().int(),
    rows:z.array(z.strictObject({id:z.string(),title:z.string(),url:z.string().nullable(),page:z.string().nullable(),state:z.enum(['ok','no_link','link_failed']),checkedAt:z.string().nullable()})).max(50)}),page:z.number().int(),pages:z.number().int()});
export type ShopWebsite=z.infer<typeof ShopWebsiteSchema>;
export const LinkTriesSchema=z.strictObject({tried:z.array(z.strictObject({id:z.string(),state:z.enum(linkStates)})).max(20)});
const perPage=20;

export function registerShopWebsite(app:FastifyInstance,pool:Pool,scope:Scope,operator:(r:FastifyRequest)=>{seller:string;actor:string},reader:WebsiteReader=publicReader){
  const admitProof=checkLimit(20),admitTry=checkLimit(30);
  const offers=(seller:string)=>scoped(pool,scope,async db=>{
    const shop=(await db.query('SELECT order_mode,website,website_verified,website_verified_at FROM shops WHERE seller_id=$1',[seller])).rows[0];
    const rows=(await db.query('SELECT substr(source_id,length($1)+1) AS id,item FROM variants WHERE starts_with(source_id,$1) AND tombstone_revision IS NULL ORDER BY source_id',[shopSourcePrefix(seller)])).rows as {id:string;item:CatalogItem}[];
    const failed=new Map((await db.query('SELECT url,checked_at FROM shop_link_failures WHERE seller_id=$1',[seller])).rows.map(row=>[row.url as string,row.checked_at as Date]));
    return {shop,rows:rows.map(({id,item})=>{const page=shopPage(item.url,shop.website)??null,dead=item.url?failed.get(item.url):undefined;
      return {id,title:item.title,url:item.url??null,page,state:!page?'no_link' as const:dead?'link_failed' as const:'ok' as const,checkedAt:dead?.toISOString()??null}})};
  });
  app.get('/admin/shop-website',async req=>{
    const {seller}=operator(req),query=z.strictObject({page:z.coerce.number().int().min(1).default(1),q:z.string().trim().max(100).optional(),broken:z.literal('1').optional()}).parse(req.query),{shop,rows}=await offers(seller);
    const broken=rows.filter(row=>row.state!=='ok'),wanted=(query.broken?broken:rows).filter(row=>!query.q||(row.id+' '+row.title).toLowerCase().includes(query.q.toLowerCase())),pages=Math.max(1,Math.ceil(wanted.length/perPage)),page=Math.min(query.page,pages);
    return ShopWebsiteSchema.parse({mode:shop.order_mode,website:shop.website,verified:!!shop.website&&shop.website_verified===shop.website,verifiedAt:shop.website_verified===shop.website?shop.website_verified_at?.toISOString()??null:null,
      proof:websiteProof(scope.tenant,seller),proofPath:websiteProofPath,links:{total:rows.length,broken:broken.length,rows:wanted.slice((page-1)*perPage,page*perPage)},page,pages});
  });
  app.post('/admin/shop-website/verify',async req=>{
    const {seller,actor}=operator(req);z.strictObject({}).parse(req.body??{});
    const website=(await scoped(pool,scope,async db=>(await db.query('SELECT website FROM shops WHERE seller_id=$1',[seller])).rows[0]))?.website as string|null;
    if(!website)throw new AppError('website_required',409);
    admitProof(seller);
    const proof=websiteProof(scope.tenant,seller);
    // Two ways: a file on the website itself, or a TXT record of the domain. A redirect proves nothing about the address it left from.
    const file=await reader.page(new URL('https://'+website+websiteProofPath)).then(answer=>answer.status===200&&answer.text.trim()===proof,()=>false);
    const found=file||await reader.txt(website).then(records=>records.includes(proof),()=>false);
    if(!found)throw new AppError('website_proof_missing',409);
    return scoped(pool,scope,async db=>{
      await lockShop(db,scope,seller);
      const now=(await db.query('SELECT website,website_verified FROM shops WHERE seller_id=$1',[seller])).rows[0];
      if(now.website!==website)throw new AppError('website_changed',409);
      if(now.website_verified!==website){
        await db.query('UPDATE shops SET website_verified=website,website_verified_at=now() WHERE seller_id=$1',[seller]);
        await db.query("INSERT INTO platform_events(tenant_id,environment,kind,target,state,reason,actor_hash) VALUES($1,$2,'seller',$3,'active',$4,$5)",
          [scope.tenant,scope.environment,seller,'Shop đã xác minh website '+website,createHash('sha256').update(actor).digest('hex')]);
      }
      return {website,verified:true};
    });
  });
  // Opens the pages of the named offers, as a buyer would. Only a clear answer that the page is not there takes an offer off sale: a website
  // may refuse programs, or be slow for a moment.
  app.post('/admin/shop-website/try',async req=>{
    const {seller}=operator(req),{ids}=z.strictObject({ids:z.array(z.string().min(1).max(120)).min(1).max(20)}).parse(req.body);
    admitTry(seller);
    const {shop,rows}=await offers(seller),wanted=rows.filter(row=>ids.includes(row.id));
    const tried=await Promise.all(wanted.map(async row=>{
      if(!row.page)return {id:row.id,state:'no_link' as const};
      let state:typeof linkStates[number]='unsure';
      try{
        let url=new URL(row.page);
        for(let hop=0;hop<4;hop++){
          const answer=await reader.page(url);
          if(answer.status>=300&&answer.status<400&&answer.location){
            const next=new URL(answer.location,url);
            if(next.protocol!=='https:'||!sameSite(next.href,shop.website)||next.port){state='elsewhere';break}
            // Many shops send a missing product to their front page.
            if(next.pathname==='/'&&url.pathname!=='/'){state='not_found';break}
            url=next;continue;
          }
          state=answer.status>=200&&answer.status<300?'ok':answer.status===404||answer.status===410?'not_found':'unsure';break;
        }
      }catch{/* no clear answer */}
      return {id:row.id,state};
    }));
    await scoped(pool,scope,async db=>{
      for(const {id,state} of tried){
        const url=wanted.find(row=>row.id===id)!.url;
        if(state==='ok')await db.query('DELETE FROM shop_link_failures WHERE seller_id=$1 AND url=$2',[seller,url]);
        else if(state==='not_found'||state==='elsewhere')await db.query(`INSERT INTO shop_link_failures(tenant_id,environment,seller_id,url,reason) VALUES($1,$2,$3,$4,$5)
          ON CONFLICT(tenant_id,environment,seller_id,url) DO UPDATE SET reason=excluded.reason,checked_at=now()`,[scope.tenant,scope.environment,seller,url,state]);
      }
    });
    return LinkTriesSchema.parse({tried});
  });
}
