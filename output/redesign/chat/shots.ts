import { readFile } from 'node:fs/promises';
import { renderShoppingPage, shoppingScript } from '../../../apps/demo-client/shopping-view.ts';
import { productArt } from '../../../packages/contracts/product-art.ts';
import { catalogSearchResponseFixture as found, discountedCart } from '../../../packages/contracts/ucp/fixtures.ts';
const {chromium}=await import('file:///C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const prefix=process.argv[2]??'after';const dark=process.argv[3]==='dark';
const placeholder=await readFile(new URL('../../../apps/demo-client/product-placeholder.svg',import.meta.url));
const base=(found.products[0] as any);
const product=(n:number,title:string,category:string,color:string,amount:number,available=true)=>({...structuredClone(base),id:'product-'+n,title,variants:[{...structuredClone(base.variants[0]),id:'variant-'+n,title,price:{amount,currency:'VND'},
  availability:{available,status:available?'in_stock':'out_of_stock'},options:[{name:'color',label:color}],metadata:{showmeout:{category,snapshotFresh:true}}}]});
const search=(items:any[])=>({...found,products:items,pagination:{has_next_page:false,total_count:items.length}});
const shirts=search([product(1,'Áo thun cotton nam cổ tròn xanh navy','ao','xanh',189000),product(2,'Áo thun xanh','ao','xanh',150000),product(3,'Áo sơ mi oxford tay dài trắng','ao','trắng',329000),product(4,'Áo polo nam vải cá sấu thoáng khí, form regular, màu rêu','ao','rêu',259000),product(5,'Áo khoác gió siêu nhẹ chống nước','ao','đen',459000,false),product(6,'Áo thun trơn','ao','đỏ',99000)]);
const shoes=search([product(11,'Giày chạy bộ nhẹ êm chân','phu_kien','xám',899000),product(12,'Giày thể thao nữ đế cao','phu_kien','hồng',749000),product(13,'Giày chạy bộ địa hình chống trơn trượt','phu_kien','cam',1290000),product(14,'Dép quai ngang','phu_kien','đen',120000),product(15,'Giày lười da bò thật','phu_kien','nâu',1590000)]);
const pants=search([product(21,'Quần jeans ống đứng xanh đậm','quan','xanh',399000),product(22,'Quần short kaki','quan','be',219000),product(23,'Quần tây công sở','quan','đen',429000),product(24,'Quần jogger thun','quan','xám',199000),product(25,'Váy chữ A','vay','đen',289000)]);
const messages=[{role:'user' as const,text:'Tìm giúp tôi áo thun, giày chạy bộ và quần jeans'},{role:'model' as const,text:'Mình tìm thấy 6 áo, 5 đôi giày và 5 quần phù hợp. Xem các thẻ sản phẩm bên dưới; một mẫu áo khoác hiện hết hàng.',results:[{query:'áo thun',response:shirts},{query:'giày chạy bộ',response:shoes},{query:'quần jeans',response:pants}]},
  {role:'user' as const,text:'Cho mình xem thêm chi tiết áo thun xanh'},{role:'model' as const,text:'Áo thun xanh có giá 150.000 VND, còn hàng. Chọn một lựa chọn rồi bấm thêm vào giỏ.'}];
const list={conversations:[{id:'c1',title:'Tìm giúp tôi áo thun, giày chạy bộ và quần jeans'},{id:'c2',title:'Quà sinh nhật cho mẹ, ngân sách dưới 500.000 VND, ưu tiên màu nhẹ nhàng và chất liệu mềm'},{id:'c3',title:'Giày chạy bộ'},{id:'c4',title:'Áo khoác mùa đông'},{id:'c5',title:'Quần short đi biển'},{id:'c6',title:'New chat'}],selected:'c1'};
const cartState={cart:{body:discountedCart as any,etag:'"1"'},summary:'Added to the retailer cart.'} as any;
const pages:Record<string,string>={
  welcome:renderShoppingPage([],'csrf',false,true,{} as any,{conversations:[]}),
  chat:renderShoppingPage(messages,'csrf',false,true,cartState,list),
  failed:renderShoppingPage([{role:'user',text:'Tìm áo không có trong danh mục'},{role:'model',text:'Không có sản phẩm nào khớp.',results:[{query:'áo không có',response:search([])}]}],'csrf',false,true,{unavailable:true,failure:{step:'active_cart',category:'http_error',httpStatus:502}} as any,{conversations:list.conversations.slice(0,2),selected:'c1'}),
};
const browser=await chromium.launch({channel:'msedge',headless:true});
if(process.env.DEBUG_OVERFLOW){const c=await browser.newContext({viewport:{width:390,height:844}});const p=await c.newPage();await p.setContent(pages.chat);console.log(JSON.stringify(await p.evaluate(()=>[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1&&!e.closest('.product-rail')).slice(0,14).map(e=>e.tagName+'.'+e.className+'#'+e.id+' '+Math.round(e.getBoundingClientRect().right)))));}
for(const [device,w,h] of [['desktop',1280,800],['mobile',390,844]] as const) for(const [kind,html] of Object.entries(pages)){
  const ctx=await browser.newContext({viewport:{width:w,height:h},reducedMotion:'reduce',colorScheme:dark?'dark':'light'});const page=await ctx.newPage();
  await page.route('https://platform.example/**',async route=>{const url=new URL(route.request().url());
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
    if(url.pathname==='/assets/shopping.js')return route.fulfill({contentType:'text/javascript',body:shoppingScript});
    if(url.pathname==='/assets/product-placeholder.svg')return route.fulfill({contentType:'image/svg+xml',body:placeholder});
    if(url.pathname==='/assets/product-art.svg')return route.fulfill({contentType:'image/svg+xml',body:productArt({category:url.searchParams.get('category')??'',color:url.searchParams.get('color')??''})});
    return route.fulfill({status:404,body:''});});
  await page.goto('https://platform.example/');await page.waitForLoadState('networkidle');
  const m=await page.evaluate(()=>({overflowX:document.documentElement.scrollWidth>innerWidth,docScroll:document.documentElement.scrollHeight>innerHeight}));
  console.log(device,kind,JSON.stringify(m));
  const tag=(dark?'-dark':'');
  await page.screenshot({path:`output/redesign/chat/${prefix}-${device}-${kind}${tag}.png`});
  if(kind==='chat'){await page.evaluate(()=>{const c=document.getElementById('chat-scroll')!;c.scrollTop=document.getElementById('shop-block')!.offsetTop-c.offsetTop-8});await page.waitForTimeout(100);await page.screenshot({path:`output/redesign/chat/${prefix}-${device}-catalog${tag}.png`});
   await page.evaluate(()=>{document.getElementById('chat-scroll')!.scrollTop=0});await page.waitForTimeout(100);await page.screenshot({path:`output/redesign/chat/${prefix}-${device}-${kind}-top${tag}.png`});
    if(device==='mobile'){await page.locator('#sidebar-box summary').click();await page.screenshot({path:`output/redesign/chat/${prefix}-${device}-sidebar${tag}.png`});}}
  await ctx.close();
}
await browser.close();
