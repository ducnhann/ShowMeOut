import type {Channel} from '../../packages/contracts/retailer-settings.ts';

// Derived from recorded facts only. `undefined` means the portal could not read that fact, which never counts as a pass.
export type ChannelReadiness={catalogActivated:boolean;sourceState?:string;checkoutState?:'connected'|'not_configured';
  commerceControls?:{capability:string;writesEnabled:boolean}[];channels:Record<Channel,boolean>};
export type ChannelCheck={id:'catalog'|'source'|'checkout'|'commerce'|'toggle';label:string;pass:boolean;detail:string;href?:string};
export type ChannelState='not_ready'|'ready'|'active'|'paused';
export const channelStateLabels:Record<ChannelState,string>={not_ready:'Not ready',ready:'Ready',active:'Active',paused:'Paused'};

export function channelChecks(input:ChannelReadiness,channel:Channel):ChannelCheck[]{
  const disabled=input.commerceControls?.filter(control=>!control.writesEnabled).map(control=>control.capability)??[];
  return [
    {id:'catalog',label:'Accepted catalog exists',pass:input.catalogActivated,detail:input.catalogActivated?'An import has activated a catalog generation.':'No catalog has been accepted yet. Preview, approve and import a mapping.',href:'/catalog'},
    {id:'source',label:'Catalog source connected',pass:input.sourceState==='connected',detail:input.sourceState===undefined?'Source status could not be read.':`Source is ${input.sourceState.replaceAll('_',' ')}.`,href:'/catalog#source'},
    {id:'checkout',label:'Retailer checkout configured',pass:input.checkoutState==='connected',detail:input.checkoutState==='connected'?'Checkout policy is connected.':input.checkoutState==='not_configured'?'Retailer checkout is not configured.':'Checkout policy could not be read.',href:'/checkout'},
    {id:'commerce',label:'Commerce controls allow writes',pass:!!input.commerceControls?.length&&!disabled.length,detail:!input.commerceControls?'Commerce controls could not be read.':!input.commerceControls.length?'No commerce controls were reported.':disabled.length?`Writes disabled for: ${disabled.join(', ')}. The deployment administrator controls this switch.`:'Cart and checkout writes are enabled.'},
    {id:'toggle',label:'Channel turned on',pass:input.channels[channel],detail:input.channels[channel]?'Channel is on in the saved settings.':'Channel is off in the saved settings.',href:'#channel-settings'},
  ];
}

export function channelStatus(input:ChannelReadiness,channel:Channel):{state:ChannelState;label:string;checks:ChannelCheck[]}{
  const checks=channelChecks(input,channel),pass=(id:ChannelCheck['id'])=>checks.find(check=>check.id===id)!.pass;
  const prerequisites=pass('catalog')&&pass('source')&&pass('checkout');
  // Paused: the retailer turned the channel on, but the commerce kill switch blocks new writes.
  const state:ChannelState=!prerequisites?'not_ready':pass('toggle')?(pass('commerce')?'active':'paused'):pass('commerce')?'ready':'not_ready';
  return {state,label:channelStateLabels[state],checks};
}
