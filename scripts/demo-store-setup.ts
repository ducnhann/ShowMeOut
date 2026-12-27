import type {Pool} from 'pg';
import {apiServer,type ApiConfig} from '../apps/api/server.ts';
import {scoped} from '../apps/api/db.ts';
import {placeholderOwner} from '../apps/api/demo-store-owners.ts';
import {demoStores} from '../packages/contracts/demo-stores.ts';

// The sample stores used to be sellers of the retailer's shared feed, which nobody signs in for. A saved database still holds
// those offers: they are withdrawn, so that the stores' own databases are the only place these products come from.
export async function retireSharedFeed(pool:Pool,config:Pick<ApiConfig,'scope'>){
  return scoped(pool,config.scope,async db=>(await db.query(`UPDATE variants SET tombstone_revision=(item->>'sourceRevision')::bigint
    WHERE tombstone_revision IS NULL AND NOT starts_with(source_id,'shop:')`)).rowCount??0);
}

// The address a store's notices and new orders go to, unless its owner has set another in the Portal. A changed address moves the
// store: the account that took it over with the old one lets go, and the next sign-in with the new one takes it.
export async function setStoreEmails(pool:Pool,retailer:Pool,config:Pick<ApiConfig,'scope'>,emails:Map<string,string>){
  const moved:string[]=[];
  for(const [code,email] of emails){
    const shop=await scoped(pool,config.scope,async db=>(await db.query(`SELECT s.email,s.owner_subject,o.decided_by='demo-store-email' AS claimed FROM shops s
      LEFT JOIN operators o ON o.subject=s.owner_subject WHERE s.seller_id=$1`,[code])).rows[0]) as {email:string;owner_subject:string;claimed:boolean|null}|undefined;
    const placeholder=placeholderOwner(code),unowned=!shop||shop.owner_subject===placeholder;
    // Nobody has been in the Portal for a store without an owner, so whatever address it has came from here.
    const old=[code+'@shops.example',code+'@example.com',...(shop?[shop.email]:[])];
    await retailer.query(`UPDATE seller_checkouts SET order_email=$2,order_email_verified_at=now(),updated_at=now()
      WHERE seller_id=$1 AND order_email<>$2 AND ($3 OR order_email=ANY($4))`,[code,email,unowned,old]);
    await retailer.query(`UPDATE seller_store_policies SET contact=$2,revision=revision+1,updated_at=now()
      WHERE seller_id=$1 AND contact<>$2 AND ($3 OR contact=ANY($4))`,[code,email,unowned,old]);
    if(!shop||shop.email===email||!unowned&&!shop.claimed)continue;
    await scoped(pool,config.scope,async db=>{
      await db.query('UPDATE shops SET email=$2,owner_subject=$3 WHERE seller_id=$1',[code,email,placeholder]);
      if(!unowned)await db.query(`UPDATE operators SET state='revoked',seller_id=NULL,decided_at=now(),decision_reason='The store moved to another address.' WHERE subject=$1`,[shop.owner_subject]);
    });
    moved.push(code);
  }
  return moved;
}

// Each store goes through the same steps as any shop, with a placeholder owner until its real one signs in: registration,
// approval, import, review, policies and the switch. A store that exists is left as its owner has it.
export async function registerDemoStores(pool:Pool,config:Pick<ApiConfig,'scope'|'sourceKeys'|'storePolicies'|'shopSources'|'codOrders'>,emails:Map<string,string>,runImports:()=>Promise<unknown>){
  const host='bootstrap.example',boss='demo:admin';
  const app=apiServer(pool,{...config,origin:'https://'+host,issuer:'https://identity.example/',superAdminSubjects:[boss],
    authenticate:async auth=>({subject:auth!.slice(7),client:'bootstrap',scopes:['catalog:read','catalog:write']})});
  const registered:string[]=[];
  try{
    for(const store of demoStores){
      const owner=placeholderOwner(store.code);
      const call=async(path:string,payload?:object,method:'GET'|'POST'|'PUT'=payload?'POST':'GET',actor=owner)=>{
        const reply=await app.inject({method,url:'/admin/'+path,headers:{host,authorization:'Bearer '+actor},payload});
        if(reply.statusCode>=300)throw new Error(`${store.name} ${path}: ${reply.statusCode} ${reply.json().error}`);
        return reply.json();
      };
      const now=await scoped(pool,config.scope,async db=>(await db.query('SELECT owner_subject,visibility FROM shops WHERE seller_id=$1',[store.code])).rows[0]);
      if(now&&(now.owner_subject!==owner||now.visibility!=='not_live'))continue;
      if(!now){
        await call('access/request',{shopCode:store.code,shopName:store.name,contactName:'Demo Owner',email:emails.get(store.code)??store.code+'@example.com',phone:'0901234567',orderMode:'showmeout',industry:'fashion',acceptTerms:true});
        await call('platform/shops',{sellerId:store.code,state:'active'},'PUT',boss);
      }
      // Reading the delivery settings tells the catalog that buyers can order here.
      if(config.codOrders)await call('shop-checkout');
      await runImports();
      const review=(await call('platform/review?shop='+store.code,undefined,'GET',boss)).selected;
      if(review?.meeting)await call('platform/review',{shop:store.code,digest:review.digest},'POST',boss);
      const {policies}=await call('store-policies');
      await call('store-policies',{expectedRevision:policies.revision,shipping:store.name+' giao trong 2 đến 5 ngày.',returns:'Đổi trả trong 7 ngày nếu sản phẩm còn nguyên tem.',contact:emails.get(store.code)??store.code+'@example.com',faq:[]},'PUT');
      const products=(await call('readiness')).counts.approvedProducts;
      await call('shop-visibility',{state:'live',products});
      registered.push(store.name);
    }
    return registered;
  }finally{await app.close()}
}
