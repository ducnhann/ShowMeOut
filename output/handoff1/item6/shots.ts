import { renderShoppingPage, shoppingScript } from '../../../apps/demo-client/shopping-view.ts';
import { catalogSearchResponseFixture as found } from '../../../packages/contracts/ucp/fixtures.ts';
const {chromium}=await import('file:///C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const messages=Array.from({length:16},(_,i)=>i%2===0?{role:'user' as const,text:'Question number '+i+' about shirts'}:{role:'model' as const,text:'Answer '+i+': short summary, see the product cards.',results:i%4===1?[{query:'shirt '+i,response:found}]:[]});
const list={conversations:[{id:'c1',title:'Question number 0 about shirts'},{id:'c2',title:'Gift for my mother'},{id:'c3',title:'Running shoes under 500.000 VND'},{id:'c4',title:'Shopping activity'}],selected:'c1'};
const pages={welcome:renderShoppingPage([],'csrf',false,true,undefined,{conversations:[]}),saved:renderShoppingPage(messages,'csrf',false,true,undefined,list)};
const browser=await chromium.launch({channel:'msedge',headless:true});
for(const [name,w,h] of [['desktop',1280,800],['mobile',390,844]] as const) for(const [kind,html] of Object.entries(pages)){
  const page=await browser.newPage({viewport:{width:w,height:h},reducedMotion:'reduce'});
  await page.setContent(html.replace(/<script src="[^"]*" defer><\/script>/,''));await page.addScriptTag({content:shoppingScript});await page.waitForTimeout(300);
  console.log(name,kind,JSON.stringify(await page.evaluate(()=>({docScroll:document.documentElement.scrollHeight>innerHeight,sidebarOpen:(document.getElementById('sidebar-box') as HTMLDetailsElement).open,composerBottom:document.getElementById('composer')!.getBoundingClientRect().bottom,vh:innerHeight}))));
  await page.screenshot({path:`output/handoff1/item6/${name}-${kind}.png`});
  if(name==='mobile'&&kind==='saved'){await page.locator('#sidebar-box summary').click();await page.screenshot({path:`output/handoff1/item6/mobile-saved-sidebar-open.png`});}
  await page.close();
}
await browser.close();
