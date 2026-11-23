import type {Pool,PoolClient} from 'pg';
import type {FastifyInstance} from 'fastify';
import {StorePoliciesSchema,StorePoliciesWriteSchema,type StorePolicies} from '../../packages/contracts/store-policies.ts';
import {AppError} from '../../packages/contracts/errors.ts';
// Shipping, returns, contact and FAQ text the retailer publishes for shoppers' questions. Same revision contract as the checkout policy.
export async function storePolicies(db:Pool|PoolClient):Promise<StorePolicies>{
  const row=(await db.query('SELECT revision,shipping,returns,contact,faq FROM store_policies WHERE singleton')).rows[0];
  if(!row)throw new AppError('store_policies_unavailable',503);
  return StorePoliciesSchema.parse({...row,revision:Number(row.revision)});
}
// One shop's own policy. A shop that has published nothing falls back to the marketplace text, so a checkout page is never blank.
export async function sellerStorePolicies(db:Pool|PoolClient,sellerId?:string|null):Promise<{policies:StorePolicies;own:boolean}>{
  if(sellerId){
    const row=(await db.query('SELECT revision,shipping,returns,contact,faq FROM seller_store_policies WHERE seller_id=$1',[sellerId])).rows[0];
    if(row)return {policies:StorePoliciesSchema.parse({...row,revision:Number(row.revision)}),own:true};
  }
  return {policies:await storePolicies(db),own:false};
}
export function registerStorePolicies(app:FastifyInstance,pool:Pool){
  app.get('/commerce/store-policies',async()=>storePolicies(pool));
  // One shop's own text, for that shop's operators. A shop with no row yet reads the marketplace text (own:false) and its first save
  // creates its row, so it never changes what other shops fall back to.
  const sellerParam=(params:unknown)=>{const id=String((params as {sellerId?:unknown}).sellerId??'');if(!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id))throw new AppError('invalid_seller',400);return id;};
  app.get('/commerce/store-policies/sellers/:sellerId',async request=>sellerStorePolicies(pool,sellerParam(request.params)));
  app.put('/commerce/store-policies/sellers/:sellerId',async request=>{
    const sellerId=sellerParam(request.params),body=StorePoliciesWriteSchema.parse(request.body),db=await pool.connect();
    try{
      await db.query('BEGIN');
      const own=(await db.query('SELECT revision FROM seller_store_policies WHERE seller_id=$1 FOR UPDATE',[sellerId])).rows[0];
      const current=own?Number(own.revision):(await storePolicies(db)).revision;
      if(current!==body.expectedRevision)throw new AppError('store_policies_conflict',409);
      if(body.expectedRevision===Number.MAX_SAFE_INTEGER)throw new AppError('store_policies_revision_exhausted',409);
      await db.query(`INSERT INTO seller_store_policies(seller_id,revision,shipping,returns,contact,faq) VALUES($1,$2,$3,$4,$5,$6)
        ON CONFLICT(seller_id) DO UPDATE SET revision=excluded.revision,shipping=excluded.shipping,returns=excluded.returns,contact=excluded.contact,faq=excluded.faq,updated_at=now()`,
      [sellerId,body.expectedRevision+1,body.shipping,body.returns,body.contact,JSON.stringify(body.faq)]);
      const policies=await sellerStorePolicies(db,sellerId);await db.query('COMMIT');return policies;
    }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
  });
  app.put('/commerce/store-policies',async request=>{
    const body=StorePoliciesWriteSchema.parse(request.body),db=await pool.connect();
    try{
      await db.query('BEGIN');const row=(await db.query('SELECT revision FROM store_policies WHERE singleton FOR UPDATE')).rows[0];
      if(!row||Number(row.revision)!==body.expectedRevision)throw new AppError('store_policies_conflict',409);
      if(body.expectedRevision===Number.MAX_SAFE_INTEGER)throw new AppError('store_policies_revision_exhausted',409);
      await db.query('UPDATE store_policies SET revision=revision+1,shipping=$1,returns=$2,contact=$3,faq=$4,updated_at=now() WHERE singleton',[body.shipping,body.returns,body.contact,JSON.stringify(body.faq)]);
      const policies=await storePolicies(db);await db.query('COMMIT');return policies;
    }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
  });
}
