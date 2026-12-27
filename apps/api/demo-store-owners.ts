import type {Pool} from 'pg';
import {z} from 'zod';
import type {Scope} from '../../packages/contracts/catalog.ts';
import {demoStores,isDemoStore} from '../../packages/contracts/demo-stores.ts';
import {briefLocks,scoped} from './db.ts';

// Who owns each sample store: DEMO_STORE_EMAILS=may-studio=a@gmail.com,street-style=b@gmail.com,...
export function demoStoreEmails(value:string|undefined){
  const emails=new Map<string,string>();
  for(const entry of (value??'').split(',').map(part=>part.trim()).filter(Boolean)){
    const [code='',email='']=entry.split('=').map(part=>part.trim().toLowerCase());
    if(!isDemoStore(code)||!z.email().safeParse(email).success||emails.has(code)||[...emails.values()].includes(email))
      throw new Error('DEMO_STORE_EMAILS must be store=email pairs separated by commas, one address per store. Stores: '+demoStores.map(s=>s.code).join(', '));
    emails.set(code,email);
  }
  return emails;
}
export const placeholderOwner=(code:string)=>'demo:'+code;

// The first sign-in with a store's address takes the store over from its placeholder owner. The address comes from the identity
// provider and must be verified there: what someone types into a form proves nothing.
export function demoStoreClaim(pool:Pool,scope:Scope,issuer:string,emails:Map<string,string>,read:typeof fetch=fetch){
  if(scope.environment!=='demo'||!emails.size)return undefined;
  return async(authorization:string,subject:string)=>{
    const reply=await read(new URL('userinfo',issuer),{headers:{authorization},signal:AbortSignal.timeout(5000)}).catch(()=>undefined);
    if(!reply?.ok)return false;
    const who=z.looseObject({sub:z.string(),email:z.string(),email_verified:z.literal(true)}).safeParse(await reply.json().catch(()=>null));
    if(!who.success||who.data.sub!==subject)return false;
    const email=who.data.email.toLowerCase(),code=[...emails].find(([,address])=>address===email)?.[0];
    if(!code)return false;
    return scoped(pool,scope,async db=>{
      await briefLocks(db);
      if((await db.query('SELECT 1 FROM shops WHERE owner_subject=$1',[subject])).rowCount)return false;
      const taken=await db.query('UPDATE shops SET owner_subject=$2,email=$3 WHERE seller_id=$1 AND owner_subject=$4',[code,subject,email,placeholderOwner(code)]);
      if(!taken.rowCount)return false;
      await db.query(`INSERT INTO operators(tenant_id,environment,subject,email,seller_id,role,state,decided_at,decided_by)
        VALUES($1,$2,$3,$4,$5,'operator','approved',now(),'demo-store-email')
        ON CONFLICT(tenant_id,environment,subject) DO UPDATE SET email=excluded.email,seller_id=excluded.seller_id,state='approved',decided_at=now(),decided_by='demo-store-email',decision_reason=NULL
        WHERE operators.role<>'super_admin'`,[scope.tenant,scope.environment,subject,email,code]);
      return true;
    });
  };
}
