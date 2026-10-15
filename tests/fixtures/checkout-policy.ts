import assert from 'node:assert/strict';
import type {FastifyInstance} from 'fastify';
import {randomUUID} from 'node:crypto';
import {retailerItems} from '../../packages/contracts/retailer-fixture.ts';
export const syntheticRecipient={name:'Test recipient',phone:'0900000000',address:'Synthetic test address'};
export const hiddenField=(html:string,name:string)=>html.match(new RegExp(`name="${name}" value="([^"]+)"`))![1]!;
export async function reviewWithRecipient(retailer:FastifyInstance,id:string,cookie:string){
  const form=await retailer.inject({url:`/checkout/${id}/requirements`,headers:{cookie}});assert.equal(form.statusCode,200);
  const saved=await retailer.inject({method:'POST',url:`/checkout/${id}/requirements`,headers:{cookie},payload:{csrf:hiddenField(form.body,'csrf'),...syntheticRecipient}});assert.equal(saved.statusCode,303);
  return retailer.inject({url:`/checkout/${id}`,headers:{cookie}});
}
export function retailerJourney(origin:string,proof:string,hostedOrigin='https://retailer.example'){
  const call=(route:string,body?:unknown,cookie?:string,method=body?'POST':'GET')=>fetch(origin+route,{method,redirect:'manual',headers:{origin:hostedOrigin,...(cookie?{cookie}:{}),...(route.startsWith('/commerce/')?{authorization:'Bearer '+proof}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const operation=async(input:object)=>(await(await call('/commerce/operations',{operationId:randomUUID(),...input})).json() as any);
  const checkout=async()=>{const ownerKey=randomUUID(),cart=await operation({type:'create_cart',ownerKey,items:[{variantId:retailerItems[0]!.ma_bien_the,quantity:1}]});return(await operation({type:'create_checkout',ownerKey,cartId:cart.cart.id,expectedRevision:cart.cart.revision})).checkout;};
  return {call,checkout};
}
