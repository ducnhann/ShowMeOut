import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { retailerPortal } from '../apps/retailer-portal/server.ts';
import {portalFixture} from './fixtures/retailer-portal.ts';
import {englishMapping} from './fixtures/retailer-adapter.ts';
import {approveMapping,searchCatalog} from '../apps/api/catalog.ts';
import {scoped} from '../apps/api/db.ts';
import {apiServer} from '../apps/api/server.ts';

test('portal keeps tokens private, separates cookies and enforces session, Origin and CSRF',async()=>{
  const calls: {path:string;token:string;body:unknown}[]=[];
  const app=await retailerPortal({origin:'https://operator.example',middlewareOrigin:'https://api.example',
    journalPath:path.resolve('.cache/r2',randomUUID()+'.sqlite'),
    login:{issuer:'https://identity.example/',clientId:'portal',clientSecret:'secret-client',audience:'api'},
    registerLogin:(app,journal)=>{app.get('/login',async(_req,reply)=>{
      const raw=randomBytes(32).toString('base64url');
      journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires,account) VALUES(?,?,?,?,?,?)')
        .run(createHash('sha256').update(raw).digest('hex'),'operator','private-token-sentinel','csrf-fixture',Date.now()+60000,'<script>account</script>');
      return reply.header('set-cookie',`__Host-smo_operator=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax`).redirect('/catalog');
    });},
    remote:async(endpoint,token,method,body)=>{calls.push({path:endpoint.pathname,token,body});
      if(endpoint.pathname==='/admin/source')return {status:200,body:{state:'not_configured',fields:[]}};
      if(endpoint.pathname==='/admin/imports')return {status:200,body:{catalog:null,imports:[],jobs:[],quarantine:[]}};
      if(endpoint.pathname==='/admin/mappings')return {status:200,body:{mappings:[]}};
      return {status:403,body:{error:'insufficient_scope'}};
    }});
  try{
    const headers={host:'operator.example'};
    assert.equal((await app.inject({url:'/catalog',headers})).statusCode,302);
    const login=await app.inject({url:'/login',headers});
    const cookie=String(login.headers['set-cookie']).split(';')[0]!;
    assert.equal((await app.inject({url:'/catalog',headers:{...headers,cookie:cookie.replace('__Host-smo_operator','__Host-smo_ucp')}})).statusCode,302);
    assert.match(String(login.headers['set-cookie']),/Secure; HttpOnly/);
    const page=await app.inject({url:'/catalog',headers:{...headers,cookie}});
    assert.equal(page.statusCode,200);assert(page.body.includes('&lt;script&gt;account'));
    assert.equal(page.headers['referrer-policy'],'same-origin');
    for(const secret of ['private-token-sentinel','secret-client','Bearer'])assert(!page.body.includes(secret));
    assert(calls.every(call=>call.token==='private-token-sentinel'));
    const form={method:'POST' as const,url:'/actions/preview',headers:{...headers,cookie,origin:'https://operator.example','content-type':'application/x-www-form-urlencoded'},payload:'csrf=forged'};
    assert.equal((await app.inject(form)).statusCode,403);
    assert.equal((await app.inject({...form,headers:{...form.headers,origin:'https://evil.example'}})).statusCode,403);
    assert.equal((await app.inject({...form,headers:{host:'operator.example',cookie,'content-type':'application/x-www-form-urlencoded'}})).statusCode,403);
    assert.equal((await app.inject({url:'/checkout',headers:{...headers,cookie}})).statusCode,200);
    assert.match((await app.inject({url:'/channels',headers:{...headers,cookie}})).body,/Pending R4/);
  }finally{await app.close();}
});

test('production portal login requests catalog scopes, isolated PKCE cookie and managed callback',async()=>{
  const app=await retailerPortal({origin:'https://operator.example',middlewareOrigin:'https://api.example',journalPath:path.resolve('.cache/r2',randomUUID()+'.sqlite'),login:{issuer:'https://identity.example/',clientId:'operator-client',clientSecret:'private-client-secret',audience:'https://api.example/mcp'}});
  try{
    const response=await app.inject({url:'/login',headers:{host:'operator.example'}});
    const target=new URL(String(response.headers.location));
    assert.equal(target.origin,'https://identity.example');assert.equal(target.searchParams.get('scope'),'openid profile email catalog:read catalog:write');
    assert.equal(target.searchParams.get('code_challenge_method'),'S256');assert.equal(target.searchParams.get('redirect_uri'),'https://operator.example/auth/callback');
    assert.match(String(response.headers['set-cookie']),/^__Host-smo_operator_login=.*Secure; HttpOnly/);assert(!response.body.includes('private-client-secret'));
    assert.equal((await app.inject({url:'/auth/callback?code=x&state='+'a'.repeat(43),headers:{host:'operator.example'}})).statusCode,502);
  }finally{await app.close();}
});

test('real HTTP adapter/API and PostgreSQL worker: preview, approval, pending, activation, quarantine and foreign IDs', {timeout:120000},async()=>{
  const fixture=await portalFixture();const {portal,apiCall,scope,pool}=fixture;
  try{
    const headers={host:'operator.example'};
    const login=await portal.inject({url:'/login',headers});const cookie=String(login.headers['set-cookie']).split(';')[0]!;
    const page=()=>portal.inject({url:'/catalog',headers:{...headers,cookie}});
    const action=(name:string,body:Record<string,string>={})=>portal.inject({method:'POST',url:'/actions/'+name,headers:{...headers,cookie,origin:'https://operator.example','content-type':'application/x-www-form-urlencoded'},payload:new URLSearchParams({csrf:fixture.csrf,...body}).toString()});
    assert.equal((await page()).statusCode,200);
    const source=await apiCall('/admin/source');assert.equal(source.body.state,'connected');assert(!source.body.fields.includes('private_key'));
    assert.equal((await apiCall('/admin/source',undefined,fixture.foreignToken)).status,403);
    assert.equal((await apiCall('/admin/imports',undefined,fixture.readToken)).status,403);
    assert.equal((await apiCall('/admin/source/preview',{mapping:englishMapping,origin:'https://evil.example'})).status,400);
    assert.equal((await action('import')).statusCode,409);
    for(const configured of [false,true]){
      const other=apiServer(pool,{origin:'https://status.example',issuer:'https://identity.example/',scope,operatorSubjects:['operator'],authenticate:async()=>({subject:'operator',client:'fixture',scopes:['catalog:read']}),...(configured?{catalogSource:{origin:'http://127.0.0.1:1',token:fixture.sourceToken}}:{})});
      try{
        const status=await other.inject({url:'/admin/source',headers:{host:'status.example',authorization:'Bearer fixture'}});
        assert.equal(status.statusCode,200);assert.equal(status.json().state,configured?'unavailable':'not_configured');assert(!status.body.includes(fixture.sourceToken));
      }finally{await other.close();}
    }
    const values={...englishMapping.fields,...englishMapping.availabilityValues};
    assert.equal((await action('preview',{...values,title:'not_a_source_field'})).statusCode,400);
    assert.equal((await action('approve')).statusCode,409);
    assert.equal((await action('preview',values)).statusCode,302);
    let html=(await page()).body;assert.match(html,/1 invalid preview rows/);assert(html.includes('&lt;script&gt;alert(1)&lt;/script&gt; Shirt'));assert(!html.includes('<script>'));
    assert.equal((await action('approve')).statusCode,302);
    assert.match((await page()).body,/Approved mapping:/);
    assert.equal((await action('import')).statusCode,302);
    let jobs=(await apiCall('/admin/imports')).body.jobs;assert.equal(jobs[0].state,'pending');const jobId=jobs[0].id;
    assert.match((await page()).body,/enqueue does not mean completed/);
    assert.equal((await action('import')).statusCode,302);assert.equal((await apiCall('/admin/imports')).body.jobs.length,1);
    await fixture.worker();
    const status=(await apiCall('/admin/imports')).body;assert.equal(status.jobs[0].state,'succeeded');assert.equal(status.imports[0].accepted,1);assert.equal(status.imports[0].quarantined,1);assert.equal(status.catalog.generation,1);
    assert.equal((await searchCatalog(pool,scope,'Shirt')).length,1);
    html=(await page()).body;assert.match(html,/worker confirmed import/);assert.match(html,/Quarantined records/);assert.match(html,/Generation 1/);
    for(const secret of [fixture.token,fixture.sourceToken,'PRIVATE_DB_SENTINEL','TEST_ONLY_CLIENT_SECRET','postgres://'])assert(!html.includes(secret));
    const foreign={tenant:randomUUID(),environment:'test' as const};const foreignId=await approveMapping(pool,foreign,englishMapping,'foreign');
    assert.equal((await apiCall('/admin/mappings/'+foreignId)).status,404);
    assert.equal((await apiCall('/admin/imports',{mappingId:foreignId})).status,404);
    assert.equal((await apiCall('/admin/imports/'+randomUUID())).status,404);
    assert.equal((await apiCall('/admin/imports/'+jobId,undefined,fixture.foreignToken)).status,403);
    // Observe each retained worker state and prove errors do not replace accepted data.
    await scoped(pool,scope,db=>db.query("UPDATE jobs SET state='running',attempts=2 WHERE id=$1",[jobId]));assert.match((await page()).body,/>running</);
    await scoped(pool,scope,db=>db.query("UPDATE jobs SET state='dead',error_code='incomplete_snapshot' WHERE id=$1",[jobId]));html=(await page()).body;assert.match(html,/>dead</);assert.match(html,/incomplete_snapshot/);assert.match(html,/Generation 1/);
    // A real worker failure on a broken publisher leaves the committed generation intact.
    assert.equal((await action('import')).statusCode,302);
    await fixture.admin.query('DELETE FROM portal_revision');
    await assert.rejects(fixture.worker());
    const failed=(await apiCall('/admin/imports')).body;assert.equal(failed.jobs[0].state,'pending');assert(failed.jobs[0].error_code);assert.equal(failed.catalog.generation,1);
    assert.equal((await searchCatalog(pool,scope,'Shirt')).length,1);
  }finally{await fixture.close();}
});
