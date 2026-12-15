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
import {seedPreviewBudget} from './fixtures/retailer-preview-budget.ts';
import {mkdir,writeFile} from 'node:fs/promises';
import {request} from 'node:http';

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
      if(endpoint.pathname==='/admin/access')return {status:200,body:{subject:'operator',access:{subject:'operator',email:null,role:'operator',state:'approved',requestedAt:'2026-10-01T10:00:00.000Z',decidedAt:null}}};
      if(endpoint.pathname==='/admin/source')return {status:200,body:{state:'not_configured',fields:[]}};
      if(endpoint.pathname==='/admin/imports')return {status:200,body:{catalog:null,imports:[],jobs:[],quarantine:[]}};
      if(endpoint.pathname==='/admin/mappings')return {status:200,body:{mappings:[]}};
      if(['/admin/channels/history','/admin/commerce-controls'].includes(endpoint.pathname))return {status:502,body:{}};
      if(endpoint.pathname==='/admin/channels')return {status:200,body:{revision:1,channels:{claude:false,web_agent:false}}};
      if(endpoint.pathname==='/admin/checkout-policy')return {status:200,body:{state:'not_configured'}};
      return {status:403,body:{error:'insufficient_scope'}};
    }});
  try{
    const headers={host:'operator.example'};
    assert.equal((await app.inject({url:'/catalog',headers})).statusCode,302);
    const login=await app.inject({url:'/login',headers});
    const cookie=String(login.headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en';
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
    assert.match((await app.inject({url:'/channels',headers:{...headers,cookie}})).body,/Coming soon/);
  }finally{await app.close();}
});

test('signed-in operator can navigate Overview, Catalog, Checkout and AI channels',{timeout:120000},async()=>{
  const fixture=await portalFixture();
  try{
    const login=await fixture.portal!.inject({url:'/login',headers:{host:'operator.example'}});
    const cookie=String(login.headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en';
    for(const [route,title] of [['/','Overview'],['/catalog','Catalog connection'],['/checkout','Checkout requirements'],['/channels','AI channels'],['/','Overview']] as const){
      const response=await fixture.portal!.inject({url:route,headers:{host:'operator.example',cookie}});
      assert.equal(response.statusCode,200,`${route}: ${response.body}`);
      assert.match(response.body,new RegExp(`<h1[^>]*>${title}</h1>`));
    }
  }finally{await fixture.close();}
});

test('wire-bounded 100-row preview reaches explicit approval and real worker import with full URLs',{timeout:120000},async()=>{
  const measurements=[];
  for(const maximum of [false,true]){
    const fixture=await portalFixture();
    try{
      await seedPreviewBudget(fixture.admin,maximum);
      const address=fixture.api!.server.address();assert(address&&typeof address!=='string');
      const apiOrigin='http://127.0.0.1:'+address.port;
      const direct=await fetch(apiOrigin+'/admin/source/preview',{method:'POST',headers:{authorization:'Bearer '+fixture.token,'content-type':'application/json'},body:JSON.stringify({mapping:englishMapping})});
      assert.equal(direct.status,200);const text=await direct.text(),bytes=Buffer.byteLength(text),sample=JSON.parse(text);
      assert.equal(sample.rows.length,100);assert.equal(sample.total,100);assert.equal(sample.sampled,100);assert.equal(sample.revision,maximum?Number.MAX_SAFE_INTEGER:1);
      assert(sample.rows.every((row:any)=>row.item&&row.issue===null));assert(bytes<=262144,`actual preview response ${bytes} exceeds unchanged production ceiling`);
      for(const row of sample.rows)assert.deepEqual(Object.keys(row.item).sort(),['availability','currency','priceMinor','title','variantId']);
      if(maximum){assert(sample.rows.every((row:any)=>row.item.title.length===200&&row.item.variantId.length===120&&Buffer.byteLength(JSON.stringify(row.item.title))===1202&&Buffer.byteLength(JSON.stringify(row.item.variantId))===722));assert(text.includes('\\u0001'));}
      const portalOrigin=await fixture.portal!.listen({host:'127.0.0.1',port:0});
      const send=(route:string,cookie?:string,body?:URLSearchParams)=>new Promise<Response>((resolve,reject)=>{
        const encoded=body?.toString();
        const sent=request(new URL(route,portalOrigin),{method:body?'POST':'GET',headers:{host:'operator.example',...(cookie?{cookie}:{}),...(body?{origin:'https://operator.example','content-type':'application/x-www-form-urlencoded','content-length':String(Buffer.byteLength(encoded!))}:{})}},response=>{
          const chunks:Buffer[]=[];response.on('data',(chunk:Buffer)=>chunks.push(chunk));response.on('error',reject);
          response.on('end',()=>{const headers=new Headers();for(const [name,value]of Object.entries(response.headers))if(value!==undefined)for(const item of Array.isArray(value)?value:[value])headers.append(name,item);resolve(new Response(Buffer.concat(chunks).toString('utf8'),{status:response.statusCode,headers}));});
        });sent.on('error',reject);sent.end(encoded);
      });
      const get=(route:string,cookie?:string)=>send(route,cookie);
      const login=await get('/login');assert.equal(login.status,302,await login.text());
      const cookie=login.headers.get('set-cookie')!.split(';')[0]!+'; __Host-portal-language=en';
      const action=(name:string,body:Record<string,string>={})=>send('/actions/'+name,cookie,new URLSearchParams({csrf:fixture.csrf,...body}));
      assert.equal((await action('preview',{...englishMapping.fields,...englishMapping.availabilityValues})).status,302);
      {const page=await(await get('/catalog',cookie)).text();assert.match(page,/100 of 100 rows previewed/);assert.match(page,/Showing first 20 of 100 previewed rows/);assert.match(page,/0 invalid preview rows/);
        assert.equal((page.match(/<tbody>([\s\S]*?)<\/tbody>/)![1]!.match(/<tr>/g)??[]).length,20);}
      assert.equal((await action('approve')).status,302);assert.match(await(await get('/catalog',cookie)).text(),/Approved mapping:/);
      const mappings=(await fixture.apiCall('/admin/mappings')).body.mappings;assert.deepEqual(mappings[0].definition,englishMapping);
      assert.equal((await action('import')).status,302);assert.equal((await fixture.apiCall('/admin/imports')).body.jobs[0].state,'pending');
      assert.match(await(await get('/catalog',cookie)).text(),/enqueue does not mean completed/);
      await fixture.worker();const confirmed=(await fixture.apiCall('/admin/imports')).body;
      assert.equal(confirmed.jobs[0].state,'succeeded');assert.equal(confirmed.imports[0].accepted,100);assert.equal(confirmed.imports[0].quarantined,0);
      const stored=await scoped(fixture.pool,fixture.scope,db=>db.query('SELECT item FROM variants WHERE tombstone_revision IS NULL'));
      const expected=(await fixture.admin.query('SELECT product_id,variant_id,title,price::text,currency,stock,product_url,image_url,revision::text FROM portal_rows')).rows;
      assert.equal(stored.rowCount,100);
      for(const row of expected){const item=stored.rows.find(value=>value.item.variantId===row.variant_id)!.item;assert.deepEqual(item,{productId:row.product_id,variantId:row.variant_id,title:row.title,priceMinor:Number(row.price),currency:row.currency,availability:row.stock==='available'?'in_stock':'out_of_stock',url:row.product_url,imageUrl:row.image_url,sourceRevision:Number(row.revision)});assert(item.url.length>1800);if(maximum)assert.equal(item.url.length,2048);}
      assert.match(await(await get('/catalog',cookie)).text(),/worker confirmed import/);
      const wire=fixture.wireReads.find(read=>read.route==='/admin/source/preview')!;assert.equal(wire.bytes,bytes);assert(fixture.wireReads.every(read=>read.bytes<=262144));
      // The unrelated full canonical preview interface still returns URLs and validates them.
      const canonical=expected[0]!,raw={product_id:'p',variant_id:'v',title:canonical.title,price:'150000',currency:'VND',stock:'available',product_url:canonical.product_url,image_url:canonical.image_url,revision:1};
      const unchanged=await fixture.apiCall('/admin/mappings/preview',{mapping:englishMapping,items:[raw,{...raw,product_url:'http://unsafe.example'}]});
      assert.equal(unchanged.body[0].item.url,raw.product_url);assert.equal(unchanged.body[1].issue,'invalid_source_item');
      measurements.push({fixture:maximum?'maximum text/escaping + 2048-character URLs':'exact QC 100-row long-URL fixture',actualApiBytes:bytes,actualPortalWireBytes:wire.bytes,cap:262144,validRows:100,accepted:100,quarantined:0,urlsComplete:true,transport:'Actual portal/API/adapter HTTP and PostgreSQL/worker; synthetic login; loopback bridge mirrors production JSON decoder and byte cap, not production HTTPS/DNS'});
    }finally{await fixture.close();}
  }
  await mkdir('output/r2-fix1',{recursive:true});await writeFile('output/r2-fix1/wire-measurements.json',JSON.stringify(measurements,null,2));
});

test('review preview renders at most 20 rows while approval and counts use every stored row',async()=>{
  const row=(index:number,invalid=false)=>invalid?{item:null,issue:'invalid_source_item'}:{item:{title:'Item '+index,variantId:'v'+index,priceMinor:1000,currency:'VND',availability:'in_stock'},issue:null};
  const run=async(rows:any[],validate:(page:string,approvals:unknown[])=>void)=>{
    const calls:{path:string;method:string;body:unknown}[]=[];
    const app=await retailerPortal({origin:'https://operator.example',middlewareOrigin:'https://api.example',journalPath:path.resolve('.cache/r2',randomUUID()+'.sqlite'),
      login:{issuer:'https://identity.example/',clientId:'portal',clientSecret:'secret-client',audience:'api'},
      registerLogin:(app,journal)=>{app.get('/login',async(_req,reply)=>{
        const raw=randomBytes(32).toString('base64url');
        journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires,account) VALUES(?,?,?,?,?,?)').run(createHash('sha256').update(raw).digest('hex'),'operator','tok','csrf-fixture',Date.now()+60000,'op');
        return reply.header('set-cookie',`__Host-smo_operator=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax`).redirect('/catalog');
      });},
      remote:async(endpoint,_token,method,body)=>{calls.push({path:endpoint.pathname,method,body});
        if(endpoint.pathname==='/admin/access')return {status:200,body:{subject:'operator',access:{subject:'operator',email:null,role:'operator',state:'approved',requestedAt:'2026-10-01T10:00:00.000Z',decidedAt:null}}};
        if(endpoint.pathname==='/admin/source')return {status:200,body:{state:'connected',fields:['a']}};
        if(endpoint.pathname==='/admin/imports')return {status:200,body:{catalog:null,imports:[],jobs:[],quarantine:[]}};
        if(endpoint.pathname==='/admin/mappings')return method==='POST'?{status:200,body:{id:randomUUID()}}:{status:200,body:{mappings:[]}};
        if(endpoint.pathname==='/admin/source/preview')return {status:200,body:{rows,total:rows.length,sampled:rows.length,revision:1}};
        return {status:403,body:{error:'insufficient_scope'}};
      }});
    try{
      const headers={host:'operator.example',origin:'https://operator.example','content-type':'application/x-www-form-urlencoded'};
      const cookie=String((await app.inject({url:'/login',headers:{host:'operator.example'}})).headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en';
      const fields=Object.fromEntries([...Object.keys(englishMapping.fields),'inStock','outOfStock'].map(k=>[k,'a']));
      const post=(name:string,form:Record<string,string>)=>app.inject({method:'POST',url:'/actions/'+name,headers:{...headers,cookie},payload:new URLSearchParams({csrf:'csrf-fixture',...form}).toString()});
      assert.equal((await post('preview',{...fields,inStock:'x',outOfStock:'y'})).statusCode,302);
      const page=(await app.inject({url:'/catalog',headers:{host:'operator.example',cookie}})).body;
      const approve=await post('approve',{});
      validate(page,calls.filter(call=>call.path==='/admin/mappings'&&call.method==='POST'));
      return approve.statusCode;
    }finally{await app.close();}
  };
  const bodyRows=(page:string)=>(page.match(/<tbody>([\s\S]*?)<\/tbody>/)![1]!.match(/<tr>/g)??[]).length;
  // 100 stored rows, first 20 invalid: only 20 shown, counts cover all rows, approval stays enabled and posts.
  const many=Array.from({length:100},(_,i)=>row(i,i<20));
  assert.equal(await run(many,(page,approvals)=>{
    assert.equal(bodyRows(page),20);assert.match(page,/Showing first 20 of 100 previewed rows/);assert.match(page,/100 of 100 rows previewed/);assert.match(page,/20 invalid preview rows/);
    assert(!page.includes('Item 99')&&!page.includes('>Item 20<'));
    assert(!/<button disabled>Approve mapping/.test(page));
  }),302);
  // Exactly 20 rows and fewer: no "more" indication.
  for(const count of [20,3]){
    await run(Array.from({length:count},(_,i)=>row(i)),(page)=>{assert.equal(bodyRows(page),count);assert(!/Showing first/.test(page));assert.match(page,new RegExp(`${count} of ${count} rows previewed`));});
  }
  // All 100 valid rows stay in the stored draft that approval reads even though 20 are displayed.
  let approvedBody:any;
  await run(Array.from({length:100},(_,i)=>row(i)),(_page,approvals)=>{approvedBody=approvals;});
  assert.equal(approvedBody.length,1);
});

test('Catalog actions redirect to section anchors and failures re-render the catalog page with an alert at the section',async()=>{
  const row={item:{title:'Item',variantId:'v1',priceMinor:1000,currency:'VND',availability:'in_stock'},issue:null};
  const mappingId=randomUUID();
  let lastMapping:unknown;
  const mode={previewFails:false,approveFails:false,importFails:false};
  const app=await retailerPortal({origin:'https://operator.example',middlewareOrigin:'https://api.example',journalPath:path.resolve('.cache/r2',randomUUID()+'.sqlite'),
    login:{issuer:'https://identity.example/',clientId:'portal',clientSecret:'secret-client',audience:'api'},
    registerLogin:(app,journal)=>{app.get('/login',async(_req,reply)=>{
      const raw=randomBytes(32).toString('base64url');
      journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires,account) VALUES(?,?,?,?,?,?)').run(createHash('sha256').update(raw).digest('hex'),'operator','tok','csrf-fixture',Date.now()+60000,'op');
      return reply.header('set-cookie',`__Host-smo_operator=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax`).redirect('/catalog');
    });},
    remote:async(endpoint,_token,method,body)=>{
      const p=endpoint.pathname;if(p==='/admin/mappings'&&method==='POST'&&!mode.approveFails)lastMapping=body;
      if(p==='/admin/access')return {status:200,body:{subject:'operator',access:{subject:'operator',email:null,role:'operator',state:'approved',requestedAt:'2026-10-01T10:00:00.000Z',decidedAt:null}}};
      if(p==='/admin/source')return {status:200,body:{state:'connected',fields:['a']}};
      if(p==='/admin/imports')return method==='POST'?(mode.importFails?{status:500,body:{error:'boom'}}:{status:200,body:{id:randomUUID()}}):{status:200,body:{catalog:null,imports:[],jobs:[],quarantine:[]}};
      if(p==='/admin/mappings')return method==='POST'?(mode.approveFails?{status:409,body:{error:'mapping_conflict'}}:{status:200,body:{id:mappingId}}):{status:200,body:{mappings:[]}};
      if(p==='/admin/mappings/'+mappingId)return {status:200,body:{id:mappingId,definition:lastMapping}};
      if(p==='/admin/source/preview')return mode.previewFails?{status:500,body:{error:'boom'}}:{status:200,body:{rows:[row],total:1,sampled:1,revision:1}};
      return {status:403,body:{error:'insufficient_scope'}};
    }});
  try{
    const headers={host:'operator.example',origin:'https://operator.example','content-type':'application/x-www-form-urlencoded'};
    const cookie=String((await app.inject({url:'/login',headers:{host:'operator.example'}})).headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en';
    const fields=Object.fromEntries([...Object.keys(englishMapping.fields),'inStock','outOfStock'].map(k=>[k,'a']));
    const post=(name:string,form:Record<string,string>={})=>app.inject({method:'POST',url:'/actions/'+name,headers:{...headers,cookie},payload:new URLSearchParams({csrf:'csrf-fixture',...form}).toString()});
    const failed=async(response:Awaited<ReturnType<typeof post>>,status:number)=>{
      assert.equal(response.statusCode,status);
      assert.match(response.body,/<h1[^>]*>Catalog connection<\/h1>/);assert.doesNotMatch(response.body,/Request could not finish<\/h1>/);
      assert.match(response.body,/<section class="card" id="action-error"><p tabindex="-1" autofocus role="alert">/);
      assert.match(response.body,/<form method="post" action="\/actions\/preview">/);
    };
    // Preview failure: full page, alert at the source section, no preview yet.
    mode.previewFails=true;const failedPreview=await post('preview',{...fields,inStock:'x',outOfStock:'y'});
    await failed(failedPreview,502);assert.match(failedPreview.body,/Preview could not finish/);assert.doesNotMatch(failedPreview.body,/id="preview"/);
    mode.previewFails=false;
    const ok=await post('preview',{...fields,inStock:'x',outOfStock:'y'});
    assert.equal(ok.statusCode,302);assert.equal(ok.headers.location,'/catalog#preview');
    const page=(await app.inject({url:'/catalog',headers:{host:'operator.example',cookie}})).body;
    for(const id of ['source','preview','approval','status'])assert.match(page,new RegExp(`id="${id}" tabindex="-1"`));
    mode.approveFails=true;const failedApprove=await post('approve');
    await failed(failedApprove,409);assert.match(failedApprove.body,/Approval could not finish/);assert.match(failedApprove.body,/id="preview"/);assert.match(failedApprove.body,/mapping_conflict/);
    mode.approveFails=false;
    const approved=await post('approve');assert.equal(approved.statusCode,302);assert.equal(approved.headers.location,'/catalog#approval');
    mode.importFails=true;const failedImport=await post('import');await failed(failedImport,502);assert.match(failedImport.body,/Import request could not finish/);
    mode.importFails=false;
    const imported=await post('import');assert.equal(imported.statusCode,302);assert.equal(imported.headers.location,'/catalog#import');
    assert.match((await app.inject({url:'/catalog',headers:{host:'operator.example',cookie}})).body,/id="import" tabindex="-1"/);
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

test('source preview validates unsafe URLs before projection and keeps invalid row issues',{timeout:120000},async()=>{
  const fixture=await portalFixture();
  try{
    await fixture.admin.query("UPDATE portal_rows SET product_url='http://unsafe.example' WHERE variant_id='v1'");
    const response=await fixture.apiCall('/admin/source/preview',{mapping:englishMapping});
    assert.equal(response.status,200);assert.equal(response.body.total,2);assert.equal(response.body.sampled,2);
    assert.deepEqual(response.body.rows,[{item:null,issue:'invalid_source_item'},{item:null,issue:'invalid_source_item'}]);
  }finally{await fixture.close();}
});

test('real HTTP adapter/API and PostgreSQL worker: preview, approval, pending, activation, quarantine and foreign IDs', {timeout:120000},async()=>{
  const fixture=await portalFixture();const {portal,apiCall,scope,pool}=fixture;
  try{
    const headers={host:'operator.example'};
    const login=await portal.inject({url:'/login',headers});const cookie=String(login.headers['set-cookie']).split(';')[0]!+'; __Host-portal-language=en';
    const page=()=>portal.inject({url:'/catalog',headers:{...headers,cookie}});
    const action=(name:string,body:Record<string,string>={})=>portal.inject({method:'POST',url:'/actions/'+name,headers:{...headers,cookie,origin:'https://operator.example','content-type':'application/x-www-form-urlencoded'},payload:new URLSearchParams({csrf:fixture.csrf,...body}).toString()});
    assert.equal((await page()).statusCode,200);
    const source=await apiCall('/admin/source');assert.equal(source.body.state,'connected');assert(!source.body.fields.includes('private_key'));
    assert.equal((await apiCall('/admin/source',undefined,fixture.foreignToken)).status,403);
    // Every portal page reads import status, so a read-only session reads it too; starting an import still needs catalog:write.
    assert.equal((await apiCall('/admin/imports',undefined,fixture.readToken)).status,200);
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
    html=(await page()).body;assert.match(html,/worker confirmed import/);assert.match(html,/Quarantined records/);assert.match(html,/Generation 1</);
    for(const secret of [fixture.token,fixture.sourceToken,'PRIVATE_DB_SENTINEL','TEST_ONLY_CLIENT_SECRET','postgres://'])assert(!html.includes(secret));
    const foreign={tenant:randomUUID(),environment:'test' as const};const foreignId=await approveMapping(pool,foreign,englishMapping,'foreign');
    assert.equal((await apiCall('/admin/mappings/'+foreignId)).status,404);
    assert.equal((await apiCall('/admin/imports',{mappingId:foreignId})).status,404);
    assert.equal((await apiCall('/admin/imports/'+randomUUID())).status,404);
    assert.equal((await apiCall('/admin/imports/'+jobId,undefined,fixture.foreignToken)).status,403);
    // Observe each retained worker state and prove errors do not replace accepted data.
    await scoped(pool,scope,db=>db.query("UPDATE jobs SET state='running',attempts=2 WHERE id=$1",[jobId]));assert.match((await page()).body,/>running</);
    await scoped(pool,scope,db=>db.query("UPDATE jobs SET state='dead',error_code='incomplete_snapshot' WHERE id=$1",[jobId]));html=(await page()).body;assert.match(html,/>dead</);assert.match(html,/incomplete_snapshot/);assert.match(html,/Generation 1</);
    // A real worker failure on a broken publisher leaves the committed generation intact.
    assert.equal((await action('import')).statusCode,302);
    await fixture.admin.query('DELETE FROM portal_revision');
    await assert.rejects(fixture.worker());
    const failed=(await apiCall('/admin/imports')).body;assert.equal(failed.jobs[0].state,'pending');assert(failed.jobs[0].error_code);assert.equal(failed.catalog.generation,1);
    assert.equal((await searchCatalog(pool,scope,'Shirt')).length,1);
  }finally{await fixture.close();}
});
