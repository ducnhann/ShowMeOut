import {createHash,createHmac,randomBytes,randomInt} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {freshRating,mapItem,type SourceItem} from '../../packages/contracts/catalog.ts';
import {shipping,slug} from '../../packages/contracts/heycupie-shop.ts';
import {SHOP_SCHEMA} from '../shop-feed/server.ts';

// HeyCupie's own database. `snapshots` is the table ShowMeOut imports the shop from, and the website shows the same newest row, so a
// price or a sold-out size is never written in two places. Orders belong to the website alone. ShowMeOut never reads them.
const SCHEMA=SHOP_SCHEMA+`;
  CREATE TABLE IF NOT EXISTS offer_changes(variant_id text PRIMARY KEY,price bigint NOT NULL CHECK(price>0),in_stock boolean NOT NULL,changed_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS site_secret(only_one boolean PRIMARY KEY DEFAULT true CHECK(only_one),value text NOT NULL);
  CREATE TABLE IF NOT EXISTS site_orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code text NOT NULL UNIQUE,request_key uuid NOT NULL UNIQUE,access_hash text NOT NULL UNIQUE,
    status text NOT NULL DEFAULT 'placed' CHECK(status IN ('placed','accepted','sent','done','rejected','canceled')),
    lines jsonb NOT NULL,subtotal bigint NOT NULL,shipping bigint NOT NULL,total bigint NOT NULL,recipient jsonb NOT NULL,
    source text NOT NULL DEFAULT 'direct' CHECK(source IN ('direct','showmeout')),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
  CREATE INDEX IF NOT EXISTS site_orders_recent ON site_orders(created_at DESC);
  CREATE TABLE IF NOT EXISTS site_mails(id bigserial PRIMARY KEY,order_id uuid NOT NULL REFERENCES site_orders ON DELETE CASCADE,status text NOT NULL,tries int NOT NULL DEFAULT 0,
    next_at timestamptz NOT NULL DEFAULT now(),done_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(order_id,status));
  CREATE INDEX IF NOT EXISTS site_mails_waiting ON site_mails(next_at) WHERE done_at IS NULL`;
export async function prepareStore(pool:Pool){
  await pool.query(SCHEMA);
  await pool.query('INSERT INTO site_secret(value) VALUES($1) ON CONFLICT DO NOTHING',[randomBytes(32).toString('base64url')]);
}
export const siteSecret=async(pool:Pool)=>(await pool.query('SELECT value FROM site_secret')).rows[0].value as string;

export type Offer={id:string;productId:string;price:number;inStock:boolean;colour:string;colourKey:string;size:string;sizeKey:string;photo:string};
export type Product={id:string;name:string;category:string;categoryKey:string;text:string;material:string;fit:string;rating?:{score:number;count:number};offers:Offer[]};
export type Catalog={revision:number;products:Product[];offers:Map<string,Offer&{product:Product}>};
const photoOf=(address:string)=>new URL(address).pathname.split('/').pop()!.replace(/\.jpg$/,'');
export async function readCatalog(db:Pool|PoolClient):Promise<Catalog>{
  const row=(await db.query('SELECT revision::int AS revision,items FROM snapshots ORDER BY revision DESC LIMIT 1')).rows[0] as {revision:number;items:SourceItem[]}|undefined;
  const products=new Map<string,Product>();
  const offers:Catalog['offers']=new Map();
  for(const source of row?.items??[]){
    const item=mapItem(source);
    let product=products.get(item.productId);
    if(!product){
      const rating=freshRating(item.rating);
      product={id:item.productId,name:item.productTitle??item.title,category:source.danh_muc??'Khác',categoryKey:slug(source.danh_muc??'Khác'),text:item.attributes?.description??'',
        material:item.attributes?.material??'',fit:item.attributes?.fit??'',...(rating?{rating:{score:rating.score,count:rating.count}}:{}),offers:[]};
      products.set(item.productId,product);
    }
    const colour=item.options?.color??'',size=item.options?.size??'';
    const offer:Offer={id:item.variantId,productId:item.productId,price:item.priceMinor,inStock:item.availability==='in_stock',colour,colourKey:slug(colour),size,sizeKey:slug(size),photo:photoOf(item.imageUrl)};
    product.offers.push(offer);
    offers.set(offer.id,{...offer,product});
  }
  return {revision:row?.revision??0,products:[...products.values()],offers};
}

// What the shop changed itself outlives a restart, which would otherwise write the sample prices back.
export async function withOwnChanges(db:Pool|PoolClient,items:(revision:number)=>SourceItem[]){
  const changes=new Map<string,{price:string;in_stock:boolean}>((await db.query('SELECT variant_id,price,in_stock FROM offer_changes')).rows.map(row=>[row.variant_id,row]));
  return (revision:number)=>items(revision).map(item=>{
    const change=changes.get(item.ma_bien_the);
    return change?{...item,gia_ban:String(change.price),ton_kho:change.in_stock?'con_hang' as const:'tam_het' as const}:item;
  });
}
export const OfferChangeSchema=z.strictObject({variant:z.string().min(1).max(120),price:z.coerce.number().int().min(1000).max(100_000_000),stock:z.enum(['in','out'])});
export async function changeOffer(pool:Pool,change:z.infer<typeof OfferChangeSchema>){
  return inTransaction(pool,async db=>{
    // One change at a time: each one writes the next revision.
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('heycupie:catalog',0))");
    const row=(await db.query('SELECT revision::int AS revision,items FROM snapshots ORDER BY revision DESC LIMIT 1')).rows[0] as {revision:number;items:SourceItem[]};
    if(!row?.items.some(item=>item.ma_bien_the===change.variant))return false;
    await db.query(`INSERT INTO offer_changes(variant_id,price,in_stock) VALUES($1,$2,$3)
      ON CONFLICT(variant_id) DO UPDATE SET price=excluded.price,in_stock=excluded.in_stock,changed_at=now()`,[change.variant,change.price,change.stock==='in']);
    const revision=row.revision+1,items=await withOwnChanges(db,next=>row.items.map(item=>({...item,revision:next})));
    await db.query('INSERT INTO snapshots(revision,items) VALUES($1,$2)',[revision,JSON.stringify(items(revision))]);
    return true;
  });
}
async function inTransaction<T>(pool:Pool,work:(db:PoolClient)=>Promise<T>){
  const db=await pool.connect();
  try{await db.query('BEGIN');const result=await work(db);await db.query('COMMIT');return result}
  catch(error){await db.query('ROLLBACK');throw error}
  finally{db.release()}
}

export type CartLine={id:string;quantity:number};
export const maxQuantity=20,maxLines=30;
export type PricedLine={id:string;productId:string;name:string;colour:string;colourKey:string;size:string;sizeKey:string;photo:string;price:number;quantity:number;inStock:boolean};
// The cart keeps ids and quantities only. Prices always come from the catalog as it is now.
export function priceCart(catalog:Catalog,cart:CartLine[]){
  const lines=cart.flatMap(({id,quantity}):PricedLine[]=>{
    const offer=catalog.offers.get(id);
    return offer?[{id,quantity,productId:offer.productId,name:offer.product.name,colour:offer.colour,colourKey:offer.colourKey,size:offer.size,sizeKey:offer.sizeKey,photo:offer.photo,price:offer.price,inStock:offer.inStock}]:[];
  });
  const subtotal=lines.filter(line=>line.inStock).reduce((sum,line)=>sum+line.price*line.quantity,0);
  const fee=!subtotal||subtotal>=shipping.freeFrom?0:shipping.fee;
  return {lines,subtotal,shipping:fee,total:subtotal+fee,count:lines.reduce((sum,line)=>sum+line.quantity,0),ready:lines.length>0&&lines.every(line=>line.inStock)};
}

const phone=z.string().trim().transform(value=>value.replace(/[ .()-]/g,'')).pipe(z.string().regex(/^(\+84|0)[0-9]{9,10}$/));
export const RecipientSchema=z.strictObject({name:z.string().trim().min(2).max(100),phone,email:z.string().trim().max(254).pipe(z.email()),address:z.string().trim().min(8).max(300),note:z.string().trim().max(300)});
export type Recipient=z.infer<typeof RecipientSchema>;
export const statuses=['placed','accepted','sent','done','rejected','canceled'] as const;
export type Status=typeof statuses[number];
// Orders placed before the shop asked for an email have none.
export type Order={code:string;status:Status;lines:PricedLine[];subtotal:number;shipping:number;total:number;recipient:Omit<Recipient,'email'>&{email?:string};source:'direct'|'showmeout';createdAt:Date};
export const orderOf=(row:Record<string,any>):Order=>({code:row.code,status:row.status,lines:row.lines,subtotal:Number(row.subtotal),shipping:Number(row.shipping),total:Number(row.total),
  recipient:row.recipient,source:row.source,createdAt:row.created_at});
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
// The buyer's link. Only its hash is stored. The same form sent twice makes the same link, so a double click is still one order.
export const orderToken=(secret:string,key:string)=>createHmac('sha256',secret).update('order:'+key).digest('base64url');
const letters='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const orderCode=()=>'HC'+Array.from({length:6},()=>letters[randomInt(letters.length)]).join('');
export type PlaceResult={token:string}|{error:'cart_changed'|'too_many_orders'};
export async function placeOrder(pool:Pool,input:{key:string;cart:CartLine[];total:number;recipient:Recipient;source:Order['source']}):Promise<PlaceResult>{
  const token=orderToken(await siteSecret(pool),input.key);
  return inTransaction(pool,async db=>{
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('heycupie:orders',0))");
    if((await db.query('SELECT 1 FROM site_orders WHERE request_key=$1',[input.key])).rowCount)return {token};
    if((await db.query("SELECT count(*)::int AS n FROM site_orders WHERE created_at>now()-interval '10 minutes'")).rows[0].n>=60)return {error:'too_many_orders'};
    // Nobody can use this form to fill a stranger's inbox.
    if((await db.query("SELECT count(*)::int AS n FROM site_orders WHERE created_at>now()-interval '10 minutes' AND lower(recipient->>'email')=lower($1)",[input.recipient.email])).rows[0].n>=10)return {error:'too_many_orders'};
    const priced=priceCart(await readCatalog(db),input.cart);
    // The buyer agreed to the total on the page. Any other total goes back to them first.
    if(!priced.ready||priced.lines.length!==input.cart.length||priced.total!==input.total)return {error:'cart_changed'};
    await db.query(`WITH placed AS (INSERT INTO site_orders(code,request_key,access_hash,lines,subtotal,shipping,total,recipient,source) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,status)
      INSERT INTO site_mails(order_id,status) SELECT id,status FROM placed`,
      [orderCode(),input.key,hash(token),JSON.stringify(priced.lines),priced.subtotal,priced.shipping,priced.total,JSON.stringify(input.recipient),input.source]);
    return {token};
  });
}
export async function orderByToken(pool:Pool,token:string){
  const row=(await pool.query('SELECT * FROM site_orders WHERE access_hash=$1',[hash(token)])).rows[0];
  return row?orderOf(row):undefined;
}
// The buyer may cancel until the shop has sent the parcel, and confirms that it arrived.
export const buyerMoves:Partial<Record<Status,Status[]>>={placed:['canceled'],accepted:['canceled'],sent:['done']};
export const shopMoves:Partial<Record<Status,Status[]>>={placed:['accepted','rejected'],accepted:['sent','rejected'],sent:['done']};
export async function moveOrder(pool:Pool,by:{token:string}|{code:string},to:Status){
  const buyer='token' in by,moves=buyer?buyerMoves:shopMoves;
  const from=statuses.filter(status=>moves[status]?.includes(to));
  return Boolean((await pool.query(`WITH moved AS (UPDATE site_orders SET status=$1,updated_at=now() WHERE ${buyer?'access_hash':'code'}=$2 AND status=ANY($3) RETURNING id,status,recipient),
    told AS (INSERT INTO site_mails(order_id,status) SELECT id,status FROM moved WHERE recipient->>'email' IS NOT NULL ON CONFLICT DO NOTHING) SELECT 1 FROM moved`,[to,buyer?hash(by.token):by.code,from])).rowCount);
}
export const recentOrders=async(pool:Pool)=>(await pool.query('SELECT * FROM site_orders ORDER BY created_at DESC LIMIT 100')).rows.map(orderOf);
