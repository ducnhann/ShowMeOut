import {ui,sourceState} from './i18n/preferences.ts';
import type {Channel} from '../../packages/contracts/retailer-settings.ts';

// Derived from recorded facts only. `undefined` means the portal could not read that fact, which never counts as a pass.
export type ChannelReadiness={catalogActivated:boolean;sourceState?:string;checkoutState?:'connected'|'not_configured';
  commerceControls?:{capability:string;writesEnabled:boolean}[];channels:Record<Channel,boolean>};
export type ChannelCheck={id:'catalog'|'source'|'checkout'|'commerce'|'toggle';label:string;pass:boolean;detail:string;href?:string};
export type ChannelState='not_ready'|'ready'|'active'|'paused';
export const channelStateLabels=():Record<ChannelState,string>=>({not_ready:ui().notReady,ready:ui().ready,active:ui().active,paused:ui().paused});

export function channelChecks(input:ChannelReadiness,channel:Channel):ChannelCheck[]{
  const disabled=input.commerceControls?.filter(control=>!control.writesEnabled).map(control=>control.capability)??[];
  return [
    {id:'catalog',label:ui().acceptedCatalogExists,pass:input.catalogActivated,detail:input.catalogActivated?ui().anImportHasActivatedACatalog:ui().noCatalogHasBeenAcceptedYet,href:'/catalog'},
    {id:'source',label:ui().catalogSourceConnected,pass:input.sourceState==='connected',detail:input.sourceState===undefined?ui().sourceStatusCouldNotBeRead:`${ui().sourceIs} ${sourceState(input.sourceState).replaceAll('_',' ')}.`,href:'/catalog#source'},
    {id:'checkout',label:ui().retailerCheckoutConfigured,pass:input.checkoutState==='connected',detail:input.checkoutState==='connected'?ui().checkoutPolicyIsConnected:input.checkoutState==='not_configured'?ui().retailerCheckoutIsNotConfigured:ui().checkoutPolicyCouldNotBeRead,href:'/checkout'},
    {id:'commerce',label:ui().commerceControlsAllowWrites,pass:!!input.commerceControls?.length&&!disabled.length,detail:!input.commerceControls?ui().commerceControlsCouldNotBeRead:!input.commerceControls.length?ui().noCommerceControlsWereReported:disabled.length?`${ui().writesDisabledFor} ${disabled.join(', ')}${ui().theDeploymentAdministratorControlsThisSwitch}`:ui().cartAndCheckoutWritesAreEnabled},
    {id:'toggle',label:ui().channelTurnedOn,pass:input.channels[channel],detail:input.channels[channel]?ui().channelIsOnInTheSaved:ui().channelIsOffInTheSaved,href:'#channel-settings'},
  ];
}

export function channelStatus(input:ChannelReadiness,channel:Channel):{state:ChannelState;label:string;checks:ChannelCheck[]}{
  const checks=channelChecks(input,channel),pass=(id:ChannelCheck['id'])=>checks.find(check=>check.id===id)!.pass;
  const prerequisites=pass('catalog')&&pass('source')&&pass('checkout');
  // Paused: the retailer turned the channel on, but the commerce kill switch blocks new writes.
  const state:ChannelState=!prerequisites?'not_ready':pass('toggle')?(pass('commerce')?'active':'paused'):pass('commerce')?'ready':'not_ready';
  return {state,label:channelStateLabels()[state],checks};
}
