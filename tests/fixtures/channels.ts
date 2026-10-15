import {approveMapping} from '../../apps/api/catalog.ts';
import {channelPolicy,setChannelPolicy} from '../../apps/api/retailer-settings.ts';
import {prepareOperation} from '../../apps/api/operations.ts';
// Legacy synthetic protocol fixtures explicitly opt in; production mapping approval never enables channels.
export async function approveFixtureMapping(...args:Parameters<typeof approveMapping>){
  const id=await approveMapping(...args);const policy=await channelPolicy(args[0],args[1]);
  if(!policy.channels.claude||!policy.channels.web_agent)await setChannelPolicy(args[0],args[1],{expectedRevision:policy.revision,channels:{claude:true,web_agent:true}},'synthetic-test-fixture');return id;
}
export const prepareFixtureOperation:typeof prepareOperation=(pool,scope,owner,...args)=>prepareOperation(pool,scope,{...owner,channel:'claude'},...args);
