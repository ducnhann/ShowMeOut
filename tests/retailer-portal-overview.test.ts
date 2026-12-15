import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import dnsPromises from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import {syncBuiltinESMExports} from 'node:module';
import path from 'node:path';
import {retailerPortal} from '../apps/retailer-portal/server.ts';
import {portalPage} from '../apps/retailer-portal/view.ts';
import {onboardingSteps,overviewAttention} from '../apps/retailer-portal/overview-view.ts';
import {portalFixture} from './fixtures/retailer-portal.ts';
import {acceptedCatalogStatus,emptyCatalogStatus} from './fixtures/retailer-status.ts';

const sessionLogin=(token:string)=>(app:Parameters<NonNullable<Parameters<typeof retailerPortal>[0]['registerLogin']>>[0],journal:Parameters<NonNullable<Parameters<typeof retailerPortal>[0]['registerLogin']>>[1])=>{app.get('/login',async(_request,reply)=>{
  const raw=randomBytes(32).toString('base64url');
  journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires,account) VALUES(?,?,?,?,?,?)').run(createHash('sha256').update(raw).digest('hex'),'overview-operator',token,'overview-csrf',Date.now()+600000,'Overview operator');
  return reply.header('set-cookie',`__Host-smo_operator=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax`).redirect('/catalog');
});};
const signIn=async(app:Awaited<ReturnType<typeof retailerPortal>>)=>String((await app.inject({url:'/login',headers:{host:'operator.example'}})).headers['set-cookie']).split(';')[0]!;

// Regression for the reported Overview portal_request_failed: the portal's production transport (requestUcpJson, no injected
// remote) rejected any middleware URL carrying a query, and Overview is the only page that reads one (/admin/sales?days=N).
// The fixture's loopback bridge accepted queries, so the navigation test could not see it. Here only DNS and the TLS socket are
// replaced; URL checks, address checks, JSON decoding and the portal/API code are the production paths against real PostgreSQL.
test('signed-in Overview loads through the production middleware transport, with and without a sales window',{timeout:120000},async()=>{
  const fixture=await portalFixture();
  const lookup=dnsPromises.lookup,request=https.request;
  mock.method(dnsPromises,'lookup',async(hostname:string,options:unknown)=>hostname==='middleware.example'?[{address:'203.0.113.10',family:4}]:(lookup as any)(hostname,options));
  mock.method(https,'request',(url:URL,options:{method:string;timeout:number;headers:Record<string,string>},callback:(response:http.IncomingMessage)=>void)=>{
    if(url.hostname!=='middleware.example')return (request as any)(url,options,callback);
    return http.request(new URL(url.pathname+url.search,fixture.apiOrigin),{method:options.method,timeout:options.timeout,headers:options.headers},callback);
  });
  syncBuiltinESMExports();
  const portal=await retailerPortal({origin:'https://operator.example',middlewareOrigin:'https://middleware.example',journalPath:path.resolve('.cache/r2',randomUUID()+'.sqlite'),
    login:{issuer:'https://identity.example/',clientId:'portal-fixture',clientSecret:'TEST_ONLY_CLIENT_SECRET',audience:'https://fixture.example/mcp'},registerLogin:sessionLogin(fixture.token)});
  try{
    const cookie=await signIn(portal),headers={host:'operator.example',cookie};
    for(const [route,title] of [['/','Tổng quan'],['/?days=30','Tổng quan'],['/catalog','Kết nối sản phẩm'],['/checkout','Yêu cầu thanh toán'],['/channels','Kênh AI'],['/?days=90','Tổng quan']] as const){
      const response=await portal.inject({url:route,headers});
      assert.equal(response.statusCode,200,`${route}: ${response.body}`);
      assert(!response.body.includes('portal_request_failed'));
      assert.match(response.body,new RegExp(`<h1[^>]*>${title}</h1>`));
    }
    const overview=(await portal.inject({url:'/?days=30',headers})).body;
    assert.match(overview,/<option value="30" selected>/);assert.match(overview,/id="needs-attention"/);
    // A fresh scope starts with both channels closed (migration007), so that is reported from real data.
    assert.match(overview,/Chưa bật kênh AI nào\.[^<]*<a href="\/channels">/);assert.match(overview,/Chưa bật kênh nào/);
    assert(!overview.includes(fixture.token));
  }finally{await portal.close();mock.restoreAll();syncBuiltinESMExports();await fixture.close();}
});

test('Overview fetches channels and sales and lists only real problems, each linked to where it is fixed',async()=>{
  const calls:string[]=[];
  let state:'problems'|'healthy'='problems';
  const job=(state:string)=>({id:randomUUID(),mapping_id:randomUUID(),state,attempts:state==='dead'?5:1,error_code:state==='dead'?'source_unavailable':null});
  const sales=(pendingCount:number)=>({currency:'VND',synthetic:true,days:30,from:'2026-09-21T00:00:00.000Z',to:'2026-10-20T10:00:00.000Z',orderCount:2,orderAmountMinor:300000,pendingCount,
    byDay:Array.from({length:30},(_,index)=>({day:new Date(Date.UTC(2026,8,21+index)).toISOString().slice(0,10),orderCount:index===29?2:0,orderAmountMinor:index===29?300000:0})),
    byChannel:[{channel:'claude',orderCount:2,orderAmountMinor:300000},{channel:'web_agent',orderCount:0,orderAmountMinor:0},{channel:'unknown',orderCount:0,orderAmountMinor:0}]});
  const app=await retailerPortal({origin:'https://operator.example',middlewareOrigin:'https://api.example',journalPath:path.resolve('.cache/r2',randomUUID()+'.sqlite'),
    login:{issuer:'https://identity.example/',clientId:'portal',clientSecret:'secret-client',audience:'api'},registerLogin:sessionLogin('overview-token'),
    remote:async endpoint=>{calls.push(endpoint.pathname+endpoint.search);const healthy=state==='healthy';
      if(endpoint.pathname==='/admin/access')return {status:200,body:{subject:'operator',access:{subject:'operator',email:null,role:'operator',state:'approved',requestedAt:'2026-10-01T10:00:00.000Z',decidedAt:null}}};
      if(endpoint.pathname==='/admin/source')return {status:200,body:healthy?{state:'connected',origin:'https://source.example',fields:['ten'],total:12,revision:4,checkedAt:'2026-10-20T09:59:00.000Z'}:{state:'unavailable',fields:[]}};
      if(endpoint.pathname==='/admin/imports')return {status:200,body:{catalog:{generation:3,source_revision:4,activated_at:'2026-10-20T09:00:00.000Z'},
        imports:[{id:randomUUID(),received:healthy?10:12,accepted:10,quarantined:healthy?0:2,created_at:'2026-10-20T09:00:00.000Z',generation:3}],
        jobs:healthy?[job('succeeded'),job('dead')]:[job('dead'),job('pending'),job('succeeded'),job('dead')],quarantine:[]}};
      if(endpoint.pathname==='/admin/mappings')return {status:200,body:{mappings:[]}};
      if(['/admin/channels/history','/admin/commerce-controls'].includes(endpoint.pathname))return {status:502,body:{}};
      if(endpoint.pathname==='/admin/channels')return {status:200,body:{revision:2,channels:healthy?{claude:true,web_agent:false}:{claude:false,web_agent:false}}};
      if(endpoint.pathname==='/admin/sales')return {status:200,body:sales(healthy?0:3)};
      return {status:403,body:{error:'insufficient_scope'}};
    }});
  try{
    const headers={host:'operator.example',cookie:await signIn(app)};
    const problems=await app.inject({url:'/?days=30',headers});
    assert.equal(problems.statusCode,200,problems.body);
    assert(calls.includes('/admin/channels')&&calls.includes('/admin/sales?days=30'));
    const attention=problems.body.slice(problems.body.indexOf('id="needs-attention"'));
    assert.match(attention,/Không kết nối được nguồn sản phẩm\.[^<]*<a href="\/catalog">/);
    // Only the dead job newer than the latest succeeded import counts.
    assert.match(attention,/1 lần nhập đã dừng sau nhiều lần thử, kể từ lần nhập thành công gần nhất\.[^<]*<a href="\/imports">/);
    assert.match(attention,/2 dòng lỗi trong lần nhập gần nhất\.[^<]*<a href="\/imports">/);
    assert.match(attention,/3 yêu cầu thanh toán chưa rõ kết quả trong 30 ngày qua\.[^<]*<a href="\/orders">/);
    assert.match(attention,/Chưa bật kênh AI nào\.[^<]*<a href="\/channels">/);
    assert(!attention.includes('Không có việc gì cần xử lý'));
    assert.match(problems.body,/10 phân loại đã nhận · 2 dòng lỗi/);assert.match(problems.body,/16:00 20\/10\/2026 UTC\+7/);
    // The existing sales section stays, after the summary.
    assert(problems.body.indexOf('id="needs-attention"')<problems.body.indexOf('Đơn hàng qua ShowMeOut'));assert.match(problems.body,/Yêu cầu thanh toán chưa rõ kết quả<\/p><p class="metric">3</);
    for(const secret of ['overview-token','secret-client'])assert(!problems.body.includes(secret));
    state='healthy';
    const healthy=(await app.inject({url:'/',headers})).body;
    assert.match(healthy,/Không có việc gì cần xử lý\./);
    // Nothing is flagged for attention; the list of first steps below may still link to orders.
    const attentionCard=healthy.slice(healthy.indexOf('id="needs-attention"'));
    assert(!attentionCard.includes('<a href="/orders">'));
    assert.match(healthy,/Claude \/ MCP<\/p>/);assert.match(healthy,/Đang bật 1\/2/);assert.match(healthy,/12 dòng dữ liệu · bản 4/);
    assert(calls.includes('/admin/sales?days=7'));
  }finally{await app.close();}
});

test('Getting started walks a new retailer from source to first order, marking only what the middleware reported',()=>{
  const fresh=onboardingSteps({state:'not_configured'},{imports:[],jobs:[]},{revision:1,channels:{claude:false,web_agent:false}},
    {currency:'VND',synthetic:true,days:7,from:'',to:'',orderCount:0,orderAmountMinor:0,pendingCount:0,failedCheckoutCount:0,byChannel:[],bySeller:[]} as never);
  assert.deepEqual(fresh.map(step=>step.state),['now','later','later','later','later'],'only the first open step is the next one');
  assert.deepEqual(fresh.map(step=>step.href),['/catalog','/catalog#preview','/imports','/channels','/orders']);
  const importing=onboardingSteps({state:'connected',total:12},{imports:[{accepted:10,quarantined:0,created_at:'2026-10-20T09:00:00.000Z'}],jobs:[]},
    {revision:2,channels:{claude:false,web_agent:false}},{currency:'VND',synthetic:true,days:7,from:'',to:'',orderCount:0,orderAmountMinor:0,pendingCount:0,failedCheckoutCount:0,byChannel:[],bySeller:[]} as never);
  assert.deepEqual(importing.map(step=>step.state),['done','done','done','now','later']);
  assert.match(importing[2]!.detail,/nhận 10 phân loại/);
  // A fact the middleware did not report is unknown, never "done", and does not make a later step look like the next one.
  const blind=onboardingSteps({state:'connected'});
  assert.deepEqual(blind.map(step=>step.state),['done','unknown','unknown','unknown','unknown']);
  const page=portalPage('/',undefined,{},{state:'connected',fields:[],total:12,revision:4},{...acceptedCatalogStatus},[],undefined,undefined,
    {policy:{revision:1,channels:{claude:true,web_agent:true}}} as never);
  assert.match(page,/<h2>Bắt đầu<\/h2>/);assert.match(page,/Bật một kênh AI/);assert.match(page,/Nhận đơn đầu tiên/);
  // The old one-line onboarding card is gone, so the demo follows one list.
  assert(!page.includes('Preview → Duyệt cách ghép cột'));
});

test('Overview summary escapes values and adds nothing for data it was not given',()=>{
  assert.deepEqual(overviewAttention({state:'connected'},emptyCatalogStatus),[]);
  assert.deepEqual(overviewAttention({state:'not_configured'}).map(item=>item.href),['/catalog']);
  const html=portalPage('/',undefined,{},{state:'connected',fields:[],total:'<b>1</b>' as unknown as number,revision:1},{...acceptedCatalogStatus,imports:[{...acceptedCatalogStatus.imports[0]!,created_at:'<script>x</script>'}]});
  assert(!html.includes('<script>x')&&html.includes('&lt;script&gt;x')&&html.includes('&lt;b&gt;1'));
  assert.match(html,/Chưa đọc được/);assert.match(html,/2 dòng lỗi trong lần nhập gần nhất/);assert(!html.includes('Chưa bật kênh AI nào'));
});
