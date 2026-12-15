import {withPreferences} from '../apps/retailer-portal/i18n/preferences.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {portalFixture} from './fixtures/retailer-portal.ts';
import {scoped} from '../apps/api/db.ts';
import {activate,approveMapping} from '../apps/api/catalog.ts';
import {defaultMapping} from '../packages/contracts/catalog.ts';
import {retailerItems} from '../packages/contracts/retailer-fixture.ts';
import {portalPage as renderPortalPage,type Status} from '../apps/retailer-portal/view.ts';
import {QUARANTINE_DISPLAY_LIMIT} from '../apps/retailer-portal/imports-view.ts';
import {emptyCatalogStatus} from './fixtures/retailer-status.ts';

const page=(status:Status)=>portalPage('/imports',undefined,{},{state:'connected',fields:[]},status);
const importId='22222222-2222-4222-8222-222222222222',oldId='33333333-3333-4333-8333-333333333333';

test('/imports empty states for history, jobs and data quality',()=>{
  const html=page(emptyCatalogStatus);
  assert.match(html,/<title>Import history/);
  assert.doesNotMatch(html,/id="jobs"|id="imports"/);
  assert.match(html,/No import has run yet, so there is nothing to report\./);assert.match(html,/href="\/catalog"/);
  const history=page({...emptyCatalogStatus,catalog:{generation:0,source_revision:0,activated_at:null}});
  assert.match(history,/No imports yet\./);assert.match(history,/No import jobs yet\./);
  assert.match(history,/<dt><strong>dead<\/strong><\/dt>/);
});

test('/imports history marks the active generation, rate rounds down, and a clean import says so',()=>{
  const html=page({catalog:{generation:2,source_revision:5,activated_at:'2026-10-16T00:00:00Z'},
    imports:[{id:importId,received:3,accepted:3,quarantined:0,created_at:'2026-10-16T00:00:00Z',generation:2},{id:oldId,received:3,accepted:2,quarantined:1,created_at:'2026-10-15T00:00:00Z',generation:1}],
    jobs:[{id:randomUUID(),mapping_id:randomUUID(),state:'pending',attempts:1,error_code:'incomplete_snapshot',available_at:'2026-10-16T00:01:00Z'}],quarantine:[],quarantineReasons:[]});
  const rows=html.split('<tr>');
  assert.match(rows.find(row=>row.includes('<td>2</td>'))!,/100%.*Active/);assert.match(rows.find(row=>row.includes('<td>1</td>'))!,/66\.6%.*Superseded/);
  assert.match(html,/Retry not before 16\/10\/2026, 07:01 UTC\+7/);assert.match(html,/incomplete_snapshot<\/span><br><span class="muted">The source returned an incomplete snapshot/);
  assert.match(html,/quarantined no records\. All 3 received rows were accepted\./);
  assert(!html.includes('more quarantined'));
});

test('/imports data quality groups the latest import, limits the list honestly and escapes source data',()=>{
  const records=Array.from({length:QUARANTINE_DISPLAY_LIMIT+10},(_,i)=>({import_id:importId,source_id:i?`bad-${i}`:'<script>x</script>',reason:'invalid_source_item'}));
  const html=page({catalog:{generation:1,source_revision:1,activated_at:'2026-10-16T00:00:00Z'},
    imports:[{id:importId,received:200,accepted:80,quarantined:120,created_at:'2026-10-16T00:00:00Z',generation:1}],jobs:[],
    quarantine:[...records,{import_id:oldId,source_id:'older-import',reason:'invalid_source_item'}],quarantineReasons:[{reason:'invalid_source_item',count:120}]});
  assert.match(html,/quarantined 120 of 200 received rows/);assert.match(html,/<td class="mono">invalid_source_item<\/td><td>120<\/td><td>The row did not pass mapping validation/);
  assert.equal(html.match(/<tr><td class="mono">bad-/g)!.length,QUARANTINE_DISPLAY_LIMIT-1);
  assert.match(html,new RegExp(`${120-QUARANTINE_DISPLAY_LIMIT} more quarantined records not shown\\.`));
  assert(!html.includes('<script>x'));assert.match(html,/&lt;script&gt;x/);assert(!html.includes('older-import'));
  assert.match(page({...emptyCatalogStatus,imports:[{id:importId,received:2,accepted:1,quarantined:1,created_at:'t',generation:1}]}),/Reason counts were not reported\.[\s\S]*No quarantined records were returned for this import\.[\s\S]*1 more quarantined record not shown\./);
});

test('GET /admin/imports reports received, retry time and full reason counts; the portal renders them',{timeout:120000},async()=>{
  const f=await portalFixture();
  try{
    const mapping=await approveMapping(f.pool,f.scope,defaultMapping,'imports-test');
    const invalid=Array.from({length:3},(_,i)=>({...retailerItems[0]!,ma_bien_the:`bad-${i}`,gia_ban:'12.5'}));
    await activate(f.pool,f.scope,mapping,0,{family:'live',observedAt:new Date().toISOString(),revision:1,items:[...retailerItems,...invalid],complete:true,total:retailerItems.length+3});
    await scoped(f.pool,f.scope,db=>db.query("INSERT INTO jobs(tenant_id,environment,mapping_id,state,attempts,error_code) VALUES($1,$2,$3,'dead',3,'older_snapshot')",[f.scope.tenant,f.scope.environment,mapping]));
    const body=(await f.apiCall('/admin/imports')).body;
    assert.equal(body.imports[0].received,retailerItems.length+3);assert.equal(body.imports[0].quarantined,3);
    assert.deepEqual(body.quarantineReasons,[{reason:'invalid_source_item',count:3}]);
    assert.deepEqual(body.quarantine.map((row:{source_id:string})=>row.source_id),['bad-0','bad-1','bad-2']);
    assert.equal(body.jobs[0].error_code,'older_snapshot');assert.equal(typeof body.jobs[0].available_at,'string');
    const cookie=String((await f.portal!.inject({url:'/login',headers:{host:'operator.example'}})).headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en';
    const html=(await f.portal!.inject({url:'/imports',headers:{host:'operator.example',cookie}})).body;
    assert.match(html,/<span class="badge ok">Active<\/span>/);assert.match(html,/quarantined 3 of \d+ received rows/);
    assert.match(html,/<td class="mono">bad-2<\/td>/);assert.match(html,/older_snapshot<\/span><br><span class="muted">The source revision is older/);
  }finally{await f.close();}
});

function portalPage(...args:Parameters<typeof renderPortalPage>){return withPreferences('__Host-portal-language=en',()=>renderPortalPage(...args))}
