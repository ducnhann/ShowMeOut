import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {portalPage} from '../../apps/retailer-portal/view.ts';
import {acceptedCatalogStatus,emptyCatalogStatus} from '../../tests/fixtures/retailer-status.ts';
const {chromium}=await import('file:///C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const sourceSha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),out='output/qf-fix2/views';await mkdir(out,{recursive:true});
const render=(route:string,initial:boolean)=>portalPage(route,undefined,{},{state:'unavailable',fields:[]},initial?emptyCatalogStatus:acceptedCatalogStatus);
const server=createServer((request,response)=>{const url=new URL(request.url!,'http://localhost');response.writeHead(200,{'content-type':'text/html; charset=utf-8'});response.end(render(url.pathname,url.searchParams.has('initial')));});
await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address();assert(address&&typeof address!=='string');
const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();const notes:unknown[]=[];
try{
  for(const route of ['/','/catalog'])for(const initial of [false,true]){
    const name=(route==='/'?'overview':'catalog')+'-'+(initial?'initial':'prior-success');await writeFile(out+'/'+name+'.html',render(route,initial));
    for(const width of [320,768,1440]){
      await page.setViewportSize({width,height:900});await page.goto('http://127.0.0.1:'+address.port+route+(initial?'?initial=1':''));
      const text=await page.locator('main').innerText();assert(text.includes('unavailable'));assert(text.includes('The provisioned source is not ready.'));assert(!text.includes('No import has been reported as successful.'));
      if(initial){assert(text.includes('No catalog has been accepted yet.'));assert(!text.includes('Generation 1'));}
      else{assert(text.includes('Generation 1'));assert(text.includes('1 accepted · 2 quarantined in last import'));assert(!text.includes('No catalog has been accepted yet.'));}
      assert(!await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth));
      await page.keyboard.press('Tab');assert.equal(await page.locator(':focus').innerText(),'Skip to content');await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>document.activeElement?.id),'content');
      await page.screenshot({path:out+'/'+name+'-'+width+'.png',fullPage:true});notes.push({route,fixture:initial?'initial unavailable, no accepted catalog':'unavailable, generation1, accepted1, quarantined2',width,unavailableWarning:true,historyAccurate:true,noFalseImportClaim:true,noPageOverflow:true,keyboardSkipLink:true});
    }
  }
  await writeFile(out+'/notes.json',JSON.stringify({sourceSha,mode:'Focused renderer fixture in local HTTP/Edge; shared retained QC status values; no auth/database/order pipeline rerun',notes,pass:true},null,2)+'\n');console.log('PASS: root/catalog prior-success and initial unavailable fixtures at320/768/1440;12screenshots; source '+sourceSha);
}finally{await browser.close();await new Promise<void>(resolve=>server.close(()=>resolve()));}
