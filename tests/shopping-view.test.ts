import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { catalogGroups, renderShoppingPage, shoppingScript } from '../apps/demo-client/shopping-view.ts';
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
  // The cart is one card: header with the item count, totals, and the checkouts inside it.
  assert.match(page,/<section id="shopping-state" class="cart-card"/);assert.match(page,/3 items from 2 shops/);
  assert.match(page,/<span class="pill pill-requires_escalation">Waiting for your confirmation<\/span>/);
  assert.match(page,/Shop subtotal: 280,000 VND/);
  assert.match(page,/Your order is split into 2 parts, one confirmation page per shop\. Confirm each page in turn\./);
  assert.match(page,/href="\/shopping\/handoff\/22222222-2222-4222-8222-222222222222"[^>]*>Open Street Style Shop · retailer page/);
  assert.match(page,/href="\/shopping\/handoff\/33333333-3333-4333-8333-333333333333"[^>]*>Open Fashion Depot 24h · retailer page/);
  // The client script turns checkout:<seller> into a checkout action for that seller.
  assert.match(shoppingScript,/action\.startsWith\('checkout:'\)/);
});

test('several shops: cart notices, one grand total, a bag badge and a way back to the shops still in the cart',()=>{
  const line=(id:string,seller:{id:string;name:string},price:number,quantity=1)=>({id,item:{id:'00000000-0000-4000-8000-00000000000'+id,title:'Item '+id,price},quantity,
    totals:[{type:'subtotal',amount:price*quantity},{type:'total',amount:price*quantity}],seller});
  const pho={id:'street-style',name:'Street Style Shop'},kho={id:'depot-24h',name:'Fashion Depot 24h'},official={id:'smo-official',name:'ShowMeOut Official'};
  const cartOf=(...lines:any[])=>({body:{id:'11111111-1111-4111-8111-111111111111',currency:'VND',line_items:lines,
    totals:[{type:'subtotal',amount:445000},{type:'total',amount:445000}],messages:[],discounts:{codes:[]}},etag:'"3"'});
  const checkout=(id:string,seller:{id:string;name:string},total:number)=>({body:{...handoff,id,line_items:[line('3',seller,total)],
    totals:[{type:'subtotal',amount:total},{type:'total',amount:total}]},etag:'"1"'});
  const render=(state:object)=>renderShoppingPage([],'csrf',false,true,state);

  // A cart holding two shops explains the split and counts its items on the bag in the header.
  const together=render({cart:cartOf(line('1',pho,140000,2),line('2',kho,165000))});
  assert.match(together,/Your cart has items from 2 shops\. Check out one shop on its own \(the other shops stay in the cart\), or all shops at once with one confirmation page per shop\./);
  assert.match(together,/<a class="cart-badge" href="#shopping-state"[^>]*>Cart <span class="count">3<\/span><\/a>/);
  assert.doesNotMatch(together,/View remaining cart/); // Nothing was split off yet.
  assert.doesNotMatch(together,/Grand total/);

  // One shop checked out, the other still in the cart: only that checkout has a retailer link, the rest is one click away.
  const one=render({cart:cartOf(line('2',kho,165000)),checkouts:[checkout('22222222-2222-4222-8222-222222222222',pho,280000)]});
  assert.equal((one.match(/\/shopping\/handoff\//g)??[]).length,1);
  assert.match(one,/The rest is still in your cart\./); assert.match(one,/<a class="remaining-cart" href="#cart-remaining">View remaining cart<\/a>/);
  assert.match(one,/<article class="owned-resource cart-body" id="cart-remaining">/);
  assert.doesNotMatch(one,/Your order is split into/); assert.doesNotMatch(one,/Grand total/);

  // Both shops checked out: one note and one grand total; nothing left in the cart to go back to.
  const both=render({checkouts:[checkout('22222222-2222-4222-8222-222222222222',pho,280000),checkout('33333333-3333-4333-8333-333333333333',official,150000)]});
  assert.equal((both.match(/\/shopping\/handoff\//g)??[]).length,2);
  assert.match(both,/Your order is split into 2 parts/); assert.match(both,/Grand total[\s\S]{0,60}430,000 VND/);
  assert.doesNotMatch(both,/View remaining cart/); assert.doesNotMatch(both,/class="cart-badge"[^>]*>Cart <span/);
});

test('each query has a labelled keyboard scroll region, including single and empty results',()=>{
  const page=renderShoppingPage([{role:'model',text:'Visible answer.',results:[{query:'shirt <script>label</script>',response:found},{query:'empty',response:{products:[]}}]}],'csrf',false,true);
  const regions=[...page.matchAll(/<div class="product-rail"[^>]*>/g)].map(match=>match[0]);
  assert.equal(regions.length,2);assert(regions.every(region=>region.includes('tabindex="0"')&&region.includes('role="region"')));
  assert.match(regions[0]!,/aria-label="Products for shirt &lt;script&gt;label&lt;\/script&gt;"/);
  assert.match(regions[1]!,/aria-label="Products for empty"/);
  assert.match(page,/No products returned/);assert.match(page,/Other sizes and sellers/);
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
  assert.match(disclosures[0]!,/4 reads/);assert.match(disclosures[1]!,/1 read</);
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
  assert.equal((shoppingScript.match(/Working on your message…/g)??[]).length,1);
});

test('hosted handoff preserves the shop with safe announced tab navigation', () => {
  const page = renderShoppingPage([], 'csrf', false, true, {checkout:{body:handoff}});
  const link = page.match(/<a href="\/shopping\/handoff\/[^\"]+"[^>]*>/)?.[0];
  assert(link);assert.match(link,/target="_blank"/);assert.match(link,/rel="noopener noreferrer"/);
  assert.match(page,/new tab/);assert.match(page,/Ctrl\+W/);assert.match(page,/then refresh retailer status/);
  assert(!page.includes(handoff.continue_url));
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
  const target={matches:(selector:string)=>selector==='.product-rail .detail-button',scrollIntoView:(options:unknown)=>requests.push(options)};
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
  assert.match(shoppingScript,/getElementById\('chat-scroll'\)/);assert.doesNotMatch(shoppingScript,/scrollTop=chatScroll\.scrollHeight/,'a reload must not jump to the bottom, past the answer');assert.match(shoppingScript,/sessionStorage\.setItem\(SCROLL,'cart'\)/);assert.match(shoppingScript,/message\.user/);
});

test('a product detail has one Add to cart per offer: picking an offer adds it straight away; unavailable offers cannot be added',()=>{
  const page=renderShoppingPage([{role:'model',text:'Here.',results:[{query:'shirt',response:found}]}],'csrf',false,true);
  assert.doesNotMatch(page,/select-button|Select offer|type="radio"/);
  const offers=catalogGroups([{query:'shirt',response:found}])[0]!.products[0]!.variants;
  for(const offer of offers){
    const button=new RegExp('<button class="add-button" data-variant="'+offer.id+'"[^>]*aria-label="Add [^"]+ to cart"'+(offer.selectable?'':' disabled')+'>Add to cart</button>');
    assert.match(page,button);
  }
  assert.match(shoppingScript,/button\.dataset\.variant/);
});

test('a product card adds its first available offer in one tap; Enter in a cart field updates the cart instead of checking out',()=>{
  const page=renderShoppingPage([{role:'model',text:'Here',results:[{query:'tee',response:found}]}],'csrf',false,true);
  const rail=page.slice(page.indexOf('class="product-rail"'));
  assert.match(rail,/<button class="add-button quick-add" data-variant="[^"]+" data-title="[^"]+" data-key="[^"]+" aria-label="Add [^"]+ to cart"/);
  assert.match(rail,/class="quick-offer"/);
  assert.match(shoppingScript,/event\.key!=='Enter'[^}]*preventDefault\(\);const update=form\.querySelector\('\[value=update\]'\);if\(update\)form\.requestSubmit\(update\)/);
});

// The cart panel polls a checkout that waits for the shopper's confirmation on the retailer page, and reloads once its status has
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
  runInNewContext(shoppingScript, { document, window: { location: { reload: () => reloads.push(1), assign: () => {} }, addEventListener: () => {} },
    sessionStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value), removeItem: (key: string) => stored.delete(key) },
    setInterval: (run: () => void) => timers.push(run), fetch: async (url: string) => { fetched.push(url); return { ok: true, json: async () => ({ checkouts: options.answer }) }; },
    requestAnimationFrame: () => 0 });
  const poll = async () => { for (const run of timers) run(); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve)); };
  return { poll, reloads, fetched, stored, timers, listeners, document };
}
test('a checkout paid on the retailer page reloads the cart panel by itself', async () => {
  const page = pollingPage({ answer: [{ id: 'c-1', status: 'completed' }] });
  assert.equal(page.timers.length, 1);
  await page.poll();
  assert.deepEqual(page.fetched, ['/shopping/status']); assert.equal(page.reloads.length, 1); assert.equal(page.stored.get('shopping-scroll'), 'cart');
  // Back in this tab after paying: checked right away, not after the next tick.
  const back = pollingPage({ answer: [{ id: 'c-1', status: 'canceled' }] });
  back.listeners.get('visibilitychange')!(); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve));
  assert.equal(back.reloads.length, 1);
});
test('the cart panel does not reload while nothing changed, the tab is hidden, or the shopper is typing or editing', async () => {
  const same = pollingPage({ answer: [{ id: 'c-1', status: 'requires_escalation' }] }); await same.poll();
  assert.equal(same.fetched.length, 1); assert.equal(same.reloads.length, 0);
  const unknown = pollingPage({ answer: [] }); await unknown.poll(); assert.equal(unknown.reloads.length, 0, 'a checkout the poll could not read is left as it is');
  const hidden = pollingPage({ answer: [{ id: 'c-1', status: 'completed' }], hidden: true }); await hidden.poll();
  assert.equal(hidden.fetched.length, 0); assert.equal(hidden.reloads.length, 0);
  const typing = pollingPage({ answer: [{ id: 'c-1', status: 'completed' }], typed: 'do you have a red cap' }); await typing.poll(); assert.equal(typing.reloads.length, 0);
  const editing = pollingPage({ answer: [{ id: 'c-1', status: 'completed' }], dirty: true }); await editing.poll(); assert.equal(editing.reloads.length, 0);
});
