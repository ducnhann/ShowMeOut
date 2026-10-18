import { renderShoppingPage, shoppingScript } from '../../../apps/demo-client/shopping-view.ts';
import { catalogSearchResponseFixture as found } from '../../../packages/contracts/ucp/fixtures.ts';
const {chromium}=await import('file:///C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const messages=Array.from({length:24},(_,i)=>i%2===0?{role:'user' as const,text:'Question number '+i+' about shirts'}:{role:'model' as const,text:'Answer '+i+': short summary, see the product cards.',results:i%4===1?[{query:'shirt '+i,response:found}]:[]});
const html=renderShoppingPage(messages,'csrf',false,true).replace(/<script src="[^"]*" defer><\/script>/,'');
const browser=await chromium.launch({channel:'msedge',headless:true});
for(const [name,w,h] of [['desktop',1280,800],['mobile',390,844]] as const){
  const page=await browser.newPage({viewport:{width:w,height:h}});
  await page.setContent(html);await page.addScriptTag({content:shoppingScript});await page.waitForTimeout(300);
  const m=await page.evaluate(()=>{const s=document.getElementById('chat-scroll')!,c=document.getElementById('composer')!.getBoundingClientRect();return{docScroll:document.documentElement.scrollHeight>innerHeight,scrollTop:s.scrollTop,max:s.scrollHeight-s.clientHeight,composerBottom:c.bottom,vh:innerHeight,railScrolls:[...document.querySelectorAll('.product-rail')].some(r=>r.scrollWidth>r.clientWidth)};});
  console.log(name,JSON.stringify(m));
  await page.screenshot({path:`output/handoff1/item2/${name}-latest.png`});
  await page.evaluate(()=>{document.getElementById('chat-scroll')!.scrollTop=0});await page.screenshot({path:`output/handoff1/item2/${name}-top.png`});
  await page.close();
}
await browser.close();
