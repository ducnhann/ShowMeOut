import { randomBytes, createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { retailerPortal } from '../../../apps/retailer-portal/server.ts';
const {chromium}=await import('file:///C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const rows=Array.from({length:100},(_,i)=>({item:{title:'Item '+i,variantId:'v'+i,priceMinor:1000,currency:'VND',availability:'in_stock'},issue:null}));
const mappingId=randomUUID();let last:any;const mode={approveFails:false};
const mapping=(i:number)=>({id:randomUUID(),approved_at:'2026-10-18T00:00:00Z',definition:{version:2,fields:{productId:'a',variantId:'a',title:'a',price:'a',currency:'a',availability:'a',url:'a',imageUrl:'a',sourceRevision:'a'},availabilityValues:{inStock:'x',outOfStock:'y'}}});
const app=await retailerPortal({origin:'https://operator.example',middlewareOrigin:'https://api.example',journalPath:path.resolve('.cache/r2',randomUUID()+'.sqlite'),
  login:{issuer:'https://identity.example/',clientId:'portal',clientSecret:'s',audience:'api'},
  registerLogin:(app,journal)=>{app.get('/login',async(_q,reply)=>{const raw=randomBytes(32).toString('base64url');
    journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires,account) VALUES(?,?,?,?,?,?)').run(createHash('sha256').update(raw).digest('hex'),'operator','tok','csrf-fixture',Date.now()+600000,'op');
    return reply.header('set-cookie',`__Host-smo_operator=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax`).redirect('/catalog');});},
  remote:async(e,_t,method,body)=>{const p=e.pathname;
    if(p==='/admin/source')return {status:200,body:{state:'connected',fields:['ma_san_pham','ma_bien_the','ten','gia_ban','tien_te','ton_kho','url','anh','revision']}};
    if(p==='/admin/imports')return method==='POST'?{status:200,body:{id:randomUUID()}}:{status:200,body:{catalog:null,imports:[],jobs:[],quarantine:[]}};
    if(p==='/admin/mappings')return method==='POST'?(mode.approveFails?{status:409,body:{error:'mapping_conflict'}}:(last=body,{status:200,body:{id:mappingId}})):{status:200,body:{mappings:Array.from({length:20},(_,i)=>mapping(i))}};
    if(p==='/admin/mappings/'+mappingId)return {status:200,body:{id:mappingId,definition:last}};
    if(p==='/admin/source/preview')return {status:200,body:{rows,total:100,sampled:100,revision:1}};
    return {status:403,body:{error:'x'}};}});
const login=await app.inject({url:'/login',headers:{host:'operator.example'}});
const cookie=String(login.headers['set-cookie']).split(';')[0]!;const [cname,cval]=cookie.split('=');
import { createServer } from 'node:https';import { readFileSync } from 'node:fs';
const tls={key:readFileSync('C:/Users/Admin/AppData/Local/Temp/smo/k.pem'),cert:readFileSync('C:/Users/Admin/AppData/Local/Temp/smo/c.pem')};
const proxy=createServer(tls,(req,res)=>{const chunks:Buffer[]=[];req.on('data',c=>chunks.push(c));req.on('end',async()=>{
  const r=await app.inject({method:req.method as any,url:req.url!,headers:{...req.headers,host:'operator.example'},payload:Buffer.concat(chunks).toString()||undefined});
  const h:Record<string,any>={};for(const [k,v] of Object.entries(r.headers))if(v!==undefined&&k!=='content-length')h[k]=v;res.writeHead(r.statusCode,h);res.end(r.body);});});
await new Promise<void>(r=>proxy.listen(0,'127.0.0.1',r));const port=(proxy.address() as any).port;
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--host-resolver-rules=MAP operator.example 127.0.0.1:'+port,'--ignore-certificate-errors']});
for(const [name,w,h] of [['desktop',1280,800],['mobile',390,844]] as const){
const ctx=await browser.newContext({viewport:{width:w,height:h},ignoreHTTPSErrors:true});
await ctx.addCookies([{name:cname!,value:cval!,url:'https://operator.example/',secure:true,httpOnly:true}]);
const page=await ctx.newPage();mode.approveFails=false;
const info=()=>page.evaluate(()=>({url:location.href,scrollY:Math.round(scrollY),active:document.activeElement?.id||document.activeElement?.tagName,hOverflow:document.documentElement.scrollWidth>innerWidth,docW:document.documentElement.scrollWidth,vw:innerWidth,rows:document.querySelectorAll('#preview tbody tr').length,note:document.querySelector('#preview [role=status]:not(:first-of-type)')?.textContent?.slice(0,60)}));
await page.goto('https://operator.example/catalog');
await Promise.all([page.waitForURL(u=>u.hash==='#preview'),page.getByRole('button',{name:'Preview mapping'}).click()]);await page.waitForLoadState('load');
console.log(name,'preview',JSON.stringify(await info()));await page.screenshot({path:`output/handoff1/item4/${name}-preview-anchor.png`});
await Promise.all([page.waitForURL(u=>u.hash==='#approval'),page.getByRole('button',{name:'Approve mapping'}).click()]);await page.waitForLoadState('load');
console.log(name,'approve',JSON.stringify(await info()));await page.screenshot({path:`output/handoff1/item4/${name}-approve-anchor.png`});
await page.goto('https://operator.example/catalog');mode.approveFails=true;
await Promise.all([page.waitForURL('**/actions/approve'),page.getByRole('button',{name:'Approve mapping'}).click()]);await page.waitForLoadState('load');
console.log(name,'failed',JSON.stringify(await info()),JSON.stringify(await page.evaluate(()=>{const a=document.querySelector('[role=alert]') as HTMLElement;const r=a.getBoundingClientRect();return{top:Math.round(r.top),bottom:Math.round(r.bottom),inView:r.top>=0&&r.bottom<=innerHeight,focused:document.activeElement===a}})));
await page.screenshot({path:`output/handoff1/item4/${name}-failed-alert.png`});await ctx.close();}
await browser.close();proxy.close();await app.close();
