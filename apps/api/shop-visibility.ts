import {createHash} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {z} from 'zod';
import type {Scope} from '../../packages/contracts/catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {assess} from '../../packages/contracts/readiness.ts';
import {lockShop} from './catalog-sources.ts';
import {scoped} from './db.ts';
import {orderModes,WebsiteSchema} from '../../packages/contracts/shop-profile.ts';
import {ownPolicies,readinessFacts,type SellerPolicies} from './readiness.ts';

// The shop's own switch (P1-17). Which channels are open at all stays with the super admin.
const ChangeSchema=z.discriminatedUnion('state',[
  // products: the number the person confirmed.
  z.strictObject({state:z.literal('live'),products:z.int().min(0)}),z.strictObject({state:z.literal('paused')})]);
export function registerShopVisibility(app:FastifyInstance,pool:Pool,scope:Scope,operator:(r:FastifyRequest)=>{seller:string;actor:string},policies?:SellerPolicies){
  app.post('/admin/shop-visibility',async req=>{
    const {seller,actor}=operator(req),change=ChangeSchema.parse(req.body);
    // Read before the lock is taken: another service may be slow to answer.
    const text=change.state==='live'?await ownPolicies(policies,seller):undefined;
    return scoped(pool,scope,async db=>{
      // No import can change the shop's products while this lock is held.
      await lockShop(db,scope,seller);
      const now=(await db.query('SELECT visibility FROM shops WHERE seller_id=$1',[seller])).rows[0].visibility;
      if(now===change.state)return {state:now};
      if(change.state==='paused'){if(now!=='live')throw new AppError('shop_not_live',409)}
      else{
        const {readiness}=assess({...await readinessFacts(db,seller),...(text?{policies:text}:{})});
        if(readiness.blockers.length)throw new AppError('shop_not_ready',409);
        if(readiness.unchecked.length)throw new AppError('shop_unchecked',409);
        if(readiness.counts.approvedProducts!==change.products)throw new AppError('product_count_changed',409);
      }
      await db.query('UPDATE shops SET visibility=$2,visibility_changed_at=now() WHERE seller_id=$1',[seller,change.state]);
      await db.query("INSERT INTO platform_events(tenant_id,environment,kind,target,state,reason,actor_hash) VALUES($1,$2,'seller',$3,$4,$5,$6)",
        [scope.tenant,scope.environment,seller,change.state==='live'?'visible':'hidden',change.state==='live'?'Shop tự bật hiển thị với AI':'Shop tự tạm dừng hiển thị với AI',createHash('sha256').update(actor).digest('hex')]);
      return {state:change.state};
    });
  });
  // Where buyers finish an order (ADR 0013, ADR 0016). A website given here is the one that product links are compared with from now on. It has to be
  // verified before buyers are sent there, and selling through ShowMeOut starts with the shop's settings (/admin/shop-checkout).
  app.post('/admin/shop-orders',async req=>{
    const {seller,actor}=operator(req),change=z.strictObject({mode:z.enum(orderModes),website:WebsiteSchema.optional()}).parse(req.body);
    return scoped(pool,scope,async db=>{
      await lockShop(db,scope,seller);
      const now=(await db.query('SELECT order_mode,website,website_verified,hosted_ready FROM shops WHERE seller_id=$1',[seller])).rows[0],website=change.website??now.website as string|null;
      if(change.mode==='website'&&!website)throw new AppError('website_required',409);
      if(change.mode==='website'&&now.order_mode!=='website'&&now.website_verified!==website){
        // Kept, so that the shop can verify it, while buyers go on where they are.
        if(now.website===website)throw new AppError('website_not_verified',409);
        await db.query('UPDATE shops SET website=$2 WHERE seller_id=$1',[seller,website]);
        return {mode:now.order_mode,website};
      }
      if(change.mode==='showmeout'&&now.order_mode!=='showmeout'&&!now.hosted_ready)throw new AppError('shop_checkout_incomplete',409);
      if(now.order_mode===change.mode&&now.website===website)return {mode:change.mode,website};
      await db.query('UPDATE shops SET order_mode=$2,website=$3 WHERE seller_id=$1',[seller,change.mode,website]);
      await db.query("INSERT INTO platform_events(tenant_id,environment,kind,target,state,reason,actor_hash) VALUES($1,$2,'seller',$3,'active',$4,$5)",
        [scope.tenant,scope.environment,seller,change.mode==='website'?'Shop chuyển khách sang web '+website:'Shop nhận đơn qua ShowMeOut',createHash('sha256').update(actor).digest('hex')]);
      return {mode:change.mode,website};
    });
  });
}
