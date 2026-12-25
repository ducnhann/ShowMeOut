import {writtenLanguageSource} from '../packages/contracts/written-language.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { catalogGroups, endedConversationPage, renderShoppingPage, shoppingScript, themeOf } from '../apps/demo-client/shopping-view.ts';
import { platformPolicy } from '../packages/contracts/platform-policy.ts';
import { catalogSearchResponseFixture as found, handoff } from '../packages/contracts/ucp/fixtures.ts';

test('a cart with several shops shows one section and one checkout per shop, and every checkout keeps its own retailer link',()=>{
  const line=(id:string,seller:{id:string;name:string},price:number,quantity=1)=>({id,item:{id:'00000000-0000-4000-8000-00000000000'+id,title:'Item '+id,price},quantity,
    totals:[{type:'subtotal',amount:price*quantity},{type:'total',amount:price*quantity}],seller});
  const pho={id:'street-style',name:'Street Style Shop'},kho={id:'depot-24h',name:'Fashion Depot 24h'};
  const cart={body:{id:'11111111-1111-4111-8111-111111111111',currency:'VND',line_items:[line('1',pho,140000,2),line('2',kho,165000)],
    totals:[{type:'subtotal',amount:445000},{type:'total',amount:445000}],messages:[],discounts:{codes:[]}},etag:'"3"'};
  const checkout=(id:string,seller:{id:string;name:string})=>({body:{...handoff,id,line_items:[line('3',seller,150000)]},etag:'"1"'});
  const page=renderShoppingPage([],'csrf',false,true,{cart,checkouts:[checkout('22222222-2222-4222-8222-222222222222',pho),checkout('33333333-3333-4333-8333-333333333333',kho)]});
  assert.equal((page.match(/<section class="shop-group" data-seller="[^"]+"/g)??[]).length,2); // One block per shop in the cart; a checkout is one shop already.
  assert.match(page,/<button class="primary shop-checkout" name="action" value="checkout:street-style">Check out only Street Style Shop<\/button>/);
  assert.match(page,/<button class="primary shop-checkout" name="action" value="checkout:depot-24h">Check out only Fashion Depot 24h<\/button>/);
  // Or every shop at once, each still with its own checkout.
  assert.match(page,/<button class="primary" name="action" value="checkout_all">Check out all 2 shops · 445,000 VND<\/button>/);
  assert(!page.includes('value="checkout">'));
  // Each checkout card names its shop, so the page can show one shop's checkout on its own; the focus bar waits hidden.
  assert.match(page,/<article class="owned-resource checkout-card" data-seller="street-style" data-shop="Street Style Shop" data-status="requires_escalation" data-id="[0-9a-f-]{36}">/);
  assert.match(page,/<div class="focus-bar" hidden>[\s\S]*data-focus-cart>Back to cart<\/button>[\s\S]*data-focus-shop>Back to shop<\/button>/);
  // The cart is one drawer: header with the item count, the checkouts waiting for the shopper, then the items and the total.
  assert.match(page,/<section id="shopping-state" class="cart-card"/);assert.match(page,/3 items from 2 shops/);
  assert.match(page,/<span class="pill pill-requires_escalation">Waiting for your confirmation<\/span>/);
  assert.match(page,/Shop subtotal: 280,000 VND/);
  assert.match(page,/Your order is split into 2 parts, one confirmation page per shop\. Confirm each page in turn\./);
  assert.match(page,/href="\/shopping\/handoff\/22222222-2222-4222-8222-222222222222"[^>]*>Confirm on Street Style Shop’s page/);
  assert.match(page,/href="\/shopping\/handoff\/33333333-3333-4333-8333-333333333333"[^>]*>Confirm on Fashion Depot 24h’s page/);
  // The client script turns checkout:<seller> into a checkout action for that seller.
  assert.match(shoppingScript,/action\.startsWith\('checkout:'\)/);
});

test('several shops: cart notices, one grand total, a badge on the cart button and a way back to the shops still in the cart',()=>{
  const line=(id:string,seller:{id:string;name:string},price:number,quantity=1)=>({id,item:{id:'00000000-0000-4000-8000-00000000000'+id,title:'Item '+id,price},quantity,
    totals:[{type:'subtotal',amount:price*quantity},{type:'total',amount:price*quantity}],seller});
  const pho={id:'street-style',name:'Street Style Shop'},kho={id:'depot-24h',name:'Fashion Depot 24h'},official={id:'smo-official',name:'Mây Studio'};
  const cartOf=(...lines:any[])=>({body:{id:'11111111-1111-4111-8111-111111111111',currency:'VND',line_items:lines,
    totals:[{type:'subtotal',amount:445000},{type:'total',amount:445000}],messages:[],discounts:{codes:[]}},etag:'"3"'});
  const checkout=(id:string,seller:{id:string;name:string},total:number)=>({body:{...handoff,id,line_items:[line('3',seller,total)],
    totals:[{type:'subtotal',amount:total},{type:'total',amount:total}]},etag:'"1"'});
  const render=(state:object)=>renderShoppingPage([],'csrf',false,true,state);

  // A cart holding two shops explains the split; the cart button carries the number of items.
  const together=render({cart:cartOf(line('1',pho,140000,2),line('2',kho,165000))});
  assert.match(together,/Each shop confirms its own order\. Check out one shop, or all of them at once\./);
  assert.match(together,/<span class="cart-badge">3<\/span>/); assert.doesNotMatch(together,/class="cart-dot"/); assert.match(together,/3 items from 2 shops/);
  assert.doesNotMatch(together,/View remaining cart/); // Nothing was split off yet.
  assert.doesNotMatch(together,/Grand total/);

  // One shop checked out, the other still in the cart: only that checkout has a retailer link, the rest is one click away.
  const one=render({cart:cartOf(line('2',kho,165000)),checkouts:[checkout('22222222-2222-4222-8222-222222222222',pho,280000)]});
  assert.equal((one.match(/\/shopping\/handoff\//g)??[]).length,1);
  assert.match(one,/The rest is still in your cart\./); assert.match(one,/<a class="remaining-cart" href="#cart-remaining">View remaining cart<\/a>/);
  assert.match(one,/<article class="owned-resource cart-body" id="cart-remaining">/);
  // The drawer is closed on arrival, so the button itself says that an order still waits.
  assert.match(one,/aria-label="Cart, 1 item, 1 order waiting for your confirmation"[\s\S]*?class="cart-dot"/);
  assert.doesNotMatch(one,/Your order is split into/); assert.doesNotMatch(one,/Grand total/);

  // Both shops checked out: one note and one grand total; nothing left in the cart to go back to.
  const both=render({checkouts:[checkout('22222222-2222-4222-8222-222222222222',pho,280000),checkout('33333333-3333-4333-8333-333333333333',official,150000)]});
  assert.equal((both.match(/\/shopping\/handoff\//g)??[]).length,2);
  assert.match(both,/Your order is split into 2 parts/); assert.match(both,/Grand total[\s\S]{0,60}430,000 VND/);
  assert.doesNotMatch(both,/View remaining cart/);});

test('each query has a labelled keyboard scroll region, including single and empty results',()=>{
  const page=renderShoppingPage([{role:'model',text:'Visible answer.',results:[{query:'shirt <script>label</script>',response:found},{query:'empty',response:{products:[]}}]}],'csrf',false,true);
  const regions=[...page.matchAll(/<div class="product-rail"[^>]*>/g)].map(match=>match[0]);
  assert.equal(regions.length,2);assert(regions.every(region=>region.includes('tabindex="0"')&&region.includes('role="region"')));
  assert.match(regions[0]!,/aria-label="Products for shirt &lt;script&gt;label&lt;\/script&gt;"/);
  assert.match(regions[1]!,/aria-label="Products for empty"/);
  assert.match(page,/No products returned/);assert.match(page,/aria-haspopup="dialog" aria-controls="detail-1"/);
  assert.equal((page.match(/<details class="catalog-activity"/g)??[]).length,1);
});

test('one closed activity disclosure per assistant turn counts underlying search, detail and empty reads',()=>{
  const detail={product:{...found.products[0]!,title:'Detail <script>label</script>'},buyer:'PRIVATE_BUYER',continue_url:'PRIVATE_CAPABILITY'};
  const page=renderShoppingPage([
    {role:'user',text:'Find clothes'},
    {role:'model',text:'Final answer stays visible.',results:[{query:'shirt <img onerror=evil()>',response:found},{query:'jeans',response:found},{query:'private-id',response:detail},{query:'nothing',response:{products:[]}}]},
    {role:'model',text:'Hello without a read.'},
    {role:'model',text:'Second final answer.',results:[{query:'shirt',response:found}]},
  ],'csrf',false,true);
  const disclosures=[...page.matchAll(/<details class="catalog-activity"[^>]*>[\s\S]*?<\/details>/g)].map(match=>match[0]);
  assert.equal(disclosures.length,2);assert(disclosures.every(html=>!/<details[^>]*\bopen(?:\s|>|=)/.test(html)));
  assert.match(disclosures[0]!,/4 lookups/);assert.match(disclosures[1]!,/1 lookup</);
  assert.equal((disclosures[0]!.match(/class="activity-row"/g)??[]).length,4);
  assert.match(disclosures[0]!,/Search/);assert.match(disclosures[0]!,/Product lookup/);assert.match(disclosures[0]!,/0 products/);
  assert.match(disclosures[0]!,/shirt &lt;img/);assert.match(disclosures[0]!,/Detail &lt;script&gt;label/);
  for(const html of disclosures)for(const forbidden of ['Final answer','Second final','product-card','PRIVATE_BUYER','PRIVATE_CAPABILITY','private-id','<script>'])assert(!html.includes(forbidden));
  assert(page.indexOf('Final answer stays visible.')>page.indexOf('</details>'));
  assert(page.indexOf('id="shop-block"')>page.lastIndexOf('</details>'));
  assert.match(page,/class="product-card"/);
});

test('zero-read chat has no empty activity; failures and commerce recovery stay outside activity',()=>{
  const greeting=renderShoppingPage([{role:'model',text:'Hello!',results:[]}],'csrf',false,true);
  assert(!greeting.includes('<details class="catalog-activity"'));assert.match(greeting,/Hello!/);
  const unavailable=renderShoppingPage([{role:'model',text:'Found products.',results:[{query:'shirt',response:found}]}],'csrf',true,false,{unavailable:true,summary:'Request rejected. channel_disabled',pending:{key:'original-key'}});
  const disclosure=unavailable.match(/<details class="catalog-activity"[\s\S]*?<\/details>/)![0];
  assert(!disclosure.includes('Request rejected'));assert(!disclosure.includes('Recover original'));
  assert.match(unavailable,/Current shopping state is unavailable/);assert.match(unavailable,/Request rejected\. channel_disabled/);assert.match(unavailable,/Outcome pending/);assert.match(unavailable,/Recover original request/);assert.match(unavailable,/Chat is unavailable/);
  // One place sets the working status (the ellipsis is added when it is drawn, next to the moving bar).
  assert.equal((shoppingScript.match(/Working on your message/g)??[]).length,1);
});

test('hosted handoff preserves the shop with safe announced tab navigation', () => {
  const page = renderShoppingPage([], 'csrf', false, true, {checkout:{body:handoff}});
  const link = page.match(/<a href="\/shopping\/handoff\/[^\"]+"[^>]*>/)?.[0];
  assert(link);assert.match(link,/target="_blank"/);assert.match(link,/rel="noopener noreferrer"/);
  assert.match(page,/new tab/);assert.match(page,/the status updates by itself/);
  assert(!page.includes(handoff.continue_url));
});

test('one button under the composer opens the ShowMeOut terms, written into the page with every heading in bold', () => {
  const page = renderShoppingPage([],'csrf',false,true,{checkout:{body:{...handoff,line_items:handoff.line_items.map((line:any)=>({...line,seller:{id:'street-style',name:'Street Style Shop'}}))}}});
  assert.match(page,/<p class="fine-print">Demo shop: ratings are simulated\. Nothing is paid online\. <button type="button" class="link policy-button" data-policies aria-haspopup="dialog">ShowMeOut terms<\/button><\/p>/);
  assert.equal((page.match(/data-policies/g)??[]).length,1);
  assert.equal((page.match(/<dialog id="policy-dialog"/g)??[]).length,1);
  // Every section of the terms is in the page, each heading bold, and the lead explains who is responsible for what.
  for(const section of platformPolicy)assert.match(page,new RegExp('<h3>'+section.title.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'<\/h3>'));
  assert.match(page,/<h2 id="policy-title">ShowMeOut terms<\/h2>/);
  const styles=page.slice(page.indexOf('<style>'),page.indexOf('</style>'));
  assert.match(styles,/\.policy-body h3\{[^}]*font-weight:700/);
  // A shop's own terms are not here: they belong on that shop's checkout page.
  assert(!page.includes('Shop policies'));assert.match(page,/that shop's checkout page/);
  assert.doesNotMatch(shoppingScript,/\/store-policies/,'the terms need no network read');
});

test('script handles already failed and late images with one fallback attempt', () => {
  class Image {
    dataset: Record<string, string> = {};
    assignments: string[] = [];
    constructor(public complete: boolean, public naturalWidth: number) {}
    set src(value: string) { this.assignments.push(value); }
  }
  const early = new Image(true, 0), late = new Image(false, 0), loaded = new Image(true, 160);
  const listeners = new Map<string, (event: { target: Image }) => void>();
  runInNewContext(shoppingScript, { HTMLImageElement: Image, document: {
    getElementById: () => null, querySelectorAll: (selector: string) => selector === 'img' ? [early, late, loaded] : [],
    addEventListener: (name: string, handler: (event: { target: Image }) => void) => listeners.set(name, handler),
  } });
  assert.deepEqual(early.assignments, ['/assets/product-placeholder.svg']);
  assert.deepEqual(late.assignments, []); assert.deepEqual(loaded.assignments, []);
  listeners.get('error')!({ target: late });
  assert.deepEqual(late.assignments, ['/assets/product-placeholder.svg']);
  listeners.get('error')!({ target: early }); listeners.get('error')!({ target: late });
  assert.equal(early.assignments.length, 1); assert.equal(late.assignments.length, 1);
});

export const presentationFixture = () => {
  const product = structuredClone(found.products[0]!);
  product.id = '11111111-1111-4111-8111-111111111111';
  product.title = 'Blue shirt <script>evil()</script>';
  const variants = [
    { ...product.variants[0]!, id: '22222222-2222-4222-8222-222222222222', options: [{ name: 'size', label: 'M' }, { name: 'color', label: 'blue' }],
      seller: { name: 'Shop A' }, metadata: { showmeout: { category: 'tops', snapshotFresh: true, delivery: { feeMinor: 20000, minDays: 2, maxDays: 4 } } } },
    { ...product.variants[0]!, id: '33333333-3333-4333-8333-333333333333', options: [{ name: 'size', label: 'L' }, { name: 'color', label: 'black' }],
      seller: { name: 'Shop B' }, availability: { available: false, status: 'out_of_stock' } },
  ];
  return { ...found, products: [{ ...product, variants }] };
};

test('presentation preserves exact variants/options/sellers and keeps estimates separate', () => {
  const groups = catalogGroups([{ query: 'shirt', response: presentationFixture() }]);
  const variants = groups[0]!.products[0]!.variants;
  assert.equal(variants[0]!.id, '22222222-2222-4222-8222-222222222222');
  assert.equal(variants[0]!.price?.amount, 150000);
  assert.equal(variants[0]!.price?.currency, 'VND');
  assert.equal(variants[0]!.seller, 'Shop A');
  assert.deepEqual(variants[0]!.options, [{ name: 'size', label: 'M' }, { name: 'color', label: 'blue' }]);
  assert.equal(variants[0]!.selectable, true); assert.equal(variants[1]!.selectable, false);
  assert.equal(variants.some(variant => variant.options.some(option => option.label === 'XL')), false);
  assert.deepEqual(variants[0]!.delivery, { feeMinor: 20000, minDays: 2, maxDays: 4 });
});

test('one compact grouped block escapes data, uses local artwork and no private/remote image', () => {
  const response = presentationFixture();
  Object.assign(response, { continue_url: 'PRIVATE_CAPABILITY', buyer: 'PRIVATE_BUYER' });
  Object.assign(response.products[0]!, { media: [{ type: 'image', url: 'https://evil.example/private?token=IMAGE_TOKEN' }] });
  const page = renderShoppingPage([{ role: 'model', text: '<img onerror=evil()>', results: [{ query: 'shirt', response }, { query: 'coat', response }] }], 'csrf-form-value', false, true);
  assert.equal((page.match(/id="shop-block"/g) ?? []).length, 1);
  assert.match(page, /&lt;img/); assert.doesNotMatch(page, /<script>evil|PRIVATE_CAPABILITY|PRIVATE_BUYER|IMAGE_TOKEN/);
  assert.match(page, /\/assets\/product-art.svg/); assert.match(shoppingScript, /product-placeholder.svg/);
  assert.match(page, /name="prompt"/); assert.match(page, /name="csrf"/);
});

test('missing data stays absent and unknown extension metadata is not trusted', () => {
  const product = found.products[0]!;
  const { availability, ...withoutAvailability } = product.variants[0]!;
  const response = { ...found, products: [{ ...product, variants: [{ ...withoutAvailability,
    metadata: { showmeout: { delivery: { feeMinor: 'free', minDays: -1, maxDays: 1 } } } }] }] };
  const variant = catalogGroups([{ query: 'shirt', response }])[0]!.products[0]!.variants[0]!;
  assert.equal(variant.selectable, false); assert.equal(variant.delivery, undefined);
  assert.equal(variant.seller, undefined); assert.deepEqual(variant.options, []);
});

test('offscreen catalog actions request nearest native visibility without moving unrelated or stale focus',()=>{
  const listeners=new Map<string,(event:any)=>void>(),requests:unknown[]=[],frames:(()=>void)[]=[];
  const document={activeElement:null as unknown,getElementById:()=>null,querySelectorAll:()=>[],addEventListener:(name:string,handler:(event:any)=>void)=>listeners.set(name,handler)};
  runInNewContext(shoppingScript,{requestAnimationFrame:(callback:()=>void)=>frames.push(callback),document});
  listeners.get('focusin')!({target:{matches:()=>false,scrollIntoView:()=>assert.fail('Unrelated focus must not scroll')}});assert.equal(frames.length,0);
  const target={matches:(selector:string)=>selector==='.product-rail .product-card',scrollIntoView:(options:unknown)=>requests.push(options)};
  document.activeElement=target;listeners.get('focusin')!({target});frames.shift()!();
  assert.equal(JSON.stringify(requests),JSON.stringify([{block:'nearest',inline:'nearest',behavior:'instant'}]));
  listeners.get('focusin')!({target});document.activeElement=null;frames.shift()!();assert.equal(requests.length,1,'Focus that moved before the frame must not scroll an old card');
});

test('a saved browser request keeps add blocked and explains recovery',()=>{
  const add={disabled:false},recover={hidden:true,dataset:{},addEventListener:()=>{}},status={textContent:''};
  const nodes:Record<string,unknown>={'composer':null,'chat-status':null,'shopping-state':{dataset:{csrf:'csrf'}},'commerce-status':status,'recover-shopping':recover};
  runInNewContext(shoppingScript,{sessionStorage:{getItem:()=>JSON.stringify({csrf:'csrf',input:{action:'add'}}),removeItem:()=>assert.fail('Matching pending request must be retained')},document:{
    getElementById:(id:string)=>nodes[id],querySelectorAll:(selector:string)=>selector==='.add-button,.commerce-form button'?[add]:[],addEventListener:()=>{},
  }});
  assert.equal(add.disabled,true);assert.equal(recover.hidden,false);
  assert.equal(status.textContent,'A prior request needs recovery before another change.');
});

test('a product with a shipped photograph shows it from this client, and says so in the alt text',()=>{
  const response=structuredClone(found) as any;
  const product=response.products[0]!;product.title='Leather belt';
  product.variants[0].metadata={showmeout:{category:'accessories',snapshotFresh:true,photo:'belt-01-brown'}};
  const page=renderShoppingPage([{role:'model',text:'Here.',results:[{query:'belt',response}]}],'csrf',false,true);
  assert.match(page,/<img src="\/assets\/photos\/belt-01-brown\.jpg" loading="lazy" alt="Photograph of Leather belt">/);
  assert.match(page,/<img class="detail-image" src="\/assets\/photos\/belt-01-brown\.jpg" alt="Photograph of Leather belt">/);
  // A name this client does not ship is ignored: the card falls back to the illustration and never points at a strange file.
  const forged=structuredClone(response) as any;
  forged.products[0].variants[0].metadata={showmeout:{category:'accessories',snapshotFresh:true,photo:'../secret'}};
  const safe=renderShoppingPage([{role:'model',text:'Here.',results:[{query:'belt',response:forged}]}],'csrf',false,true);
  assert.doesNotMatch(safe,/secret/);assert.match(safe,/product-art\.svg\?category=accessories/);
  assert.match(safe,/alt="Synthetic illustration of Leather belt"/);
});

test('the page follows the device until the shopper picks light or dark, and the pick is drawn by the server',()=>{
  assert.equal(themeOf('a=1; __Host-smo_theme=dark'),'dark');assert.equal(themeOf('__Host-smo_theme=light; b=2'),'light');
  for(const cookies of [undefined,'','__Host-smo_theme=auto','__Host-smo_theme=dark"><script>','x__Host-smo_theme=dark'])assert.equal(themeOf(cookies),'auto',String(cookies));
  const page=(theme?:'light'|'dark')=>renderShoppingPage([],'csrf',false,true,undefined,undefined,theme);
  assert.match(page(),/<html lang="en"><head>/);assert.match(page('dark'),/<html lang="en" data-theme="dark"><head>/);assert.match(page('light'),/<html lang="en" data-theme="light"><head>/);
  assert.match(endedConversationPage('dark'),/<html lang="en" data-theme="dark">/);
  const styles=/<style>([\s\S]*?)<\/style>/.exec(page())![1]!;
  assert.match(styles,/:root\{color-scheme:light dark;/);assert.match(styles,/:root\[data-theme=dark\]\{color-scheme:dark\}/);
  // A colour written outside the two-theme list would stay light in dark mode. Only the tile behind the photographs does that on purpose.
  const rules=styles.slice(styles.indexOf('*{box-sizing'));
  assert.deepEqual([...new Set(rules.match(/(?:background|color|border(?:-color)?):[^;}]*(?:#[0-9a-f]{3,6}|\bwhite\b)/g))],['background:#f2f2ef']);
  for(const to of ['dark','light'])assert.match(page(),new RegExp('<button type="button" class="theme-button" data-theme-to="'+to+'" aria-label="Switch to '+to+' mode"'));
  assert.match(shoppingScript,/__Host-smo_theme='\+theme\+'; Path=\/; Secure; SameSite=Lax/);
});

test('the composer shows focus on its rounded box, and the send arrow is centred by layout rather than by text baseline',()=>{
  const page=renderShoppingPage([],'csrf',false,true);
  const styles=page.slice(page.indexOf('<style>'),page.indexOf('</style>'));
  assert.match(styles,/\.composer-box:focus-within\{border-color:var\(--focus\);box-shadow:[^}]+\}/);
  assert.match(styles,/\.composer-box textarea:focus-visible\{outline:none\}/);
  const button=/\.send-button\{[^}]*\}/.exec(styles)?.[0];
  assert(button,'the send button is styled');
  assert.match(button,/display:grid;place-items:center/);assert.match(button,/line-height:1/);
  // A drawn arrow, not a text glyph: a glyph sits where its font puts it and never looks centred in a circle.
  assert.match(page,/aria-label="Send message"><svg viewBox="0 0 24 24"/);
  assert(!page.includes('>↑<'),'no arrow character');
  // The status line moves while a request runs, so a slow answer does not look like a frozen page.
  assert.match(shoppingScript,/function busyStatus\(text\)\{/);
  assert.match(shoppingScript,/busyStatus\(tr\('Working on your message','Đang xử lý tin nhắn'\)\)/);
  // The words themselves pulse; there is no separate moving bar beside them.
  assert.match(styles,/#chat-status\.working span\.pulse\{animation:fade/);
  assert(!styles.includes('@keyframes slide'));assert.doesNotMatch(shoppingScript,/className='bar'/);
  // Keyboard users still see where focus is: the box itself, not a square outline inside it.
  assert.match(styles,/:focus-visible\{outline:3px solid var\(--focus\)/);
});

test('a sent message shows at once with a replying indicator; a failure offers retry without rewriting the draft',()=>{
  const page=renderShoppingPage([{role:'user',text:'a blue tee'}],'csrf',false,true);
  // The indicator ships hidden at the end of the transcript, with dots for sighted shoppers and a sentence for screen readers.
  assert.match(page,/<article class="message assistant typing" id="typing-indicator" hidden><span class="speaker">SMO<\/span><div class="message-body"><p class="typing-dots" aria-hidden="true"><span><\/span><span><\/span><span><\/span><\/p><p class="sr" role="status" aria-live="polite">Your message was received\. The assistant is replying\.<\/p><\/div><\/article><\/section>/);
  assert.equal((page.match(/id="typing-indicator"/g)??[]).length,1);
  // The script writes the shopper's own text as text, never as markup, and leaves it in the transcript if the request fails.
  const part=shoppingScript.slice(shoppingScript.indexOf('function showTyping'));
  assert.match(part,/line\.textContent=text/);assert.doesNotMatch(part.slice(0,part.indexOf('if(composer)')),/innerHTML/);
  assert.match(part,/retry\.addEventListener\('click'/);
  assert.doesNotMatch(part,/prompt\.value=sent|window\.location/);
  // Apply on the category popup is slow too, so it shows the same indicator.
  assert.match(shoppingScript,/const hideTyping=showTyping\(''\)/);
});

test('a chat message drops the category filter and turns the page to the language it is written in',async()=>{
  const prompt={value:'tìm áo thun',reportValidity:()=>true,addEventListener(){}};let submit:Function;const sent:any[]=[];let reloads=0;
  const send={disabled:false};const box={checked:true,value:'shoes'};
  const composer={dataset:{} as Record<string,string>,querySelector:(selector:string)=>selector==='.send-button'?send:selector==='.suggestions'?null:selector==='[name=csrf]'?{value:'csrf'}:prompt,
    addEventListener:(_:string,fn:Function)=>{submit=fn;}};
  const plain=()=>({classList:{remove(){},toggle(){}},hasAttribute:()=>false,addEventListener(){},dataset:{},textContent:'',innerHTML:'',append(){},prepend(){},setAttribute(){},insertAdjacentHTML(){},scrollIntoView(){}});
  const popup={...plain(),querySelectorAll:()=>[box],querySelector:()=>plain()};
  const nodes:Record<string,unknown>={composer,prompt,content:plain(),'category-popup':popup,'conversation-view':plain(),'chat-status':plain(),'shopping-state':plain(),'recover-shopping':plain()};
  const store=new Map([['shopping-categories',JSON.stringify({csrf:'csrf',categories:['shoes']})]]);
  const page={documentElement:{lang:'en'},cookie:'',getElementById:(id:string)=>nodes[id],createElement:plain,querySelectorAll:()=>[],querySelector:()=>plain(),addEventListener(){}};
  runInNewContext(shoppingScript,{document:page,window:{addEventListener(){}},location:{href:'http://x/',reload:()=>{reloads++;}},history:{replaceState(){}},
    sessionStorage:{getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>store.set(key,value),removeItem:(key:string)=>store.delete(key)},
    fetch:async(_:string,init:any)=>{sent.push(JSON.parse(init.body));return {ok:true,status:200,json:async()=>({conversationId:'c1',view:{content:'',navigation:'',empty:false}})};}});
  submit!({preventDefault(){}});await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(sent[0].prompt,'tìm áo thun');assert.equal(sent[0].categories,undefined);
  assert.equal(store.has('shopping-categories'),false);assert.equal(box.checked,false);
  assert.match(page.cookie,/^__Host-smo_lang=vi;/);assert.equal(reloads,1);
});

test('the language of a text is told from its own words',()=>{
  const read=runInNewContext(`(${writtenLanguageSource})`) as (text:string)=>string|null;
  for(const text of ['áo thun','Áo','ao khoac den','quần jean dưới 500k','túi','cho tôi xem tee','tìm black dress for party'])assert.equal(read(text),'vi',text);
  for(const text of ['show me black tees','a dress for the beach','jeans under 500k please'])assert.equal(read(text),'en',text);
  for(const text of ['tee','jeans, polo','café','','500k'])assert.equal(read(text),null,text);
});

test('Enter sends once, ignores composition and repeat, and keeps a newer draft on failure',async()=>{
  const prompt={value:'first',reportValidity:()=>true,addEventListener:(name:string,fn:Function)=>{if(name==='keydown')key=fn;}};
  let key:Function,submit:Function,finish:Function;
  const send={disabled:false},requests:string[]=[];
  const composer={dataset:{},querySelector:(selector:string)=>selector==='.send-button'?send:prompt,
    addEventListener:(_:string,fn:Function)=>{submit=fn;},requestSubmit:()=>submit({preventDefault(){}})};
  const nodes:Record<string,unknown>={composer,prompt,content:{classList:{remove(){}}}};
  runInNewContext(shoppingScript,{document:{getElementById:(id:string)=>nodes[id],querySelectorAll:()=>[],addEventListener(){}},
    fetch:(_:string,init:any)=>{requests.push(JSON.parse(init.body).prompt);return new Promise(resolve=>{finish=resolve;});}});
  const enter=(options={})=>key({key:'Enter',preventDefault(){},...options});
  enter({isComposing:true});enter({keyCode:229});enter({repeat:true});enter({shiftKey:true});
  assert.equal(requests.length,0);
  enter();assert.equal(prompt.value,'');prompt.value='next draft';enter();
  assert.deepEqual(requests,['first']);
  finish!({ok:false,status:503,json:async()=>({})});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(prompt.value,'next draft');assert.equal(send.disabled,false);
});

test('the composer has a Category button whose popup lists the shop categories; Apply browses them',()=>{
  const page=renderShoppingPage([],'csrf',false,true);
  assert.match(page,/<form id="composer"[^>]*>[\s\S]*?<label for="prompt" class="sr">What are you looking for\?<\/label>[\s\S]*?<div class="composer-tools"><div class="category-tools"><button type="button" id="category-button" class="category-button" aria-haspopup="dialog" aria-expanded="false" aria-controls="category-popup">Category<\/button>/);
  assert.match(page,/<div id="category-popup" class="category-popup" role="dialog" aria-label="Choose categories" hidden>/);
  const boxes=page.match(/<input type="checkbox" name="category" value="([a-z]+)">/g)??[];
  assert.deepEqual(boxes.map(box=>/value="([a-z]+)"/.exec(box)![1]),['tops','bottoms','dresses','socks','shoes','accessories']);
  assert.match(page,/<button type="button" class="link" data-category-clear>Clear<\/button><button type="button" class="primary" data-category-apply>Apply<\/button>/);
  // The popup sits inside the composer form but its buttons never submit it (type="button"), and the button is off without a guest session.
  assert.doesNotMatch(page.slice(page.indexOf('<div id="category-popup"'),page.indexOf('</div></div>',page.indexOf('<div id="category-popup"'))),/<button type="submit"/);
  assert.match(renderShoppingPage([],undefined,false,false),/id="category-button"[^>]* disabled>Category/);
  // Apply posts the chosen categories to the client's own browse route.
  assert.match(shoppingScript,/fetch\('\/catalog\/browse',\{method:'POST'/);
  assert.match(shoppingScript,/sessionStorage\.setItem\(CATEGORIES/);
  // An empty result while a filter is on explains itself and offers the whole shop in one click.
  assert.match(shoppingScript,/function showFilterMiss\(\)\{/);
  assert.match(shoppingScript,/Nothing matched in /);assert.match(shoppingScript,/Search all categories/);
  // The header carries the theme switch and the cart button, and no developer links.
  const header=/<header>[\s\S]*?<\/header>/.exec(page)?.[0];
  assert(header,'the page has a header');
  assert(!header.includes('/search?q=tee')&&!header.includes('Shopping &amp; recovery')&&!header.includes('Shopping & recovery'),header);
  assert.match(header,/<button type="button" id="cart-button"[^>]*aria-controls="cart-drawer" aria-label="Cart, empty">/);assert(!header.includes('cart-badge'),header);assert.match(shoppingScript,/event\.key==='Escape'\)\{event\.stopPropagation\(\);toggleCategories\(false\)/);
});

test('transcript and product rails live in one labelled scroll region; composer sits outside it',()=>{
  const messages=Array.from({length:30},(_,i)=>({role:i%2?'model' as const:'user' as const,text:'m'+i,results:i%2?[{query:'q'+i,response:found}]:[]}));
  const page=renderShoppingPage(messages,'csrf',false,true);
  const start=page.indexOf('<div id="chat-scroll"');
  assert(start>0);
  assert.match(page.slice(start,start+200),/role="region" aria-label="Conversation and shopping results" tabindex="0"/);
  const composer=page.indexOf('<form id="composer"');
  const scrollEnd=page.lastIndexOf('</div>',composer);
  assert(scrollEnd>start&&scrollEnd+'</div>'.length===composer,'scroll region closes immediately before the composer');
  for(const marker of ['id="transcript"','id="shop-block"','class="product-rail"']){
    const at=page.indexOf(marker);assert(at>start&&at<composer,marker+' inside scroll region');
  }
  assert((page.match(/<div class="product-rail"[^>]*tabindex="0"/g)??[]).length>=1);
  assert.match(page,/<div class="app-shell"><aside id="sidebar"[\s\S]*?<\/aside><main id="content"/);
  assert.match(page,/height:100dvh/);
  assert.match(shoppingScript,/getElementById\('chat-scroll'\)/);assert.doesNotMatch(shoppingScript,/scrollTop=chatScroll\.scrollHeight/,'a reload must not jump to the bottom, past the answer');assert.match(shoppingScript,/message\.user/);
});

test('a card opens one dialog, with a single purchase action for the selected offer',()=>{
  const result={query:'tee',response:presentationFixture()};
  const page=renderShoppingPage([{role:'model',text:'Here',results:[result,result]}],'csrf',false,true);
  const cards=page.match(/<button type="button" class="product-card"[\s\S]*?<\/button>/g)??[];
  assert.equal(cards.length,2);
  for(const [index,card] of cards.entries()){
    assert(card.includes(`aria-controls="detail-${index+1}"`));
    assert.match(card,/150,000 VND/);
    assert.doesNotMatch(card,/Add to cart|Other sizes and sellers|data-variant|<script>/);
    assert.equal(page.split(`id="detail-${index+1}"`).length,2);
  }
  const detail=page.match(/<dialog class="product-detail"[\s\S]*?<\/dialog>/)![0];
  assert.equal((detail.match(/class="add-button"/g)??[]).length,1);
  assert.match(detail,/data-axis="size" data-value="M" aria-pressed="true"/);
  assert.match(detail,/data-axis="color" data-value="black"/);
  assert.match(detail,/data-stock="Out of stock"\s+aria-pressed="false" disabled hidden/);
  assert.match(detail,/Delivery 2–4 days · fee 20,000 VND/);
  assert.doesNotMatch(detail,/<script>/);
});

test('Enter in a cart field updates the cart instead of checking out',()=>{
  assert.match(shoppingScript,/event\.key!=='Enter'[^}]*preventDefault\(\);const update=form\.querySelector\('\[value=update\]'\);if\(update\)form\.requestSubmit\(update\)/);
});

// The cart panel polls a checkout that waits for the shopper's confirmation on the retailer page, and updates in place once its status has
// changed, but never under the shopper's hands (a message being typed, edited quantities).
function pollingPage(options: { typed?: string; dirty?: boolean; answer: { id: string; status: string }[]; hidden?: boolean }) {
  const card = { dataset: { id: 'c-1', status: 'requires_escalation' } };
  const timers: (() => void)[] = []; const listeners = new Map<string, () => void>(); const reloads: number[] = []; const fetched: string[] = []; const stored = new Map<string, string>();
  const nodes: Record<string, unknown> = { 'shopping-state': { dataset: { csrf: 'csrf' } }, 'commerce-status': { textContent: '' }, 'recover-shopping': { hidden: true, dataset: {}, addEventListener: () => {} },
    prompt: { value: options.typed ?? '', addEventListener: () => {} },
    // A page whose chat is switched off (no model key) has a send button that stays disabled; that must not stop the refresh.
    composer: { dataset: {}, addEventListener: () => {}, querySelector: () => ({ disabled: true, value: '' }) }, 'chat-status': { textContent: '' } };
  const document = { hidden: Boolean(options.hidden), getElementById: (id: string) => nodes[id] ?? null, addEventListener: (name: string, handler: () => void) => listeners.set(name, handler),
    querySelector: (selector: string) => selector === '.commerce-form[data-dirty]' && options.dirty ? {} : null,
    querySelectorAll: (selector: string) => selector === '.checkout-card[data-status="requires_escalation"]' || selector === '.checkout-card' ? [card] : [] };
  const updates:number[]=[];
  runInNewContext(shoppingScript+';refreshPanel=async()=>updates.push(1)', { updates, document, window: { location: { reload: () => reloads.push(1), assign: () => {} }, addEventListener: () => {} },
    sessionStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value), removeItem: (key: string) => stored.delete(key) },
    setInterval: (run: () => void) => timers.push(run), fetch: async (url: string) => { fetched.push(url); return { ok: true, json: async () => ({ checkouts: options.answer }) }; },
    requestAnimationFrame: () => 0 });
  const poll = async () => { for (const run of timers) run(); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve)); };
  return { poll, updates, reloads, fetched, stored, timers, listeners, document };
}
test('a checkout paid on the retailer page updates the cart panel by itself', async () => {
  const page = pollingPage({ answer: [{ id: 'c-1', status: 'completed' }] });
  assert.equal(page.timers.length, 1);
  await page.poll();
  assert.deepEqual(page.fetched, ['/shopping/status']); assert.equal(page.reloads.length, 0); assert.equal(page.updates.length, 1);
  // Back in this tab after paying: checked right away, not after the next tick.
  const back = pollingPage({ answer: [{ id: 'c-1', status: 'canceled' }] });
  back.listeners.get('visibilitychange')!(); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve));
  assert.equal(back.reloads.length, 0); assert.equal(back.updates.length, 1);
});
test('the cart panel does not reload while nothing changed, the tab is hidden, or the shopper is typing or editing', async () => {
  const same = pollingPage({ answer: [{ id: 'c-1', status: 'requires_escalation' }] }); await same.poll();
  assert.equal(same.fetched.length, 1); assert.equal(same.updates.length, 0);
  const unknown = pollingPage({ answer: [] }); await unknown.poll(); assert.equal(unknown.updates.length, 0, 'a checkout the poll could not read is left as it is');
  const hidden = pollingPage({ answer: [{ id: 'c-1', status: 'completed' }], hidden: true }); await hidden.poll();
  assert.equal(hidden.fetched.length, 0); assert.equal(hidden.updates.length, 0);
  const typing = pollingPage({ answer: [{ id: 'c-1', status: 'completed' }], typed: 'do you have a red cap' }); await typing.poll(); assert.equal(typing.updates.length, 0);
  const editing = pollingPage({ answer: [{ id: 'c-1', status: 'completed' }], dirty: true }); await editing.poll(); assert.equal(editing.updates.length, 0);
});

// A popular product: twelve shops, one colour and size each, the third-from-last one out of stock.
const crowdedResponse=(count:number,soldOut:number[]=[])=>({products:[{id:'tote-1',title:'Canvas tote',variants:Array.from({length:count},(_,n)=>({
  id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),title:'Canvas tote · Shop '+(n+1),price:{amount:100000+n*1000,currency:'VND'},
  options:[{name:'Color',label:n%2?'Black':'Cream'},{name:'Size',label:'One size'}],seller:{name:'Shop '+(n+1)},
  availability:{available:!soldOut.includes(n),status:soldOut.includes(n)?'out_of_stock':'in_stock'},
  metadata:{showmeout:{category:'accessories',snapshotFresh:true,delivery:{feeMinor:n%3?15000:0,minDays:1,maxDays:3}}}}))}]});
const crowdedPage=(count:number,soldOut:number[]=[])=>renderShoppingPage([{role:'model',text:'Here you go',results:[{query:'tote',response:crowdedResponse(count,soldOut)}]}],'csrf',false,true);

test('all shops for the chosen size and color are accessible, including unavailable offers',()=>{
  const detail=crowdedPage(12,[7]).match(/<dialog class="product-detail"[\s\S]*?<\/dialog>/)![0];
  const rows=detail.match(/<button type="button" class="shop-row"[^>]*>/g)??[];
  assert.equal(rows.length,12);
  assert.equal(rows.filter(row=>!row.includes(' hidden')).length,6);
  assert.match(rows[7]!,/data-seller="Shop 8"[\s\S]*disabled hidden/);
  assert.match(rows[0]!,/data-color="Cream"[\s\S]*aria-pressed="true"/);
  assert.match(detail,/Delivery 1–3 days · free/);
  assert.match(crowdedPage(1),/data-value="One size"/);
});

test('an offer sold on the shop\'s own website gives a link to that product, in a new tab, and nothing for the cart',()=>{
  const page=(facts:object)=>{const response=crowdedResponse(1);Object.assign(response.products[0]!.variants[0]!.metadata.showmeout,facts);
    return renderShoppingPage([{role:'model',text:'Here',results:[{query:'tote',response}]}],'csrf',false,true).match(/<dialog class="product-detail"[\s\S]*?<\/dialog>/)![0];};
  const there=page({buyAtShop:true,shopPage:'https://shop.example/p/tote?sku=A&utm_source=showmeout'});
  assert.match(there,/<a class="shop-link" target="_blank" rel="noopener" href="https:\/\/shop\.example\/p\/tote\?sku=A&amp;utm_source=showmeout">Go to the shop’s page<\/a>/);
  assert.match(there,/<button class="add-button" hidden[^>]* disabled>/);assert.match(there,/<div class="quantity" hidden>/);
  assert.match(there,/Check colour Cream, size One size there before you order\./);
  // Without a link on the shop's own site there is neither a link nor a cart, and the page says why.
  for(const facts of [{buyAtShop:true},{buyAtShop:true,shopPage:'javascript:alert(1)'}]){
    const none=page(facts);assert.match(none,/<a class="shop-link"[^>]* hidden>/);assert(!none.includes('javascript:'));
    assert.match(none,/<button class="add-button" hidden/);assert.match(none,/the shop gave no valid link to it/);
  }
  assert.match(page({shopPage:'https://shop.example/p'}),/<a class="shop-link"[^>]* hidden>/,'a shop that sells through ShowMeOut keeps the cart');
});

test('the picker changes only the selected offer, preserves compatible choices and blocks unavailable purchases',()=>{
  const choice=(axis:string,value:string)=>({dataset:{axis,value},pressed:'false',getAttribute(){return this.pressed},setAttribute(_:string,value:string){this.pressed=value}});
  const size=choice('size','42'),color=choice('color','grey'),missing=choice('size','44');
  const rows=[['39','black','A'],['42','black','A'],['42','grey','A'],['42','grey','B'],['44','grey','A']].map(([size,color,seller],index)=>({
    dataset:{size,color,seller,variant:'v'+index,title:'Shoe',image:color,stock:'Stock'},disabled:index===4,hidden:index>0,pressed:index?'false':'true',
    getAttribute(){return this.pressed},setAttribute(_:string,value:string){this.pressed=value},querySelector:()=>({textContent:String(index)})}));
  Object.assign(rows[3]!.dataset,{shopPage:'https://b.example/p/shoe?sku=42-grey',note:'You order on the page of B.'});
  const add={dataset:{variant:'v0'},disabled:false,hidden:false,hasAttribute:()=>false},image={dataset:{},getAttribute:()=>'',src:''},price={textContent:''};
  const link={hidden:true,href:'',removeAttribute(){this.href=''}},note={textContent:''},quantity={hidden:false};
  const panel={querySelectorAll:(selector:string)=>selector==='.shop-row'?rows:[size,color,missing],
    querySelector:(selector:string)=>selector==='.detail-image'?image:selector==='.add-button'?add:selector==='.detail-price'?price:selector==='.shop-link'?link:selector==='.selection-status'?note:selector==='.quantity'?quantity:{}};
  const document={getElementById:()=>null,querySelectorAll:()=>[],addEventListener:()=>{}};
  const {chooseOffer}=runInNewContext(shoppingScript+';({chooseOffer})',{document,requestAnimationFrame:()=>0});
  chooseOffer(panel,size);assert.equal(add.dataset.variant,'v1');
  chooseOffer(panel,color);assert.equal(image.src,'grey');assert.equal(add.dataset.variant,'v2');
  assert.deepEqual(rows.filter(row=>!row.hidden).map(row=>row.dataset.seller),['A','B']);
  assert.deepEqual([link.hidden,add.hidden,quantity.hidden],[true,false,false]);
  // Shop B sells on its own website: the link to that exact product takes the place of the cart, and goes away with the shop.
  chooseOffer(panel,rows[3]);assert.equal(add.dataset.variant,'v3');assert.equal(price.textContent,'3');
  assert.deepEqual([link.hidden,link.href,add.hidden,add.disabled,quantity.hidden,note.textContent],[false,'https://b.example/p/shoe?sku=42-grey',true,true,true,'You order on the page of B.']);
  chooseOffer(panel,rows[2]);assert.deepEqual([link.hidden,link.href,add.hidden,add.disabled,note.textContent],[true,'',false,false,'']);
  chooseOffer(panel,missing);assert.equal(add.disabled,true);
  chooseOffer(panel,size);assert.equal(add.disabled,false);
});

test('the cart drawer: the button opens and closes it, a change in it keeps it open, an added product only confirms itself',async()=>{
  const classes=(...start:string[])=>{const set=new Set(start);return {contains:(name:string)=>set.has(name),add:(...names:string[])=>names.forEach(name=>set.add(name)),remove:(...names:string[])=>names.forEach(name=>set.delete(name)),
    toggle:(name:string,on:boolean)=>{if(on)set.add(name);else set.delete(name);}};};
  const load=(stored:Map<string,string>,answer={state:'confirmed',summary:'Added to the retailer cart.'})=>{
    const listeners=new Map<string,(event:any)=>void>(),reloads:number[]=[],span={textContent:''};let press=()=>{};
    const drawer={classList:classes()},toast={hidden:true,querySelector:()=>span},content={inert:false,classList:classes()},recover={hidden:true,disabled:false,dataset:{},addEventListener:()=>{}};
    const button={attrs:{} as Record<string,string>,setAttribute(name:string,value:string){this.attrs[name]=value;},addEventListener:(_:string,run:()=>void)=>{press=run;},focus:()=>{}};
    const nodes:Record<string,unknown>={'cart-drawer':drawer,'cart-button':button,toast,content,'chat-scroll':{scrollTop:240},'shopping-state':{dataset:{csrf:'csrf'}},'commerce-status':{textContent:''},'recover-shopping':recover};
    const requests:any[]=[];
    const next={dataset:{csrf:'csrf',revision:'2'},querySelectorAll:()=>[],querySelector:(selector:string)=>selector==='#recover-shopping'?recover:{},contains:()=>false,replaceWith:()=>{}};
    Object.assign(nodes['shopping-state'] as object,next,{dataset:{csrf:'csrf'}});
    nodes['cart-notices']={};
    Object.assign(button,{replaceChildren:()=>{}});
    const createElement=()=>({content:{querySelector:(selector:string)=>selector==='#shopping-state'?next:{childNodes:[],getAttribute:()=> 'Cart, 1 item'}}});
    runInNewContext(shoppingScript,{crypto,document:{createElement,getElementById:(id:string)=>nodes[id]??null,querySelector:()=>null,querySelectorAll:()=>[],addEventListener:(name:string,run:(event:any)=>void)=>listeners.set(name,run),dispatchEvent:()=>{}},
      window:{matchMedia:()=>({matches:true}),addEventListener:()=>{},location:{reload:()=>reloads.push(1)}},CustomEvent:class{},setTimeout:()=>0,clearTimeout:()=>{},
      sessionStorage:{getItem:(key:string)=>stored.get(key)??null,setItem:(key:string,value:string)=>stored.set(key,value),removeItem:(key:string)=>stored.delete(key)},
      fetch:async(url:string,init:any)=>{if(init.body)requests.push(JSON.parse(init.body));return {ok:true,json:async()=>url==='/shopping/panel'?{cartButton:'',commerce:''}:answer};}});
    const add={dataset:{variant:'v-1',title:'Blue shirt',key:'k-1'},disabled:false,textContent:'Add to cart',hasAttribute:()=>false,classList:classes('add-button'),closest:(selector:string)=>selector==='button'?add:null} as any;
    return {drawer,button,toast,span,content,recover,reloads,requests,press:()=>press(),key:(key:string)=>listeners.get('keydown')!({key}),add:async()=>{listeners.get('click')!({target:add});await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));}};
  };
  const stored=new Map<string,string>();
  const page=load(stored);
  assert(!page.drawer.classList.contains('open'));
  page.press();assert(page.drawer.classList.contains('open'));assert.equal(page.button.attrs['aria-expanded'],'true');assert.equal(page.content.inert,true,'the page behind the drawer is switched off');
  page.key('Escape');assert(!page.drawer.classList.contains('open'));assert.equal(page.content.inert,false);
  await page.add();assert.equal(page.reloads.length,0);
  assert(!page.drawer.classList.contains('open'));assert.equal(page.toast.hidden,false);assert.equal(page.span.textContent,'Added to your cart');
  assert.equal(page.button.attrs['aria-label'],'Cart, 1 item');
  page.press();await page.add();assert.equal(page.reloads.length,0);
  assert(page.drawer.classList.contains('open'));assert.equal(page.toast.hidden,true);
  assert.equal(page.requests[1].expectedRevision,2);
  assert.notEqual(page.requests[0].key,page.requests[1].key);
  // An unknown outcome opens the drawer, because Recover is in it.
  const unsure=load(new Map(),{state:'pending',summary:'Outcome pending.'});await unsure.add();
  assert.equal(unsure.reloads.length,0);assert(unsure.drawer.classList.contains('open'));assert.equal(unsure.recover.hidden,false);
});

test('the first screen is the question, the composer and a few examples; the cart explains itself when it is empty',()=>{
  const page=renderShoppingPage([],'csrf',false,true);
  assert.match(page,/<main id="content" tabindex="-1" class="empty">/);assert.match(page,/<h1>What are you looking for today\?<\/h1>/);
  assert((page.match(/<button type="button" data-suggestion>/g)??[]).length>=3);
  assert.match(page,/Your cart is empty[\s\S]*Open a product, choose your options/);assert.doesNotMatch(page,/<footer|Refresh status/);
  const chat=renderShoppingPage([{role:'user',text:'hi'}],'csrf',false,true);
  assert.doesNotMatch(chat,/class="empty"|data-suggestion>|class="onboarding"/);
  // A cart that could not be read is said on the page too, because the drawer is closed.
  assert.match(renderShoppingPage([],'csrf',false,true,{unavailable:true}),/<p class="notice" role="status">Your cart could not be loaded/);
});

test('unavailable searches show a retry message without raw service text', () => {
  const response = { products: [], messages: [{ content: 'channel_disabled: internal details' }] };
  const page = renderShoppingPage([{ role: 'model', text: 'Try later.', results: [{ query: 'shirt', response }] }], 'csrf', false, true);
  assert.match(page, /access the catalog right now/);
  assert.doesNotMatch(page, /No products returned|internal details/);
});
test('buyer language follows each request, including category browsing without chat',async t=>{
  const {default:Fastify}=await import('fastify');
  const {buyerLocale,formatMoney}=await import('../packages/contracts/buyer-locale.ts');
  const {itemsSummary}=await import('../apps/mock-retailer/page.ts');
  const app=Fastify();
  buyerLocale(app);
  t.after(()=>app.close());
  app.get('/',async()=>renderShoppingPage([],'csrf',false,false));
  app.get('/handoff',async()=>renderShoppingPage([],'csrf',false,true,{checkouts:[{body:handoff,etag:'"1"'}]}));
  app.get('/items',async()=>itemsSummary([{title:'Cart',quantity:1,unitPrice:249000}]));
  const read=async(lang:string,url='/')=>(await app.inject({url,headers:{'accept-language':lang}})).body;
  const [vi,en,items]=await Promise.all([read('vi-VN,en;q=0.9'),read('en,vi;q=0.7'),read('vi','/items')]);
  assert.match(vi,/<html lang="vi"/);
  assert.match(vi,/id="browse-only"/);
  assert.match(vi,/Giỏ hàng của bạn/);
  assert.match(vi,/class="empty"/);
  assert.match(vi,/Danh mục/);
  assert.match(en,/Your cart/);
  const checkout=await read('vi','/handoff');
  assert.match(checkout,/Xác nhận đơn mô phỏng trên trang của shop/);
  assert.doesNotMatch(checkout,/Please confirm at the shop| each<|>Retailer</);
  assert.match(items,/Cart<\/span><span>249\.000\s₫/);
  // What the shopper wrote in wins over the browser's preference.
  const kept=await app.inject({url:'/',headers:{'accept-language':'en',cookie:'a=b; __Host-smo_lang=vi'}});
  assert.match(kept.body,/<html lang="vi"/);
  assert.match(formatMoney(0,'VND','vi'),/^0\s₫$/);
  assert.equal(formatMoney(1,'USD','vi'),'1 USD');
});
