import { randomBytes, createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { retailerPortal } from '../../../apps/retailer-portal/server.ts';
const {chromium}=await import('file:///C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const rows=Array.from({length:20},(_,i)=>({item:{title:'Item '+i,variantId:'v'+i,priceMinor:1000,currency:'VND',availability:'in_stock'},issue:null}));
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
    if(p==='/admin/source/preview')return {status:200,body:{rows,total:20,sampled:20,revision:1}};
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
const ctx=await browser.newContext({viewport:{width:1000,height:420},ignoreHTTPSErrors:true});
await ctx.addCookies([{name:cname!,value:cval!,url:'https://operator.example/',secure:true,httpOnly:true}]);
const page=await ctx.newPage();
const state=(label:string)=>page.evaluate(l=>{const a=document.activeElement as HTMLElement|null;const t=document.querySelector(':target') as HTMLElement|null;const el=document.getElementById(a?.id||'')||t;
  const r=(t??a)?.getBoundingClientRect();return{label:l,url:location.href,scrollY:Math.round(scrollY),docHeight:document.documentElement.scrollHeight,viewport:innerHeight,activeId:a?.id||a?.tagName,targetId:t?.id,targetTop:r&&Math.round(r.top),targetInViewport:!!r&&r.top<innerHeight&&r.bottom>0};},label);
const out:any[]=[];
await page.goto('https://operator.example/catalog');out.push(await state('initial'));
await Promise.all([page.waitForURL(u=>u.pathname==='/catalog'&&u.hash!==''),page.getByRole('button',{name:'Preview mapping'}).click()]);await page.waitForLoadState('load');out.push(await state('after preview'));
await page.screenshot({path:'output/handoff1/item4/after-preview.png'});
await Promise.all([page.waitForURL(u=>u.hash==='#approval'),page.getByRole('button',{name:'Approve mapping'}).click()]);await page.waitForLoadState('load');out.push(await state('after approve'));
await page.screenshot({path:'output/handoff1/item4/after-approve.png'});
await Promise.all([page.waitForURL(u=>u.hash==='#import'),page.getByRole('button',{name:'Start import'}).click()]);await page.waitForLoadState('load');out.push(await state('after import'));
await page.screenshot({path:'output/handoff1/item4/after-import.png'});
// failure: new preview then failing approve
await page.goto('https://operator.example/catalog');await Promise.all([page.waitForURL(u=>u.pathname==='/catalog'&&u.hash!==''),page.getByRole('button',{name:'Preview mapping'}).click()]);await page.waitForLoadState('load');
mode.approveFails=true;await Promise.all([page.waitForURL('**/actions/approve'),page.getByRole('button',{name:'Approve mapping'}).click()]);await page.waitForLoadState('load');
const f=await state('after FAILED approve');const alert=await page.evaluate(()=>{const a=document.querySelector('[role=alert]') as HTMLElement;const r=a.getBoundingClientRect();return{text:a.textContent,top:Math.round(r.top),inView:r.top>=0&&r.bottom<=innerHeight,focused:document.activeElement===a,h1:document.querySelector('h1')!.textContent,formPresent:!!document.querySelector('form[action="/actions/preview"]'),previewPresent:!!document.getElementById('preview')};});
out.push(f,alert);await page.screenshot({path:'output/handoff1/item4/after-failed-approve.png'});
console.log(JSON.stringify(out,null,1));await browser.close();proxy.close();await app.close();
