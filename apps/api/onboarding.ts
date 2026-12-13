import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {z} from 'zod';
import type {Scope} from '../../packages/contracts/catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {scoped} from './db.ts';
import {lockShop} from './catalog-sources.ts';

export const onboardingSystems=['kiotviet','sapo','haravan','shopify','export','database','excel'] as const;
export const catalogSizes=['under_100','100_1000','1000_10000','over_10000'] as const;
export const onboardingStates=['new','in_progress','done'] as const;
export const OnboardingInput=z.strictObject({system:z.enum(onboardingSystems),catalogSize:z.enum(catalogSizes),
  contact:z.string().trim().min(3).max(200),note:z.string().trim().max(1000).default('')});
export const OnboardingRequest=OnboardingInput.extend({id:z.uuid(),sellerId:z.string(),shopName:z.string(),status:z.enum(onboardingStates),createdAt:z.iso.datetime()});
export const OnboardingList=z.strictObject({requests:z.array(OnboardingRequest)});
export type OnboardingRequest=z.infer<typeof OnboardingRequest>;

// Open requests first, oldest first. The longest notes still fit the Portal's 256 KB reads.
export const ONBOARDING_PAGE=30;
const select=`SELECT o.id,o.seller_id AS "sellerId",s.name AS "shopName",o.system,o.catalog_size AS "catalogSize",o.contact,o.note,o.status,o.created_at AS "createdAt"
  FROM onboarding_requests o JOIN shops s USING(tenant_id,environment,seller_id)`;

export function registerOnboarding(app:FastifyInstance,pool:Pool,scope:Scope,operator:(r:FastifyRequest)=>{seller:string;actor:string},superActor:(r:FastifyRequest)=>string){
  app.get('/admin/onboarding-requests',async req=>scoped(pool,scope,async db=>({
    requests:(await db.query(select+' WHERE o.seller_id=$1 ORDER BY o.created_at DESC LIMIT 5',[operator(req).seller])).rows})));
  app.post('/admin/onboarding-requests',async(req,reply)=>{
    const {seller,actor}=operator(req),input=OnboardingInput.parse(req.body);
    return scoped(pool,scope,async db=>{
      await lockShop(db,scope,seller);
      // One open request per shop: sending the form again corrects it.
      const open=await db.query(`UPDATE onboarding_requests SET system=$2,catalog_size=$3,contact=$4,note=$5,updated_at=now()
        WHERE seller_id=$1 AND status<>'done' RETURNING id`,[seller,input.system,input.catalogSize,input.contact,input.note]);
      if(open.rowCount)return {id:open.rows[0].id};
      // A super admin may reopen an older request at this moment. It is then the one that is corrected.
      const row=await db.query(`INSERT INTO onboarding_requests(tenant_id,environment,seller_id,system,catalog_size,contact,note,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT(tenant_id,environment,seller_id) WHERE status<>'done' DO UPDATE SET
          system=excluded.system,catalog_size=excluded.catalog_size,contact=excluded.contact,note=excluded.note,updated_at=now() RETURNING id`,[scope.tenant,scope.environment,seller,input.system,input.catalogSize,input.contact,input.note,actor]);
      reply.code(201);
      return {id:row.rows[0].id};
    });
  });
  app.get('/admin/platform/onboarding-requests',async req=>{
    superActor(req);
    return scoped(pool,scope,async db=>({requests:(await db.query(select+` ORDER BY (o.status='done'),
      CASE WHEN o.status='done' THEN NULL ELSE o.created_at END,o.created_at DESC LIMIT ${ONBOARDING_PAGE}`)).rows}));
  });
  app.put('/admin/platform/onboarding-requests',async req=>{
    superActor(req);
    const {id,status}=z.strictObject({id:z.uuid(),status:z.enum(onboardingStates)}).parse(req.body);
    return scoped(pool,scope,async db=>{
      const current=(await db.query('SELECT seller_id,status FROM onboarding_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!current)throw new AppError('request_not_found',404);
      // A newer open request wins over reopening an old one.
      if(current.status==='done'&&status!=='done'&&(await db.query("SELECT FROM onboarding_requests WHERE seller_id=$1 AND status<>'done'",[current.seller_id])).rowCount)
        throw new AppError('request_superseded',409);
      // The shop may send a new request at this moment.
      await db.query('UPDATE onboarding_requests SET status=$2,updated_at=now() WHERE id=$1',[id,status]).catch(error=>{
        throw error.code==='23505'?new AppError('request_superseded',409):error;
      });
      return {id,status};
    });
  });
}
