import type {Pool,PoolClient} from 'pg';
import type {FastifyInstance} from 'fastify';
import {CheckoutPolicySchema,CheckoutPolicyWriteSchema,RecipientInputSchema,recipientFields,recipientValidators,type CheckoutPolicy} from '../../packages/contracts/retailer-policy.ts';
import {AppError} from '../../packages/contracts/errors.ts';
export async function checkoutPolicy(db:Pool|PoolClient,lock=false):Promise<CheckoutPolicy>{
  const row=(await db.query('SELECT revision,mode,fields FROM checkout_policy WHERE singleton'+(lock?' FOR SHARE':''))).rows[0];
  if(!row)throw new AppError('checkout_policy_unavailable',503);
  return CheckoutPolicySchema.parse({...row,revision:Number(row.revision)});
}
export function validateRecipient(policy:CheckoutPolicy,raw:unknown){
  const input=RecipientInputSchema.parse(raw),result:Record<string,string>={};
  for(const field of recipientFields){
    const value=input[field],mode=policy.fields[field];
    if(mode==='off'){if(value!==undefined)throw new AppError('recipient_field_off',400);continue;}
    if(value===undefined||!value.trim()){if(mode==='required')throw new AppError('recipient_information_required',400);continue;}
    result[field]=recipientValidators[field].parse(value);
  }
  return result;
}
export function storedRecipient(policy:CheckoutPolicy,stored:Record<string,string>){
  return validateRecipient(policy,Object.fromEntries(recipientFields.filter(field=>policy.fields[field]!=='off'&&stored[field]!==undefined).map(field=>[field,stored[field]])));
}
export function registerCheckoutPolicy(app:FastifyInstance,pool:Pool){
  app.get('/commerce/checkout-policy',async()=>checkoutPolicy(pool));
  app.put('/commerce/checkout-policy',async request=>{
    const body=CheckoutPolicyWriteSchema.parse(request.body),db=await pool.connect();
    try{
      await db.query('BEGIN');const row=(await db.query('SELECT revision FROM checkout_policy WHERE singleton FOR UPDATE')).rows[0];
      if(!row||Number(row.revision)!==body.expectedRevision)throw new AppError('checkout_policy_conflict',409);
      if(body.expectedRevision===Number.MAX_SAFE_INTEGER)throw new AppError('checkout_policy_revision_exhausted',409);
      await db.query('UPDATE checkout_policy SET revision=revision+1,mode=$1,fields=$2,updated_at=now() WHERE singleton',[body.mode,body.fields]);
      const policy=await checkoutPolicy(db);await db.query('COMMIT');return policy;
    }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
  });
}
