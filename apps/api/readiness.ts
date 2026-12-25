import {createHash} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import type {CatalogItem,Scope} from '../../packages/contracts/catalog.ts';
import {toCsv} from '../../packages/contracts/catalog-file.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {orderModes,shopTermsVersion,type OrderMode} from '../../packages/contracts/shop-profile.ts';
import {assess,issueCodes,meetsStandard,ReadinessSchema,type Readiness,type ReadinessOffer} from '../../packages/contracts/readiness.ts';
import type {Principal} from './auth.ts';
import {searchCatalog,shopSourcePrefix} from './catalog.ts';
import {lockShop} from './catalog-sources.ts';
import {scoped} from './db.ts';
import {JOIN_AS_SETS} from './platform-admin.ts';
import {channelPolicy,ChannelPolicySchema} from './retailer-settings.ts';
import {stable} from './source-approval.ts';
import type {retailerStorePolicies} from './retailer.ts';
import {checkLimit} from './shop-source.ts';

// A shop can sell once its website is verified, or once its settings for orders are in use.
const SELLING="(CASE order_mode WHEN 'website' THEN coalesce(website=website_verified,false) ELSE hosted_ready END)";
type Policies=ReturnType<typeof retailerStorePolicies>;
export type SellerPolicies=Pick<Policies,'readSeller'>;
export const visibilities=['not_live','live','paused'] as const;
export const ReadinessIssuesSchema=z.strictObject({rows:z.array(z.strictObject({id:z.string(),title:z.string(),score:z.int(),issues:z.array(z.enum(issueCodes))})).max(10000)});
export const OwnReadinessSchema=ReadinessSchema.extend({examples:z.array(z.string()).max(3),
  visibility:z.strictObject({state:z.enum(visibilities),changedAt:z.string().nullable(),channels:ChannelPolicySchema.shape.channels}),
  // ready: buyers can buy. Apart from being shown, which needs none of it.
  orders:z.strictObject({mode:z.enum(orderModes),website:z.string().nullable(),ready:z.boolean()})});
export const ShopReadinessSchema=z.strictObject({shops:z.array(z.strictObject({sellerId:z.string(),name:z.string(),visibility:z.enum(visibilities),selling:z.boolean(),readiness:ReadinessSchema.nullable()})).max(200)});

// Live variants of one shop, without products ShowMeOut hid or removed. `searchable` leaves out those whose description has expired, as search does.
// The two tables are joined here: under row security PostgreSQL compares every variant with every decision, seconds for a full shop.
type States=Map<string,string>;
const statesOf=async(db:PoolClient):Promise<States>=>new Map((await db.query("SELECT product_id,state FROM product_moderation WHERE state<>'visible'")).rows.map(r=>[r.product_id,r.state]));
async function offersOf(db:PoolClient,seller:string,searchable:boolean,known?:States){
  const states=known??await statesOf(db);
  return (await db.query(`SELECT substr(source_id,length($1)+1) AS id,item,commercial_expires_at>now() AS fresh FROM variants
    WHERE starts_with(source_id,$1) AND tombstone_revision IS NULL AND (NOT $2 OR descriptive_expires_at>now()) ORDER BY source_id`,[shopSourcePrefix(seller),searchable])).rows
    .flatMap(({id,item,fresh}:{id:string;item:CatalogItem;fresh:boolean}):ReadinessOffer[]=>{
      const state=states.get(item.productId)??'visible';
      return state!=='visible'&&state!=='pending_review'?[]:[{id,productId:item.productId,title:item.title,productTitle:item.productTitle,category:item.category,sourceCategory:item.sourceCategory,imageUrl:item.imageUrl,url:item.url,
        priceMinor:item.priceMinor,availability:item.availability,options:item.options,fresh,state,
        details:item.attributes?[item.attributes.type,item.attributes.material,item.attributes.fit,item.attributes.description].join(' · '):undefined}];
    });
}
// Questions to try: how the titles of each of the shop's largest categories usually begin, so each one finds something.
function examples(offers:ReadinessOffer[]){
  const most=(words:string[])=>{const n=new Map<string,number>();for(const w of words)n.set(w,(n.get(w)??0)+1);return [...n].sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:1)).map(([w])=>w)};
  const category=(o:ReadinessOffer)=>o.sourceCategory??o.category??'';
  const start=(title:string)=>/^[\p{L}\p{M}]+( [\p{L}\p{M}]+)?/u.exec(title.trim())?.[0].toLowerCase()??'';
  return [...new Set(most(offers.map(category)).map(c=>most(offers.filter(o=>category(o)===c).map(o=>start(o.title)).filter(Boolean))[0]??'').filter(Boolean))].slice(0,3);
}
// Read for every request, so a problem that was just fixed is gone at the next look.
// Policies live with the retailer service. When they cannot be read in time, the rest of the answer still stands.
export async function readinessFacts(db:PoolClient,seller:string,known?:States){
  const shop=(await db.query(`SELECT s.state='active' AND coalesce(b.state,'active')='active' AS approved,s.terms_version,s.website,s.order_mode,
      EXISTS(SELECT FROM catalog_sources c WHERE c.seller_id=s.seller_id AND c.authoritative AND c.state='active' AND c.last_success_at IS NOT NULL) AS imported
    FROM shops s LEFT JOIN seller_states b ON b.seller_id=s.seller_id WHERE s.seller_id=$1`,[seller])).rows[0];
  if(!shop)throw new AppError('shop_not_found',404);
  return {approved:shop.approved as boolean,imported:shop.imported as boolean,termsAccepted:shop.terms_version===shopTermsVersion,...(shop.website?{website:shop.website as string}:{}),orderMode:shop.order_mode as OrderMode,offers:await offersOf(db,seller,true,known)};
}
// Undefined when they cannot be read. The platform's general text does not say what this shop promises.
export async function ownPolicies(policies:SellerPolicies|undefined,seller:string){
  const own=await policies?.readSeller(seller).catch(()=>undefined);
  return own&&(own.own?own.policies:{shipping:'',returns:''});
}
export async function shopReadiness(pool:Pool,scope:Scope,seller:string,policies?:SellerPolicies,known?:States){
  const [facts,text]=await Promise.all([scoped(pool,scope,db=>readinessFacts(db,seller,known)),ownPolicies(policies,seller)]);
  return {...assess({...facts,...(text?{policies:text}:{})}),offers:facts.offers};
}

// The policies of many shops within one time limit. Shops not answered by then are left out, and no further call is made.
async function readPolicies(policies:Pick<Policies,'readSeller'>,sellers:string[],ms:number){
  const found=new Map<string,Awaited<ReturnType<Policies['readSeller']>>>(),queue=[...sellers];
  let timer:ReturnType<typeof setTimeout>|undefined,open=true;
  const late=new Promise<void>(resolve=>{timer=setTimeout(()=>{open=false;resolve()},ms)});
  const reader=async()=>{for(let s;open&&(s=queue.shift());)try{found.set(s,await policies.readSeller(s))}catch{/* left out */}};
  await Promise.race([Promise.all(Array.from({length:20},reader)),late]);
  clearTimeout(timer);
  return new Map(found);
}

// Bulk approval works on exactly the list the super admin saw. The list is short enough to read.
export const REVIEW_LIMIT=200;
// A product with more variants than anyone would read is decided by hand, and one list holds so many variants at most.
const PRODUCT_VARIANTS=100,LIST_VARIANTS=1000;
const LookSchema=z.strictObject({id:z.string(),title:z.string(),details:z.string(),options:z.string(),imageUrl:z.string(),url:z.string().optional()});
export const ReviewSetSchema=z.strictObject({shops:z.array(z.strictObject({sellerId:z.string(),name:z.string(),waiting:z.int()})).max(200),
  selected:z.strictObject({sellerId:z.string(),products:z.array(z.strictObject({productId:z.string(),title:z.string(),category:z.string(),looks:z.array(LookSchema).max(PRODUCT_VARIANTS),minPrice:z.int(),maxPrice:z.int()})).max(REVIEW_LIMIT),
    meeting:z.int(),waiting:z.int(),digest:z.string()}).nullable()});
async function reviewSet(db:PoolClient,seller:string){
  const groups=new Map<string,ReadinessOffer[]>();
  // Every live variant counts here, even one shoppers cannot find at the moment: approval outlasts an expired description.
  for(const o of await offersOf(db,seller,false))if(o.state==='pending_review')groups.set(o.productId,[...groups.get(o.productId)??[],o]);
  const meeting=[...groups].filter(([,offers])=>offers.length<=PRODUCT_VARIANTS&&meetsStandard(offers));
  let variants=0;
  const shown=meeting.slice(0,REVIEW_LIMIT).filter(([,offers])=>(variants+=offers.length)<=LIST_VARIANTS).map(([productId,offers])=>({productId,title:offers[0]!.productTitle??offers[0]!.title,
    category:[...new Set(offers.flatMap(o=>[o.sourceCategory,o.category]).filter(Boolean))].join(', '),
    // Every variant as shoppers will get it, its own product name included when it differs.
    looks:offers.map(o=>({id:o.id,details:o.details??'',title:[...new Set([o.productTitle,o.title].filter(Boolean))].join(' · '),options:[o.options?.size,o.options?.color].filter(Boolean).join(' / '),imageUrl:o.imageUrl!,...(o.url?{url:o.url}:{})})),
    prices:offers.map(o=>o.priceMinor)}));
  // The digest is taken over what the person sees, so nothing unseen can be approved. Prices move all day: the standard checks them again.
  const digest=createHash('sha256').update(stable(shown.map(({prices:_,...seen})=>seen))).digest('hex');
  return {sellerId:seller,waiting:groups.size,meeting:meeting.length,digest,products:shown.map(({prices,...seen})=>({...seen,minPrice:Math.min(...prices),maxPrice:Math.max(...prices)}))};
}

export function registerReadiness(app:FastifyInstance,pool:Pool,scope:Scope,operator:(r:FastifyRequest)=>{seller:string;actor:string},superAdmin:(r:FastifyRequest)=>Principal,policies?:Policies){
  const empty=(value:unknown)=>z.strictObject({}).parse(value);
  app.get('/admin/readiness',async req=>{const {seller}=operator(req);empty(req.query);
    const [{readiness,offers},row,{channels}]=await Promise.all([shopReadiness(pool,scope,seller,policies),
      scoped(pool,scope,async db=>(await db.query(`SELECT visibility,visibility_changed_at AS at,order_mode,website,${SELLING} AS selling FROM shops WHERE seller_id=$1`,[seller])).rows[0]),channelPolicy(pool,scope)]);
    return OwnReadinessSchema.parse({...readiness,examples:examples(offers),visibility:{state:row.visibility,changedAt:row.at?new Date(row.at).toISOString():null,channels},orders:{mode:row.order_mode,website:row.website,ready:row.selling}})});
  const issues=async(req:FastifyRequest)=>{const {seller}=operator(req);empty(req.query);return ReadinessIssuesSchema.parse({rows:(await shopReadiness(pool,scope,seller,policies)).rows})};
  app.get('/admin/readiness/issues',issues);
  app.get('/admin/readiness/issues.csv',async(req,reply)=>reply.type('text/csv; charset=utf-8').header('content-disposition','attachment; filename="issues.csv"')
    .send(toCsv([['variant_id','title','score','issues'],...(await issues(req)).rows.map(r=>[r.id,r.title,r.score,r.issues.join(' ')])])));

  // The search the AI channels run, on this shop's own products only. No model is called.
  const admit=checkLimit(20);
  app.post('/admin/agent-preview',async req=>{
    const {seller}=operator(req);
    const {query}=z.strictObject({query:z.string().trim().min(1).max(200)}).parse(req.body);
    admit(seller);
    const items=await searchCatalog(pool,scope,query,10,undefined,{},[],seller);
    const waiting=await scoped(pool,scope,async db=>{await db.query(JOIN_AS_SETS);return (await db.query(`SELECT canonical_id AS id FROM variants v JOIN product_moderation m ON m.product_id=v.item->>'productId' AND m.state='pending_review'
      WHERE canonical_id=ANY($1)`,[items.map(i=>i.id)])).rows.map(r=>r.id as string)});
    return {items,waiting};
  });

  // The Portal waits 10 s for the whole list. A shop's row is kept for a minute, so other changes show within that time, and one without its policies for 10 s, so that it is asked again before the others; a bulk approval shows at once.
  const recent=new Map<string,{until:number;readiness:Readiness}>(),KEEP_MS=60000,READ_MS=5000,POLICY_MS=2500;
  let approvals=0;
  app.get('/admin/platform/readiness',async req=>{
    superAdmin(req);empty(req.query);
    const shops=await scoped(pool,scope,async db=>(await db.query(`SELECT seller_id,name,visibility,${SELLING} AS selling FROM shops WHERE state='active' ORDER BY name,seller_id LIMIT 200`)).rows);
    const before=approvals,now=Date.now(),kept=new Map([...recent].filter(([,row])=>row.until>now).map(([seller,row])=>[seller,row.readiness]));
    const own=policies&&await readPolicies(policies,shops.map(s=>s.seller_id as string).filter(s=>!kept.has(s)),POLICY_MS);
    const known=await scoped(pool,scope,statesOf),end=Date.now()+READ_MS;
    const result:z.infer<typeof ShopReadinessSchema>['shops']=[];
    const read=async(seller:string)=>{
      const row=kept.get(seller);
      if(row)return row;
      // Out of time: this row stays open, and the next look starts from what is kept.
      if(Date.now()>end)return null;
      const readiness=await shopReadiness(pool,scope,seller,own&&{readSeller:async s=>{const text=own.get(s);if(!text)throw new AppError('policies_unavailable',503);return text}},known).then(r=>r.readiness,()=>null);
      // Read while someone was approving: possibly already out of date.
      if(readiness&&approvals===before)recent.set(seller,{until:Date.now()+(readiness.unchecked.length?KEEP_MS/6:KEEP_MS),readiness});
      return readiness;
    };
    for(let i=0;i<shops.length;i+=4)result.push(...await Promise.all(shops.slice(i,i+4).map(async s=>({sellerId:s.seller_id,name:s.name,visibility:s.visibility,selling:s.selling,readiness:await read(s.seller_id)}))));
    return ShopReadinessSchema.parse({shops:result});
  });
  const code=z.string().regex(/^[a-z0-9][a-z0-9-]{2,39}$/);
  app.get('/admin/platform/review',async req=>{
    superAdmin(req);
    const {shop}=z.strictObject({shop:code.optional()}).parse(req.query);
    return scoped(pool,scope,async db=>{await db.query(JOIN_AS_SETS);return ReviewSetSchema.parse({
      shops:(await db.query(`SELECT s.seller_id AS "sellerId",s.name,count(DISTINCT m.product_id)::int AS waiting FROM variants v
        JOIN product_moderation m ON m.product_id=v.item->>'productId' AND m.state='pending_review' JOIN shops s ON s.seller_id=split_part(v.source_id,':',2) AND s.state='active'
        WHERE starts_with(v.source_id,'shop:') AND v.tombstone_revision IS NULL GROUP BY 1,2 ORDER BY 2,1 LIMIT 200`)).rows,
      selected:shop?await reviewSet(db,shop):null})});
  });
  app.post('/admin/platform/review',async req=>{
    const principal=superAdmin(req);
    const {shop,digest}=z.strictObject({shop:code,digest:z.string().regex(/^[0-9a-f]{64}$/)}).parse(req.body);
    const result=await scoped(pool,scope,async db=>{
      // No import can change the shop's products while this lock is held.
      await lockShop(db,scope,shop);
      const set=await reviewSet(db,shop),ids=set.products.map(p=>p.productId);
      if(!ids.length||set.digest!==digest)throw new AppError('review_outdated',409);
      const reason='Duyệt theo danh sách sản phẩm đạt chuẩn',hash=createHash('sha256').update(`${principal.client}:${principal.subject}`).digest('hex');
      const done=(await db.query("UPDATE product_moderation SET state='visible',reason=$2,changed_at=now() WHERE product_id=ANY($1) AND state='pending_review' RETURNING product_id",[ids,reason])).rows.map(r=>r.product_id);
      // Someone decided one of them by hand a moment ago.
      if(done.length!==ids.length)throw new AppError('review_outdated',409);
      await db.query(`INSERT INTO platform_events(tenant_id,environment,kind,target,state,reason,actor_hash) SELECT $1,$2,'product',id,'visible',$4,$5 FROM unnest($3::text[]) AS id`,
        [scope.tenant,scope.environment,done,reason,hash]);
      return {approved:done.length,remaining:set.meeting-done.length};
    });
    approvals++;recent.delete(shop);
    return result;
  });
}
