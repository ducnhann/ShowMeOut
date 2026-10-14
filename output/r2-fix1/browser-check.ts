import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {request} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {portalFixture} from '../../tests/fixtures/retailer-portal.ts';
import {availablePort} from '../../scripts/local-postgres.ts';
import {englishMapping} from '../../tests/fixtures/retailer-adapter.ts';
import {seedPreviewBudget} from '../../tests/fixtures/retailer-preview-budget.ts';
const {chromium}=await import('file:///C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const port=await availablePort(),origin='https://localhost:'+port,fixture=await portalFixture(origin);
await seedPreviewBudget(fixture.admin);
const httpOrigin=await fixture.portal!.listen({host:'127.0.0.1',port:0});
const server=createServer({key:await readFile('.cache/a2/browser.key'),cert:await readFile('.cache/a2/browser.pem')},(req,res)=>{
  const upstream=request(new URL(req.url!,httpOrigin),{method:req.method,headers:req.headers},response=>{res.writeHead(response.statusCode!,response.headers);response.pipe(res);});
  upstream.on('error',()=>{res.writeHead(502);res.end();});req.pipe(upstream);
});
await new Promise<void>(resolve=>server.listen(port,'127.0.0.1',resolve));
const browser=await chromium.launch({channel:'msedge',headless:true});
const notes:any[]=[];await mkdir('output/playwright/r2-fix1',{recursive:true});
try{
  for(const width of [320,768,1440]){
    const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:900}}),page=await context.newPage();
    const errors:string[]=[];page.on('pageerror',(error:any)=>errors.push(error.message));
    await page.goto(origin+'/catalog');await page.waitForSelector('select[name=title]');
    const tabTo=async(selector:string)=>{
      for(let i=0;i<100;i++){
        if(await page.locator(selector).evaluate((element:any)=>element===document.activeElement))return;
        await page.keyboard.press('Tab');
      }throw new Error('keyboard target unreachable '+selector);
    };
    const choose=async(name:string,value:string)=>{
      const selector=`select[name=${name}]`;await tabTo(selector);await page.keyboard.press('Home');
      for(let i=0;i<101;i++){
        if(await page.locator(selector).inputValue()===value)return;
        await page.keyboard.press('ArrowDown');
      }throw new Error('selection missing '+name+' '+value);
    };
    const type=async(name:string,value:string)=>{await tabTo(`input[name=${name}]`);await page.keyboard.press('Control+A');await page.keyboard.type(value);};
    const submit=async(selector:string)=>{await tabTo(selector);await Promise.all([page.waitForEvent('load'),page.keyboard.press('Enter')]);};
    for(const [key,value]of Object.entries(englishMapping.fields))await choose(key,key==='price'?'title':value);
    await type('inStock','available');await type('outOfStock','unavailable');
    await submit('form[action="/actions/preview"] button');
    assert.match(await page.locator('main').innerText(),/100 invalid preview rows/);assert(await page.locator('form[action="/actions/approve"] button').isDisabled());
    await page.screenshot({path:`output/playwright/r2-fix1/${width}-invalid.png`,fullPage:true});
    await choose('price','price');await submit('form[action="/actions/preview"] button');
    assert.match(await page.locator('main').innerText(),/0 invalid preview rows/);
    assert.equal(await page.locator('script').count(),0);assert((await page.locator('table').innerText()).includes('<script>alert(1)</script> Shirt'));
    await page.screenshot({path:`output/playwright/r2-fix1/${width}-preview.png`,fullPage:true});
    await page.getByRole('heading',{name:'2. Review preview'}).scrollIntoViewIfNeeded();
    await page.screenshot({path:`output/playwright/r2-fix1/${width}-preview-viewport.png`});
    await submit('form[action="/actions/approve"] button');assert.match(await page.locator('main').innerText(),/Approved mapping:/);
    await submit('form[action="/actions/import"] button');assert.match(await page.locator('main').innerText(),/pending — enqueue does not mean completed/);
    await page.screenshot({path:`output/playwright/r2-fix1/${width}-pending.png`,fullPage:true});
    await fixture.worker();await submit('a.refresh');
    assert.match(await page.locator('main').innerText(),/worker confirmed import/);assert.match(await page.locator('main').innerText(),/100 accepted · 0 quarantined/);
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth);assert(!overflow,'viewport overflow '+width);
    const storage=await page.evaluate(()=>({local:Object.keys(localStorage),session:Object.keys(sessionStorage)}));assert.deepEqual(storage,{local:[],session:[]});
    const html=await page.content();for(const secret of [fixture.token,fixture.sourceToken,'PRIVATE_DB_SENTINEL','TEST_ONLY_CLIENT_SECRET','postgres://'])assert(!html.includes(secret));
    const cookies=await context.cookies();const operator=cookies.find((cookie:any)=>cookie.name==='__Host-smo_operator');assert(operator?.httpOnly&&operator?.secure);
    await page.screenshot({path:`output/playwright/r2-fix1/${width}-complete.png`,fullPage:true});
    await page.getByRole('heading',{name:'Last accepted catalog'}).scrollIntoViewIfNeeded();
    await page.screenshot({path:`output/playwright/r2-fix1/${width}-complete-viewport.png`});
    for(const [route,label]of [['/','Overview'],['/checkout','Pending R3'],['/channels','Pending R4']]){
      await submit(`nav a[href="${route}"]`);assert((await page.locator('main').innerText()).includes(label!));
      assert(!await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth));
      await page.screenshot({path:`output/playwright/r2-fix1/${width}-${route==='/'?'overview':route!.slice(1)}.png`,fullPage:true});
    }
    assert.equal(errors.length,0);notes.push({width,url:origin+'/catalog',keyboard:'Tab/Home/ArrowDown/Control+A/type/Enter; refresh link reload via Tab/Enter; no pointer clicks or programmatic focus',invalidPreview:100,validPreview:{accepted:100,invalid:0},previewWireBytes:fixture.wireReads.filter(read=>read.route==='/admin/source/preview').slice(-2),cap:262144,pendingObserved:true,workerConfirmed:true,reloadPreserved:true,documentOverflow:false,privateStorageEmpty:true,cookie:'Secure/HttpOnly/SameSite=Lax',errors});
    await context.close();console.log('browser passed '+width);
  }
  await writeFile('output/playwright/r2-fix1/notes.json',JSON.stringify({fixture:'Synthetic login factory only; signed local RS256 API JWT; actual HTTPS browser proxy, HTTP BFF/API/adapter, PostgreSQL and worker; loopback BFF bridge mirrors production JSON decoding and unchanged 262144-byte cap, not production HTTPS/DNS; no real Auth0 login',services:{portal:origin,api:'owned loopback dynamically allocated',adapter:fixture.sourceOrigin},notes},null,2));
}finally{await browser.close();await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));await fixture.close();}
