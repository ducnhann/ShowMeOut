import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import path from 'node:path';
import {portalFixture} from './fixtures/retailer-portal.ts';
import {englishMapping} from './fixtures/retailer-adapter.ts';
import {scoped} from '../apps/api/db.ts';
import {setCommerceControl} from '../apps/api/commerce-controls.ts';
import {retailerPortal} from '../apps/retailer-portal/server.ts';

const hash=(value:string)=>createHash('sha256').update(value).digest('hex').slice(0,8);
const fakePortal=(remote:Parameters<typeof retailerPortal>[0]['remote'])=>retailerPortal({origin:'https://operator.example',middlewareOrigin:'https://api.example',journalPath:path.resolve('.cache/r2',randomUUID()+'.sqlite'),
  login:{issuer:'https://identity.example/',clientId:'portal',clientSecret:'secret-client',audience:'api'},
  registerLogin:(app,journal)=>{app.get('/login',async(_request,reply)=>{
    const raw=randomBytes(32).toString('base64url');
    journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires,account) VALUES(?,?,?,?,?,?)').run(createHash('sha256').update(raw).digest('hex'),'operator','private-token-sentinel','csrf-fixture',Date.now()+60000,'operator');
    return reply.header('set-cookie',`__Host-smo_operator=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax`).redirect('/catalog');
  });},remote});
const signIn=async(app:Awaited<ReturnType<typeof retailerPortal>>)=>String((await app.inject({url:'/login',headers:{host:'operator.example'}})).headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en';

test('operations summary is an operator read with hashed actors and exact rate-limit rejections; the super admin\'s health page is read-only',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example',undefined,{superAdminSubjects:['operator']});
  try{
    await setCommerceControl(f.pool,f.scope,{capability:'cart',writesEnabled:false},'portal-fixture:operator');
    await scoped(f.pool,f.scope,db=>db.query("INSERT INTO request_limits VALUES($1,$2,'limited-client',date_trunc('minute',now()),125)",[f.scope.tenant,f.scope.environment]));
    const read=await f.apiCall('/admin/operations-summary',undefined,f.readToken);
    assert.equal(read.status,200);
    assert.deepEqual(read.body.commerceControlEvents.map((row:{capability:string;writesEnabled:boolean;actor:string})=>[row.capability,row.writesEnabled,row.actor]),[['cart',false,hash('portal-fixture:operator')]]);
    assert.equal(read.body.requestLimits.rejectedRequests,5);assert.equal(read.body.requestLimits.limitedClients,1);assert.equal(read.body.requestLimits.limitPerMinute,120);
    assert(!JSON.stringify(read.body).includes('portal-fixture:operator'));assert(!JSON.stringify(read.body).includes('limited-client'));
    assert.equal((await f.apiCall('/admin/operations-summary',undefined,f.foreignToken)).status,403);
    assert.equal((await f.apiCall('/admin/operations-summary?x=1',undefined,f.readToken)).status,400);
    const cookie=await signIn(f.portal!);
    // The old retailer tab leads to the platform page; a super admin reads connection health there.
    const moved=await f.portal!.inject({url:'/operations',headers:{host:'operator.example',cookie}});assert.equal(moved.headers.location,'/platform/health');
    const page=await f.portal!.inject({url:'/platform/health',headers:{host:'operator.example',cookie}});
    assert.equal(page.statusCode,200);
    assert.match(page.body,/<h1>Connection health<\/h1>/);assert.match(page.body,/id="adapter-health"/);assert.match(page.body,/Healthy and ready/);assert.match(page.body,/Release <span class="mono">catalog-slice<\/span>/);
    assert.match(page.body,/<td>cart<\/td><td><span class="badge ">Disabled<\/span><\/td><td>[0-9/, :]+ UTC\+7<\/td><td class="mono">([0-9a-f]{8})<\/td>/);
    assert(page.body.includes(`<td class="mono">${hash('portal-fixture:operator')}</td>`));assert.match(page.body,/<td>checkout<\/td><td><span class="badge ok">Enabled<\/span><\/td><td>Never changed \(default\)<\/td>/);
    assert.match(page.body,/id="rate-limits"><h2>Request limits<\/h2><div class="metric-grid"><div><p class="muted">Rejected requests<\/p><p class="metric">5<\/p>/);
    assert.match(page.body,/id="shopping-status"><h2>Guest shopping<\/h2><div class="metric-grid">/);assert.match(page.body,/<li><strong>UCP<\/strong> · blocked — platform client not configured<\/li>/);
    assert.match(page.body,/deployment administrator action/);
    for(const secret of ['portal-fixture:operator','limited-client',f.token])assert(!page.body.includes(secret));
    assert.doesNotMatch(page.body,/action="\/actions\//);
    assert.match(page.body,/<a href="\/platform\/orders" >All orders<\/a><a href="\/platform\/complaints" >Complaints<\/a><a href="\/platform\/health" aria-current="page">Connection health<\/a><a href="\/access" >Portal access<\/a><a href="\/platform\/audit" >Audit log<\/a><a href="\/notices" >Notifications<\/a><\/nav>/);
    for(const retailerTab of ['/catalog','/checkout','/channels','/policies'])assert(!page.body.includes(`href="${retailerTab}"`),retailerTab);
    // A super admin opening a retailer page is sent to the platform, and cannot use a retailer action.
    assert.equal((await f.portal!.inject({url:'/catalog',headers:{host:'operator.example',cookie}})).headers.location,'/platform');
  }finally{await f.close();}
});

test('operations page renders each unreadable fact as unavailable without hiding the rest',async()=>{
  const calls:string[]=[];
  const app=await fakePortal(async(endpoint)=>{const p=endpoint.pathname;calls.push(endpoint.href);
    if(p==='/admin/access')return {status:200,body:{subject:'operator',access:{subject:'operator',email:null,role:'super_admin',state:'approved',requestedAt:'2026-10-01T10:00:00.000Z',decidedAt:null}}};
    if(p==='/admin/source')return {status:200,body:{state:'not_configured',fields:[]}};
    if(p==='/admin/imports')return {status:200,body:{catalog:null,imports:[],jobs:[],quarantine:[]}};
    if(p==='/admin/mappings')return {status:200,body:{mappings:[]}};
    if(p==='/health')return {status:200,body:{status:'ok',release:'catalog-slice',mcpAuth:'none',commerce:'demo_enabled',ucpCommerce:'blocked'}};
    if(p==='/ready')return {status:500,body:{error:'internal_error'}};
    if(p==='/admin/commerce-controls')return {status:200,body:{controls:[{capability:'cart',writesEnabled:true,changedBy:'<script>op</script>',changedAt:'2026-10-01T10:00:00.000Z'},{capability:'checkout',writesEnabled:true,changedBy:'initial_default',changedAt:'2026-10-01T10:00:00.000Z'}]}};
    if(p==='/admin/capabilities')return {status:200,body:{catalog:{state:'enabled',backend:'synthetic'},commerce:{state:'demo_enabled',backend:'synthetic'},commerceControls:[],ucp:{state:'enabled',capabilities:['dev.ucp.shopping.catalog.search','<b>x</b>']}}};
    return {status:403,body:{error:'insufficient_scope'}};
  });
  try{
    const page=await app.inject({url:'/platform/health',headers:{host:'operator.example',cookie:await signIn(app)}});
    assert.equal(page.statusCode,200);
    assert(calls.includes('https://api.example/health')&&calls.includes('https://api.example/ready'));
    assert.match(page.body,/>Not ready<\/span>/);assert.match(page.body,/Readiness \(database reachable\)<\/p><p role="status">Unavailable · <span class="mono">internal_error<\/span>/);
    assert(page.body.includes(`<td class="mono">${hash('<script>op</script>')}</td>`));assert(!page.body.replace('<script src="/assets/fields.js" defer></script>','').includes('script'));
    assert.match(page.body,/<td>checkout<\/td><td><span class="badge ok">Enabled<\/span><\/td><td>Never changed \(default\)<\/td><td class="mono">—<\/td>/);
    assert.match(page.body,/id="shopping-status"><h2>Guest shopping<\/h2><p role="status">Unavailable · <span class="mono">insufficient_scope<\/span>/);
    assert.match(page.body,/Change history could not be loaded/);
    // A capability list that fails validation is reported, not rendered.
    assert.match(page.body,/id="capabilities"><h2>Capabilities<\/h2><p role="status">Unavailable · <span class="mono">unexpected_response<\/span>/);assert(!page.body.includes('<b>x'));
  }finally{await app.close();}
});

test('catalog connection actions return to their own section on success and failure',async()=>{
  const mode:Record<string,boolean>={};const mappingId=randomUUID();let lastMapping:unknown;
  const app=await fakePortal(async(endpoint,_token,method,body)=>{const p=endpoint.pathname;
    if(p==='/admin/access')return {status:200,body:{subject:'operator',access:{subject:'operator',email:null,role:'operator',state:'approved',requestedAt:'2026-10-01T10:00:00.000Z',decidedAt:null}}};
    if(p==='/admin/source')return {status:200,body:{state:'connected',fields:['a']}};
    if(p==='/admin/imports')return method==='POST'?(mode.importFails?{status:500,body:{error:'boom'}}:{status:200,body:{id:randomUUID()}}):{status:200,body:{catalog:null,imports:[],jobs:[],quarantine:[]}};
    if(p==='/admin/mappings')return method==='POST'?(mode.approveFails?{status:409,body:{error:'mapping_conflict'}}:(lastMapping=body,{status:200,body:{id:mappingId}})):{status:200,body:{mappings:[]}};
    if(p==='/admin/mappings/'+mappingId)return {status:200,body:{id:mappingId,definition:lastMapping}};
    if(p==='/admin/source/preview')return mode.previewFails?{status:500,body:{error:'boom'}}:{status:200,body:{rows:[{item:{title:'Shirt',variantId:'v1',priceMinor:1000,currency:'VND',availability:'in_stock'},issue:null}],total:1,sampled:1,revision:1}};
    return {status:403,body:{error:'insufficient_scope'}};
  });
  try{
    const cookie=await signIn(app);
    const headers={host:'operator.example',origin:'https://operator.example','content-type':'application/x-www-form-urlencoded',cookie};
    const fields={...Object.fromEntries([...Object.keys(englishMapping.fields)].map(key=>[key,'a'])),inStock:'x',outOfStock:'y'};
    const post=(name:string,form:Record<string,string>={})=>app.inject({method:'POST',url:'/actions/'+name,headers,payload:new URLSearchParams({csrf:'csrf-fixture',...form}).toString()});
    const errorInApproval=/<div id="approval" tabindex="-1"><section class="card" id="action-error"><p tabindex="-1" autofocus role="alert">/;
    mode.approveFails=true;const early=await post('approve');assert.equal(early.statusCode,409);
    assert.match(early.body,/<\/form><\/section><section class="card" id="action-error">/,'without a preview the alert stays below the field form');
    mode.previewFails=true;const failedPreview=await post('preview',fields);assert.equal(failedPreview.statusCode,502);
    assert.match(failedPreview.body,/Preview mapping<\/button><\/fieldset><\/form><\/section><section class="card" id="action-error">/);
    mode.previewFails=false;assert.equal((await post('preview',fields)).headers.location,'/catalog#preview');
    const failedApprove=await post('approve');assert.equal(failedApprove.statusCode,409);assert.match(failedApprove.body,errorInApproval);assert.match(failedApprove.body,/Approval could not finish/);
    assert.equal((failedApprove.body.match(/id="action-error"/g)??[]).length,1);
    mode.approveFails=false;assert.equal((await post('approve')).headers.location,'/catalog#approval');
    mode.importFails=true;const failedImport=await post('import');assert.equal(failedImport.statusCode,502);assert.match(failedImport.body,errorInApproval);assert.match(failedImport.body,/action="\/actions\/import"/);
    mode.importFails=false;assert.equal((await post('import')).headers.location,'/catalog#import');
    assert.match((await app.inject({url:'/catalog',headers:{host:'operator.example',cookie}})).body,/<a href="\/catalog#import">Refresh worker status<\/a>/);
  }finally{await app.close();}
});
