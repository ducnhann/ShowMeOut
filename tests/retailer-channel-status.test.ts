import {withPreferences} from '../apps/retailer-portal/i18n/preferences.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {channelStatus as renderChannelStatus,type ChannelReadiness} from '../apps/retailer-portal/channel-status.ts';
import {channelsView as renderChannelsView} from '../apps/retailer-portal/channels-view.ts';
import {portalFixture} from './fixtures/retailer-portal.ts';
import {activate,approveMapping} from '../apps/api/catalog.ts';
import {defaultMapping} from '../packages/contracts/catalog.ts';
import {retailerItems} from '../packages/contracts/retailer-fixture.ts';
import {channelPolicy,setChannelPolicy} from '../apps/api/retailer-settings.ts';
import {setCommerceControl} from '../apps/api/commerce-controls.ts';

const writes=[{capability:'cart',writesEnabled:true},{capability:'checkout',writesEnabled:true}];
const ready:ChannelReadiness={catalogActivated:true,sourceState:'connected',checkoutState:'connected',commerceControls:writes,channels:{claude:false,web_agent:false}};

test('derived status covers not ready, ready, active and paused',()=>{
  assert.equal(channelStatus(ready,'claude').state,'ready');
  assert.equal(channelStatus({...ready,channels:{claude:true,web_agent:false}},'claude').label,'Active');
  assert.equal(channelStatus({...ready,channels:{claude:true,web_agent:false}},'web_agent').state,'ready');
  const paused={...ready,commerceControls:[writes[0]!,{capability:'checkout',writesEnabled:false}],channels:{claude:true,web_agent:false}};
  assert.equal(channelStatus(paused,'claude').state,'paused');assert.equal(channelStatus(paused,'web_agent').state,'not_ready');
  assert.match(channelStatus(paused,'claude').checks.find(check=>check.id==='commerce')!.detail,/checkout/);
  for(const broken of [{catalogActivated:false},{sourceState:'unavailable'},{sourceState:undefined},{checkoutState:'not_configured' as const},{checkoutState:undefined}]){
    for(const claude of [false,true])assert.equal(channelStatus({...ready,...broken,channels:{claude,web_agent:false}},'claude').state,'not_ready',JSON.stringify(broken));
  }
  // Unreadable or empty controls never count as a pass.
  for(const commerceControls of [undefined,[]])assert.equal(channelStatus({...ready,commerceControls,channels:{claude:true,web_agent:false}},'claude').state,'paused');
  const checks=channelStatus({...ready,catalogActivated:false},'claude').checks;
  assert.deepEqual(checks.map(check=>[check.id,check.pass]),[['catalog',false],['source',true],['checkout',true],['commerce',true],['toggle',false]]);
  assert.equal(checks[0]!.href,'/catalog');assert.equal(checks[2]!.href,'/checkout');assert.equal(checks[4]!.href,'#channel-settings');
});

test('channels view keeps the save form, escapes data and renders bounded history',()=>{
  const csrf='<input type="hidden" name="csrf" value="token">';
  const html=channelsView({policy:{revision:4,channels:{claude:true,web_agent:false}},readiness:{catalogActivated:true,sourceState:'<b>odd</b>',checkoutState:'connected',commerceControls:writes},
    history:[{revision:4,channels:{claude:true,web_agent:false},changedAt:'2026-10-20T01:02:03.000Z',actor:'abcdef01'}]},csrf);
  assert.match(html,/<h1>AI channels<\/h1>/);assert.match(html,/action="\/actions\/channels"/);assert.match(html,/name="expectedRevision" value="4"/);assert.match(html,/name="claude" checked/);
  assert.match(html,/Revision 4/);assert.match(html,/disabled>Other AI platforms/);assert(html.includes(csrf));
  assert.match(html,/data-channel-status="claude">Not ready</);assert(html.includes('&lt;b&gt;odd&lt;/b&gt;'));assert(!html.includes('<b>odd'));assert.match(html,/href="\/catalog#source">Fix/);
  assert.match(html,/<td>4<\/td><td>On<\/td><td>Off<\/td><td>2026-10-20T01:02:03.000Z<\/td><td class="mono">abcdef01<\/td>/);
  assert.match(channelsView({policy:{revision:1,channels:{claude:false,web_agent:false}},readiness:{catalogActivated:false}},csrf),/Change history could not be loaded/);
  assert.match(channelsView({policy:{revision:1,channels:{claude:false,web_agent:false}},readiness:{catalogActivated:false},history:[]},csrf),/No channel changes have been saved yet/);
});

test('history route is read-scoped, operator-bound and shows only a hash prefix; portal derives live status',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');
  try{
    const get=(token:string)=>fetch(f.apiOrigin+'/admin/channels/history',{headers:{authorization:'Bearer '+token}});
    assert.deepEqual(await (await get(f.readToken)).json(),{history:[]});assert.equal((await get(f.foreignToken)).status,403);
    assert.equal((await fetch(f.apiOrigin+'/admin/channels/history?limit=500',{headers:{authorization:'Bearer '+f.token}})).status,400);
    const login=await f.portal!.inject({url:'/login',headers:{host:'operator.example'}}),cookie=String(login.headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en';
    const page=async()=>{const response=await f.portal!.inject({url:'/channels',headers:{host:'operator.example',cookie}});assert.equal(response.statusCode,200,response.body);return response.body;};
    let html=await page();
    assert.match(html,/data-channel-status="claude">Not ready</);assert.match(html,/No catalog has been accepted yet/);assert.match(html,/No channel changes have been saved yet/);
    const mapping=await approveMapping(f.pool,f.scope,defaultMapping,'status-test');await activate(f.pool,f.scope,mapping,0,{family:'live',observedAt:new Date().toISOString(),revision:1,items:retailerItems,complete:true,total:retailerItems.length});
    html=await page();assert.match(html,/data-channel-status="claude">Ready</);assert.match(html,/data-channel-status="web_agent">Ready</);
    await setChannelPolicy(f.pool,f.scope,{expectedRevision:(await channelPolicy(f.pool,f.scope)).revision,channels:{claude:true,web_agent:false}},'status-operator');
    html=await page();assert.match(html,/data-channel-status="claude">Active</);assert.match(html,/data-channel-status="web_agent">Ready</);
    await setCommerceControl(f.pool,f.scope,{capability:'checkout',writesEnabled:false},'status-operator');
    html=await page();assert.match(html,/data-channel-status="claude">Paused</);assert.match(html,/Writes disabled for: checkout/);
    const body=await (await get(f.token)).json(),actor=String(body.history[0]?.actor);
    assert.deepEqual(body,{history:[{revision:2,channels:{claude:true,web_agent:false},changedAt:body.history[0].changedAt,actor:createHash('sha256').update('status-operator').digest('hex').slice(0,8)}]});
    assert(html.includes(actor));assert(!html.includes(createHash('sha256').update('status-operator').digest('hex')));assert(!html.includes('status-operator'));
  }finally{await f.close();}
});

function channelsView(...args:Parameters<typeof renderChannelsView>){return withPreferences('__Host-portal-language=en',()=>renderChannelsView(...args))}

function channelStatus(...args:Parameters<typeof renderChannelStatus>){return withPreferences('__Host-portal-language=en',()=>renderChannelStatus(...args))}
