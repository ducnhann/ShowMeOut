import test from 'node:test';
import assert from 'node:assert/strict';
import { cartView, checkoutView, operationView, productsView, productView, viewOutputSchema } from '../apps/api/mcp-app.ts';

import { FakeNode, mountView, tick, type Posted } from './fixtures/view-harness.ts';
import { mcpAppHtml } from '../apps/api/mcp-app-view.ts';
import { viewVi } from '../apps/api/mcp-app-view-vi.ts';
import { shopCategoryLabels, shopCategoryNames } from '../packages/contracts/product-art.ts';
import { platformPolicy, platformPolicyLead, platformPolicyTitle, platformPolicyVersion } from '../packages/contracts/platform-policy.ts';

// The view is one static page, so its category list is spelled out there; it must stay equal to the one the server filters by.
test('MCP App view: its category list is the shop\'s own list', () => {
  const names = /var CATEGORY_NAMES = (\[[^\]]*\])/.exec(mcpAppHtml)?.[1];
  const labels = /var CATEGORY_LABELS = (\{[^}]*\})/.exec(mcpAppHtml)?.[1];
  assert(names && labels, 'the view declares both lists');
  assert.deepEqual(JSON.parse(names.replace(/'/g, '"')), [...shopCategoryNames]);
  assert.deepEqual(JSON.parse(labels.replace(/'/g, '"').replace(/(\w+):/g, '"$1":')), shopCategoryLabels);
});

const last = (posted: Posted[], method: string) => [...posted].reverse().find(message => message.method === method)!;

test('MCP App view: handshake, loading without keeping the session, and readable tool errors', async () => {
  const view = mountView();
  assert.equal(view.posted[0]?.method, 'ui/initialize');
  view.reply('ui/initialize', { hostContext: { theme: 'dark' } }); await tick();
  assert(view.posted.some(message => message.method === 'ui/notifications/initialized'));
  assert.equal(view.root.attributes['data-theme'], 'dark');
  view.notify('ui/notifications/host-context-changed', { theme: 'light' });
  assert.equal(view.root.attributes['data-theme'], 'light');

  const session = 'S'.repeat(43);
  view.notify('ui/notifications/tool-input', { arguments: { query: 'tee', shoppingSession: session } });
  assert.match(view.text(), /Searching for "tee"/); assert(!view.text().includes(session));

  view.notify('ui/notifications/tool-result', { isError: true, content: [{ type: 'text', text: 'ownership_denied' }] });
  assert.match(view.text(), /Could not complete this/); assert.match(view.text(), /does not belong to the current shopping session/);
  // A late tool-input must not replace the result already shown.
  view.notify('ui/notifications/tool-input', { arguments: { query: 'khac' } }); assert(!view.text().includes('khac'));

  view.notify('ui/notifications/tool-result', { isError: true, content: [{ type: 'text', text: 'brand_new_code' }] });
  assert.match(view.text(), /error code: brand_new_code/);
  view.notify('ui/notifications/tool-result', { isError: true, content: [{ type: 'text', text: 'Input validation error: <b>x</b>' }] });
  assert.match(view.text(), /Invalid request/); assert(!view.text().includes('<b>'));

  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'status', state: 'failed', error: 'variant_unavailable' } });
  assert.match(view.text(), /out of stock or its price is not up to date/);
});

const SESSION = 'S'.repeat(43);
const ITEM = '11111111-1111-4111-8111-111111111111';
const CART = '33333333-3333-4333-8333-333333333333';
const products = { v: 1, kind: 'products', items: [
  { id: ITEM, title: 'Tee', priceMinor: 150000, currency: 'VND', availability: 'in_stock', snapshotFresh: true },
  { id: '22222222-2222-4222-8222-222222222222', title: 'Cũ', priceMinor: null, currency: 'VND', availability: 'unknown', snapshotFresh: false }] };
const cartOf = (lines: Record<string, unknown>[], extra: Record<string, unknown> = {}) => {
  const items = lines.map(line => ({ variantId: 'shirt-01-M', title: 'Tee', unitPrice: 150000, ...line })) as unknown as { quantity: number; unitPrice: number }[];
  const subtotal = items.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  return { v: 1, kind: 'cart', cart: { id: CART, status: 'active', revision: 1, currency: 'VND', subtotal, discount: 0, total: subtotal, items, vouchers: [], ...extra } };
};
type View = ReturnType<typeof mountView>;
const ok = (view: View, structured?: unknown, text = '{}') =>
  view.reply('tools/call', { content: [{ type: 'text', text }], ...(structured ? { structuredContent: structured } : {}) });
const nextCall = async (view: View, name: string) => {
  await tick(); const call = last(view.posted, 'tools/call');
  assert.equal(call.params!.name, name);
  // The view runs in its own realm; a JSON round trip makes its objects comparable with deepStrictEqual.
  return JSON.parse(JSON.stringify(call.params!.arguments)) as Record<string, any>;
};
const button = (view: View, label: string) => view.app.find(node => node.tag === 'button' && (node.attributes['aria-label'] === label || node.textContent === label))!;
const all = (view: View, match: (node: FakeNode) => boolean) => { const found: FakeNode[] = []; view.app.find(node => { if (match(node)) found.push(node); return false; }); return found; };
const cards = (view: View) => all(view, node => node.className === 'product-card');
// Opens a product card (its detail screen), picks a quantity and adds it to the cart.
const openCard = (view: View, index = 0) => cards(view)[index]!.fire('click');
const addTo = (view: View, qty = 1) => { for (let n = 1; n < qty; n++) button(view, 'One more').fire('click'); button(view, 'Add to cart').fire('click'); };
const addCard = (view: View, qty = 1, index = 0) => { openCard(view, index); addTo(view, qty); };
const connected = async (view: View) => {
  view.reply('ui/initialize', { hostCapabilities: { serverTools: {}, updateModelContext: {} }, hostContext: {} }); await tick();
};

test('MCP App view: cancelled, empty and product list; a stale snapshot cannot be added', async () => {
  const view = mountView();
  view.reply('ui/initialize', {}); await tick();
  view.notify('ui/notifications/tool-cancelled', { reason: 'user' });
  assert.match(view.text(), /was canceled/);
  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'products', items: [] } });
  assert.match(view.text(), /No matching products/);
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  assert.match(view.text(), /Search results \(2\)/); assert.match(view.text(), /Not confirmed/);
  assert.equal(cards(view).length, 2);
  openCard(view, 1); // The stale card opens, but nothing can be added from it.
  assert.equal(button(view, 'Add to cart').disabled, true); assert.equal(button(view, 'Buy now').disabled, true);
  button(view, 'Back').fire('click'); openCard(view, 0);
  assert.equal(button(view, 'Add to cart').disabled, false);
});

test('MCP App view: an offer without a current price sends the shopper to the shop, and never shows or sells an old price', async () => {
  const offer = <T extends object>(id: string, seller: string, extra: T) => ({ id, title: 'Áo thun', productId: 'p', currency: 'VND', seller: { id: seller, name: seller }, ...extra });
  const stale = offer('22222222-2222-4222-8222-222222222222', 'Shop Cũ', { priceMinor: 99000, availability: 'in_stock', snapshotFresh: false, retailerUrl: 'https://old.example/p/1' });
  const fresh = offer(ITEM, 'Shop Mới', { priceMinor: 150000, availability: 'in_stock', snapshotFresh: true, retailerUrl: 'https://new.example/p/1' });
  // The server side keeps the old amount out and gives the link only where it is needed.
  const built = productsView([stale, fresh]) as { items: Record<string, unknown>[] };
  assert.equal(built.items[0]!.priceMinor, null); assert.equal(built.items[0]!.retailerUrl, 'https://old.example/p/1');
  assert(!('retailerUrl' in built.items[1]!));
  assert(!('retailerUrl' in (productsView([{ ...stale, retailerUrl: 'http://old.example' }]) as typeof built).items[0]!));
  viewOutputSchema.parse(built);
  assert(!mcpAppHtml.includes('https://')); // The page itself still names no address.

  const only = mountView(); await connected(only);
  only.notify('ui/notifications/tool-result', { structuredContent: productsView([stale]) });
  assert.match(only.text(), /See the price at the shop/); assert.doesNotMatch(only.text(), /99,000|No price yet/);
  openCard(only);
  assert.equal(button(only, 'Add to cart').disabled, true); assert.equal(button(only, 'Buy now').disabled, true);
  button(only, 'See the price at the shop').fire('click'); await tick();
  assert.equal(last(only.posted, 'ui/open-link').params!.url, 'https://old.example/p/1');

  // Among several shops the card's lowest price counts current offers only, and the other shop has a link in place of a price.
  const both = mountView(); await connected(both);
  both.notify('ui/notifications/tool-result', { structuredContent: built });
  assert.match(cards(both)[0]!.textContent, /150,000 VND/); assert.doesNotMatch(cards(both)[0]!.textContent, /From|99,000/);
  openCard(both);
  assert.match(both.text(), /from 150,000 VND/); assert.doesNotMatch(both.text(), /99,000/);
  button(both, 'See the price at the shop').fire('click'); await tick();
  assert.equal(last(both.posted, 'ui/open-link').params!.url, 'https://old.example/p/1');
});

test('MCP App view: "Add to cart" adds to the cart directly, then edits it in place without chat messages', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  addCard(view, 3);
  // No session yet: the view starts one, reads its open cart (none), then prepares and executes one operation.
  assert.deepEqual(await nextCall(view, 'start_shopping_session'), {});
  ok(view, undefined, JSON.stringify({ shoppingSession: SESSION }));
  assert.deepEqual(await nextCall(view, 'get_active_cart'), { shoppingSession: SESSION });
  ok(view, { v: 1, kind: 'cart' }, JSON.stringify({ cart: null }));
  const prepare = await nextCall(view, 'prepare_mutation');
  assert.equal(prepare.shoppingSession, SESSION); assert.match(prepare.operationId, /^[0-9a-f-]{36}$/);
  assert.deepEqual({ type: prepare.type, items: prepare.items }, { type: 'create_cart', items: [{ variantId: ITEM, quantity: 3 }] });
  ok(view);
  const execute = await nextCall(view, 'execute_mutation');
  assert.deepEqual(execute, { shoppingSession: SESSION, id: prepare.operationId });
  ok(view, cartOf([{ quantity: 3, catalogId: ITEM }])); await tick();
  assert.match(view.text(), /Cart/); assert.match(view.text(), /450[.,\s ]?000/);
  assert(!view.posted.some(message => message.method === 'ui/message')); // Nothing is typed into the chat.
  // Claude is told about the session and cart through the model context, not through a message.
  const context = last(view.posted, 'ui/update-model-context').params!.content[0].text as string;
  assert(context.includes(SESSION)); assert(context.includes(CART));

  button(view, 'Increase quantity of Tee').fire('click');
  const edit = await nextCall(view, 'prepare_mutation');
  assert.deepEqual({ type: edit.type, cartId: edit.cartId, expectedRevision: edit.expectedRevision, items: edit.items },
    { type: 'replace_cart', cartId: CART, expectedRevision: 1, items: [{ variantId: ITEM, quantity: 4 }] });
  assert.notEqual(edit.operationId, prepare.operationId);
  ok(view); await nextCall(view, 'execute_mutation');
  ok(view, { ...cartOf([{ quantity: 4, catalogId: ITEM }]), cart: { ...cartOf([{ quantity: 4, catalogId: ITEM }]).cart, revision: 2 } }); await tick();
  assert.match(view.text(), /revision 2/); assert.match(view.text(), /600[.,\s ]?000/);

  // Removing the last line cancels the cart instead of sending an empty replace_cart.
  button(view, 'Remove Tee').fire('click');
  const cancel = await nextCall(view, 'prepare_mutation');
  assert.deepEqual({ type: cancel.type, cartId: cancel.cartId, expectedRevision: cancel.expectedRevision }, { type: 'cancel_cart', cartId: CART, expectedRevision: 2 });
  assert(!('items' in cancel));
});

test('MCP App view: a session from Claude is reused, and added products merge into the open cart', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { query: 'tee', shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 2, catalogId: ITEM }]) });
  assert(button(view, 'Back to shop')); // Every screen can go back to the shop, even with no results to return to.
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 2, catalogId: ITEM }]) });
  button(view, 'Back to shop').fire('click');
  addCard(view, 2);
  // No start_shopping_session: Claude's session is adopted. The open cart is read from the retailer, not taken from memory.
  assert.deepEqual(await nextCall(view, 'get_active_cart'), { shoppingSession: SESSION });
  ok(view, cartOf([{ quantity: 2, catalogId: ITEM }]));
  const prepare = await nextCall(view, 'prepare_mutation');
  assert.equal(prepare.shoppingSession, SESSION); assert.equal(prepare.type, 'replace_cart');
  assert.deepEqual(prepare.items, [{ variantId: ITEM, quantity: 4 }]);
  ok(view); await nextCall(view, 'execute_mutation');
  ok(view, cartOf([{ quantity: 4, catalogId: ITEM }])); await tick();
  assert(!(last(view.posted, 'ui/update-model-context').params!.content[0].text as string).includes(SESSION)); // Claude already has it.
});

test('MCP App view: voucher, checkout, and an uncertain execution is recovered instead of repeated', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 1, catalogId: ITEM }], { vouchers: [{ code: 'OLD', status: 'accepted' }, { code: 'BAD', status: 'rejected' }] }) });
  assert.match(view.text(), /Applied/); assert.match(view.text(), /Rejected/);
  const code = view.app.find(node => node.type === 'text')!; code.value = ' NEW10 ';
  button(view, 'Apply code').fire('click');
  const vouchers = await nextCall(view, 'prepare_mutation');
  assert.deepEqual({ type: vouchers.type, codes: vouchers.codes }, { type: 'set_vouchers', codes: ['OLD', 'NEW10'] });
  ok(view); await nextCall(view, 'execute_mutation');
  ok(view, { v: 1, kind: 'status', state: 'unknown' }); // Neither a cart nor a checkout came back.
  await tick(); assert.match(view.text(), /Status: unknown/);

  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 1, catalogId: ITEM }]) });
  button(view, 'Create checkout').fire('click');
  const checkoutPrepare = await nextCall(view, 'prepare_mutation'); assert.equal(checkoutPrepare.type, 'create_checkout');
  ok(view);
  const executed = await nextCall(view, 'execute_mutation');
  // The host lost the answer: the view must recover this operation, never prepare a new one.
  view.reply('tools/call', undefined, { code: -32000, message: 'connection lost' }); await tick();
  assert.match(view.text(), /The outcome is not known yet/);
  const preparedBefore = view.posted.filter(message => message.method === 'tools/call' && message.params!.name === 'prepare_mutation').length;
  button(view, 'Check again').fire('click');
  assert.deepEqual(await nextCall(view, 'recover_mutation'), { shoppingSession: SESSION, id: executed.id });
  const continueUrl = 'https://retailer.example/checkout/continue?token=t';
  ok(view, { v: 1, kind: 'checkout', checkout: { id: ITEM, status: 'requires_buyer', total: 150000, currency: 'VND', expiresAt: '2026-10-12T10:00:00Z', continueUrl } }); await tick();
  assert.equal(view.posted.filter(message => message.method === 'tools/call' && message.params!.name === 'prepare_mutation').length, preparedBefore);
  button(view, 'Open the confirmation page of the retailer').fire('click');
  assert.equal(last(view.posted, 'ui/open-link').params!.url, continueUrl);
  view.reply('ui/open-link', {}); await tick();
  button(view, 'Already confirmed? Check order status').fire('click');
  assert.deepEqual(await nextCall(view, 'get_checkout'), { shoppingSession: SESSION, id: ITEM });

  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'checkout',
    checkout: { id: ITEM, status: 'requires_buyer', total: 1, currency: 'VND', expiresAt: '2026-10-12T10:00:00Z', continueUrl: 'javascript:alert(1)' } } });
  assert.equal(button(view, 'Open the confirmation page of the retailer'), undefined); // Only https handoff links get a button.
});

test('MCP App view: tool errors are shown in words, and a conflict reloads the cart', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 1, catalogId: ITEM }]) });
  button(view, 'Increase quantity of Tee').fire('click');
  await nextCall(view, 'prepare_mutation');
  view.reply('tools/call', { isError: true, content: [{ type: 'text', text: 'variant_unavailable' }] }); await tick();
  assert.match(view.text(), /out of stock or its price is not up to date/);
  button(view, 'Increase quantity of Tee').fire('click');
  await nextCall(view, 'prepare_mutation'); ok(view);
  await nextCall(view, 'execute_mutation');
  // The retailer refused the edit made against an old revision: the view shows the current cart instead of retrying the edit.
  ok(view, { v: 1, kind: 'status', state: 'failed_confirmed', error: 'revision_conflict' });
  assert.deepEqual(await nextCall(view, 'get_active_cart'), { shoppingSession: SESSION });
  ok(view, cartOf([{ quantity: 5, catalogId: ITEM }])); await tick();
  assert.match(view.text(), /was reloaded/); assert.match(view.text(), /750[.,\s ]?000/);
});

test('MCP App view: without catalog ids or tool proxying it falls back to a message, then to copyable text', async () => {
  const noIds = mountView(); await connected(noIds);
  noIds.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  noIds.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 1 }]) });
  assert.equal(button(noIds, 'Increase quantity of Tee'), undefined); // Cannot send replace_cart without canonical ids.
  assert.match(noIds.text(), /message Claude/);

  const view = mountView(); view.reply('ui/initialize', {}); await tick(); // Host did not advertise serverTools.
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  addCard(view, 3);
  await nextCall(view, 'start_shopping_session');
  view.reply('tools/call', undefined, { code: -32601, message: 'Method not found' }); await tick();
  const sent = last(view.posted, 'ui/message');
  assert.match(sent.params!.content[0].text, new RegExp('3 × Tee \\(variantId: ' + ITEM + '\\)'));
  view.reply('ui/message', {}); await tick();
  assert.match(view.text(), /Claude was asked to do it/);
  const calls = view.posted.filter(message => message.method === 'tools/call').length;
  addTo(view, 1); // The host is now known not to proxy tools: no further tools/call attempts.
  assert.equal(view.posted.filter(message => message.method === 'tools/call').length, calls);
  view.reply('ui/message', undefined, { code: -32601, message: 'unsupported' }); await tick();
  assert.match(view.text(), /Copy the text below/);
});

const PANTS = '44444444-4444-4444-8444-444444444444';
const grouped = { v: 1, kind: 'products', items: [products.items[0], { ...products.items[0], id: PANTS, title: 'Jeans' }],
  groups: [{ query: 'tee', itemIds: [ITEM] }, { query: 'jeans', itemIds: [PANTS, ITEM] }] };
const revised = (lines: Record<string, unknown>[], revision: number) => ({ ...cartOf(lines), cart: { ...cartOf(lines).cart, revision } });

test('MCP App view: chips take their colours from the host theme, so neither theme hides them', () => {
  const styles = mcpAppHtml.slice(mcpAppHtml.indexOf('button.chip{'), mcpAppHtml.indexOf('button.chip.ghost:hover'));
  // No fixed colour: light text on a fixed light chip was invisible in the dark theme.
  assert(!/#[0-9a-f]{3,6}/i.test(styles), 'chips use theme variables only: ' + styles);
  assert.match(styles, /button\.chip\{background:var\(--soft\);border-color:var\(--line\);color:var\(--ink\)/);
  assert.match(styles, /button\.chip\.on\{background:var\(--ink\);border-color:var\(--ink\);color:var\(--paper\)/);
  assert.match(styles, /button\.chip:hover/);
});

test('MCP App view: an empty result names the categories it was limited to and offers the whole shop', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { query: 'sweater', categories: ['dresses', 'socks'], shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'products', items: [] } });
  assert.match(view.text(), /No matching products for "sweater" in Dresses & skirts and Socks\./);
  assert.match(view.text(), /The search was limited to those categories/);
  button(view, 'Search every category').fire('click');
  const again = await nextCall(view, 'search_products');
  assert.equal(again.categories, undefined, 'the filter is dropped');
  assert.equal(again.query, 'sweater', 'the words are kept');
});

test('MCP App view: category chips filter the shop, add up and can be cleared; typed words drop them', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { query: 'tee', shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  // The same six categories as every other surface, offered under the search box.
  assert.deepEqual(shopCategoryNames.map(name => shopCategoryLabels[name]).filter(label => view.text().includes(label)).length, 6);
  button(view, 'Show only Shoes').fire('click');
  const first = await nextCall(view, 'search_products');
  assert.deepEqual(first.categories, ['shoes']); assert.equal(first.query, 'tee');
  ok(view, products); await tick();
  // Chosen kinds stay on: a second kind adds to the filter.
  button(view, 'Show only Socks').fire('click');
  assert.deepEqual((await nextCall(view, 'search_products')).categories, ['shoes', 'socks']);
  ok(view, products); await tick();
  assert.equal(button(view, 'Stop showing only Shoes').attributes['aria-pressed'], 'true');
  // Clearing drops the filter, and a search by category alone needs no words at all.
  button(view, 'Clear the category filter').fire('click');
  const cleared = await nextCall(view, 'search_products');
  assert.equal(cleared.categories, undefined);
  ok(view, products); await tick();
  button(view, 'Show only Dresses & skirts').fire('click');
  await nextCall(view, 'search_products'); ok(view, products); await tick();
  // Nothing typed, one category on: the search browses that category.
  (view.app.find(node => node.tag === 'input')!).value = '';
  button(view, 'Search').fire('click');
  const browse = await nextCall(view, 'search_products');
  assert.deepEqual(browse.categories, ['dresses']); assert.equal(browse.query, undefined); assert.equal(browse.queries, undefined);
  ok(view, products); await tick();
  // New words search the whole shop: the filter of the last search is dropped without the shopper clearing it.
  (view.app.find(node => node.tag === 'input')!).value = 'polo';
  button(view, 'Search').fire('click');
  assert.deepEqual(await nextCall(view, 'search_products'), { query: 'polo', shoppingSession: SESSION });
  ok(view, products); await tick();
  assert.equal(button(view, 'Show only Dresses & skirts').attributes['aria-pressed'], 'false');
});

test('MCP App view: the ShowMeOut terms are part of the page, with no shop policy and no tool call', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { query: 'tee', shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  const before = view.posted.filter(message => message.method === 'tools/call').length;
  button(view, 'Read the ShowMeOut terms').fire('click'); await tick();
  assert.equal(view.posted.filter(message => message.method === 'tools/call').length, before, 'the terms need no tool call');
  for (const section of platformPolicy) assert.match(view.text(), new RegExp(section.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(view.text(), new RegExp(platformPolicy[0]!.lines[0]!.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(view.text(), /that shop’s checkout page/);
  assert(!view.text().includes('Questions this shop answers'), 'a shop\'s own policy is not shown here');
  button(view, 'Back to shop').fire('click');
  assert.match(view.text(), /ShowMeOut terms/, 'the way back to the terms stays on the shop page');
});

test('MCP App view: every screen offers one list of categories, in the same place and style', async () => {
  const view = mountView(); await connected(view);
  const chips = () => shopCategoryNames.map(name => all(view, node => node.attributes['aria-label'] === `Show only ${shopCategoryLabels[name]}`).length === 1);
  const place = () => view.app.children.findIndex(node => node.className === 'category-box') - view.app.children.findIndex(node => node.className === 'form search');
  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'cart' } });
  button(view, 'Back to shop').fire('click');
  for (const screen of ['shop', 'results', 'empty']) {
    if (screen !== 'shop') view.notify('ui/notifications/tool-result', { structuredContent: screen === 'results' ? products : { v: 1, kind: 'products', items: [] } });
    assert(chips().every(Boolean), screen); assert.equal(place(), 1, screen);
    assert.equal(all(view, node => node.className.split(' ')[0] === 'chip').length, shopCategoryNames.length, `${screen}: no second list`);
  }
});

test('MCP App view: the whole card is in the language the shopper writes in', async () => {
  // Vietnamese words in Claude's call, with an English host.
  const view = mountView(); view.reply('ui/initialize', { hostCapabilities: { serverTools: {} }, hostContext: { locale: 'en-US' } }); await tick();
  view.notify('ui/notifications/tool-input', { arguments: { query: 'áo thun', shoppingSession: SESSION } });
  assert.match(view.text(), /Đang tìm "áo thun"/); assert.equal(view.root.attributes.lang, 'vi');
  view.notify('ui/notifications/tool-result', { structuredContent: polo() });
  assert.match(view.text(), /Kết quả tìm kiếm \(1\).*Danh mục.*Váy và đầm/);
  assert.doesNotMatch(view.text(), /Search|Categories|Dresses|VND|reviews|From /);
  // An English sentence typed here switches it; a word both languages use does not.
  const type = async (text: string) => { view.app.find(node => node.tag === 'input')!.value = text; button(view, view.root.attributes.lang === 'vi' ? 'Tìm' : 'Search').fire('click'); await nextCall(view, 'search_products'); ok(view, polo()); await tick(); };
  await type('polo'); assert.equal(view.root.attributes.lang, 'vi');
  await type('polo shirts for men'); assert.equal(view.root.attributes.lang, 'en'); assert.match(view.text(), /Search results/);
  // The language Claude states wins over English search words; without any words the host's locale decides.
  const told = mountView(); await connected(told);
  told.notify('ui/notifications/tool-input', { arguments: { query: 'tee', language: 'vi' } }); assert.match(told.text(), /Đang tìm/);
  const host = mountView(); host.reply('ui/initialize', { hostContext: { locale: 'vi-VN' } }); await tick();
  host.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'cart' } }); assert.match(host.text(), /Giỏ hàng/);
});

test('MCP App view: every text of the card has its Vietnamese', () => {
  const script = /<script>([\s\S]*)<\/script>/.exec(mcpAppHtml)![1]!;
  const read = (text: string) => text.replace(/\\'/g, "'");
  const used = [...script.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map(match => read(match[1]!)).filter(text => text !== '{n} ');
  for (const [, word] of script.matchAll(/\bplural\([^,]+, '(\w+)'\)/g)) used.push(`{n} ${word}`, `{n} ${word}s`);
  for (const name of ['CART_STATUS', 'CHECKOUT_STATUS', 'ERRORS', 'CATEGORY_LABELS']) {
    const block = new RegExp(`var ${name} = \\{([\\s\\S]*?)\\};`).exec(script)![1]!;
    used.push(...[...block.matchAll(/: '((?:[^'\\]|\\.)*)'/g)].map(match => read(match[1]!)));
  }
  assert(used.length > 180, String(used.length));
  assert.deepEqual([...new Set(used)].filter(text => !Object.hasOwn(viewVi, text)), []);
  const slots = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  for (const [en, vi] of Object.entries(viewVi)) assert.deepEqual(slots(vi), slots(en), en);
});

// The view is one static page, so the terms are written into it; they must stay equal to the ones the web agent shows.
test('MCP App view: its copy of the terms is the repository\'s copy', () => {
  const block = /var PLATFORM_POLICY = (\{.*?\});\n/.exec(mcpAppHtml)?.[1];
  assert(block, 'the view carries the terms');
  const held = JSON.parse(block) as { title: string; lead: string; version: string; sections: { title: string; lines: string[] }[] };
  assert.equal(held.title, platformPolicyTitle); assert.equal(held.lead, platformPolicyLead); assert.equal(held.version, platformPolicyVersion);
  assert.deepEqual(held.sections, platformPolicy.map(section => ({ title: section.title, lines: section.lines })));
});

test('MCP App view: a search Claude is running says the request arrived and an answer is coming', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { query: 'tee', categories: ['shoes', 'nonsense'], shoppingSession: SESSION } });
  assert.match(view.text(), /Searching for "tee"/);
  // Three dots, hidden from screen readers (the sentence already says it), and only the shop's real categories are adopted.
  const dots = all(view, node => node.className === 'working')[0];
  assert(dots, 'the working indicator is shown');
  assert.equal(dots.attributes['aria-hidden'], 'true');
  assert.equal(dots.children.filter(child => child.tag === 'i').length, 3);
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  assert.equal(all(view, node => node.className === 'working').length, 0, 'it goes away with the answer');
  assert.equal(button(view, 'Stop showing only Shoes').attributes['aria-pressed'], 'true');
  assert(!view.text().includes('nonsense'));
});

test('MCP App view: a multi-query search is one grouped result, and adding from both rows keeps one cart', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { queries: ['tee', 'jeans'], shoppingSession: SESSION } });
  assert.match(view.text(), /Searching for "tee", "jeans"/);
  view.notify('ui/notifications/tool-result', { structuredContent: grouped });
  assert.match(view.text(), /Results for "tee" \(1\)/); assert.match(view.text(), /Results for "jeans" \(1\)/); // ITEM is shown once.
  assert.equal(cards(view).length, 2);
  addCard(view, 1, 0);
  await nextCall(view, 'get_active_cart'); ok(view, { v: 1, kind: 'cart' });
  assert.deepEqual((await nextCall(view, 'prepare_mutation')).items, [{ variantId: ITEM, quantity: 1 }]);
  ok(view); await nextCall(view, 'execute_mutation');
  ok(view, cartOf([{ quantity: 1, catalogId: ITEM }])); await tick();
  // Back to the same result, the second row's product goes into the cart that now exists.
  button(view, 'Back to shop').fire('click');
  addCard(view, 1, 1);
  await nextCall(view, 'get_active_cart'); ok(view, cartOf([{ quantity: 1, catalogId: ITEM }]));
  const merge = await nextCall(view, 'prepare_mutation');
  assert.deepEqual({ type: merge.type, cartId: merge.cartId, items: merge.items },
    { type: 'replace_cart', cartId: CART, items: [{ variantId: ITEM, quantity: 1 }, { variantId: PANTS, quantity: 1 }] });
});

test('MCP App view: an add that races another change reads the open cart again and merges into it', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { query: 'jeans', shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: grouped });
  addCard(view, 1, 1);
  // Another view created the cart meanwhile: the server refuses a second cart for this session.
  await nextCall(view, 'get_active_cart'); ok(view, { v: 1, kind: 'cart' });
  assert.equal((await nextCall(view, 'prepare_mutation')).type, 'create_cart');
  view.reply('tools/call', { isError: true, content: [{ type: 'text', text: 'active_cart_exists' }] });
  await nextCall(view, 'get_active_cart'); ok(view, cartOf([{ quantity: 1, catalogId: ITEM }]));
  const merge = await nextCall(view, 'prepare_mutation');
  assert.deepEqual({ type: merge.type, cartId: merge.cartId, expectedRevision: merge.expectedRevision, items: merge.items },
    { type: 'replace_cart', cartId: CART, expectedRevision: 1, items: [{ variantId: ITEM, quantity: 1 }, { variantId: PANTS, quantity: 1 }] });
  ok(view); await nextCall(view, 'execute_mutation');
  // The cart changed again before execution: the retailer confirms the conflict, the view rereads and retries once more.
  ok(view, { v: 1, kind: 'status', state: 'failed_confirmed', error: 'revision_conflict' });
  await nextCall(view, 'get_active_cart'); ok(view, revised([{ quantity: 2, catalogId: ITEM }], 2));
  const again = await nextCall(view, 'prepare_mutation');
  assert.equal(again.expectedRevision, 2); assert.deepEqual(again.items, [{ variantId: ITEM, quantity: 2 }, { variantId: PANTS, quantity: 1 }]);
  assert.notEqual(again.operationId, merge.operationId);
  ok(view); await nextCall(view, 'execute_mutation');
  ok(view, revised([{ quantity: 2, catalogId: ITEM }, { quantity: 1, catalogId: PANTS }], 3));
  await tick(); assert.match(view.text(), /revision 3/);
  assert.equal(view.posted.filter(message => message.method === 'tools/call' && message.params!.name === 'prepare_mutation').length, 3);
});

test('MCP App view: no open cart, and an open cart without catalog ids is merged by Claude instead', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'cart' } });
  assert.match(view.text(), /has no open cart yet/);
  button(view, 'Back').fire('click');
  addCard(view, 1);
  await nextCall(view, 'get_active_cart'); ok(view, cartOf([{ quantity: 1 }]));
  await tick();
  assert.match(last(view.posted, 'ui/message').params!.content[0].text, /do not create a new cart/);
  assert(!view.posted.some(message => message.method === 'tools/call' && message.params!.name === 'prepare_mutation'));
});

const PRODUCT = '55555555-5555-4555-8555-555555555555';
const offer = (id: string, size: string, seller: string, price: number, extra: Record<string, unknown> = {}) => ({ id, title: `Polo shirt ${size}`,
  priceMinor: price, currency: 'VND', availability: 'in_stock', snapshotFresh: true, productId: PRODUCT, productTitle: 'Basic polo shirt', category: 'tops',
  options: { size, color: 'white' }, seller: { id: seller, name: seller === 'a' ? 'Mây Studio' : 'Fashion Depot 24h' },
  delivery: { feeMinor: seller === 'a' ? 20000 : 0, minDays: seller === 'a' ? 2 : 1, maxDays: seller === 'a' ? 4 : 2 }, ...extra });
const OFFER = (n: number) => `6666666${n}-6666-4666-8666-666666666666`;
const polo = () => ({ v: 1, kind: 'products', items: [
  offer(OFFER(1), 'M', 'a', 219000), offer(OFFER(2), 'M', 'b', 234000), offer(OFFER(3), 'L', 'a', 219000),
  offer(OFFER(4), 'L', 'b', 234000, { availability: 'out_of_stock' })] });
test('MCP App view: an offer sold on the shop\'s own website opens that exact product there, and never goes in the cart', async () => {
  const at = (n: number, color: string, extra: object = {}) => offer(OFFER(n), 'M', 'a', 219000, { options: { size: 'M', color }, buyAtShop: true, shopPage: 'https://a.example/p/polo?sku=' + color, ...extra });
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-result', { structuredContent: productsView([at(1, 'white'), at(2, 'black')] as Parameters<typeof productsView>[0]) });
  openCard(view); if (shopRows(view).length) chooseShop(view, 'Mây Studio');
  for (const label of ['Add to cart', 'Buy now', 'One more']) assert(!button(view, label), label);
  const go = () => view.app.find(node => node.tag === 'button' && node.textContent === 'Go to the shop\'s page')!;
  go().fire('click'); await tick();
  assert.equal(last(view.posted, 'ui/open-link').params!.url, 'https://a.example/p/polo?sku=white');
  assert.match(view.text(), /You order on the page of Mây Studio\./);
  view.app.find(node => node.tag === 'button' && node.attributes['aria-label'] === 'Color black' || node.tag === 'button' && node.textContent === 'black')!.fire('click');
  go().fire('click'); await tick();
  assert.equal(last(view.posted, 'ui/open-link').params!.url, 'https://a.example/p/polo?sku=black');
  assert(!view.posted.some(message => message.method === 'tools/call' && message.params!.name === 'prepare_mutation'));

  const unlinked = mountView(); await connected(unlinked);
  unlinked.notify('ui/notifications/tool-result', { structuredContent: productsView([at(1, 'white', { shopPage: undefined })] as Parameters<typeof productsView>[0]) });
  openCard(unlinked); if (shopRows(unlinked).length) chooseShop(unlinked, 'Mây Studio');
  assert.match(unlinked.text(), /the shop gave no valid link to it/); assert(!button(unlinked, 'Add to cart'));
});
const sellerRows = (view: View) => all(view, node => node.attributes.role === 'radio');
const shopRows = (view: View) => all(view, node => /\bshop\b/.test(node.className) && /\bseller\b/.test(node.className));
const chooseShop = (view: View, name: string) => {
  const node = view.app.find(candidate => candidate.tag === 'button' && String(candidate.attributes['aria-label'] ?? '').startsWith(`Choose shop ${name} - `));
  assert(node, `no shop "${name}"`); node.fire('click');
};

test('MCP App view: the card and detail use the lowest available offer and only show current reviews', async () => {
  const view = mountView(); await connected(view);
  const rating = { score: 4.7, count: 1234, updatedAt: new Date().toISOString() };
  const imageUrl = 'https://retailer.example/assets/polo-02-white.jpg';
  const result = viewOutputSchema.parse(productsView([
    offer(OFFER(1), 'L', 'a', 199000, { availability: 'out_of_stock' }),
    offer(OFFER(2), 'L', 'a', 245000, { rating: { ...rating, updatedAt: '2000-01-01T00:00:00Z' } }),
    offer(OFFER(3), 'L', 'b', 234000, { options: { size: 'L', color: 'black' } }),
    offer(OFFER(4), 'M', 'b', 219000, { imageUrl, rating }),
  ]));
  assert.equal(result.items![1]!.rating, undefined);
  assert.equal(result.items![3]!.studio, true);
  view.notify('ui/notifications/tool-result', { structuredContent: result });
  const card = cards(view)[0]!;
  assert.equal(card.tag, 'button');
  assert.equal(result.items![3]!.photo, 'polo-02-white');
  assert.match(String(card.find(node => node.tag === 'img')?.src), /^data:image\/webp;base64,UklGR/);
  assert.match(card.textContent, /white \+1 From 219,000 VND Fashion Depot 24h/);
  assert.match(card.textContent, /★ 4.7 · 1,234 reviews/);
  openCard(view);
  assert.doesNotMatch(shopRows(view)[0]!.textContent, /reviews/);
  assert.match(shopRows(view)[1]!.textContent, /★ 4.7 · 1,234 reviews/);
  chooseShop(view, 'Fashion Depot 24h');
  assert.equal(button(view, 'Size M - Basic polo shirt').attributes['aria-pressed'], 'true');
  assert.match(view.text(), /219,000 VND/);
  assert.match(view.text(), /★ 4.7 · 1,234 reviews/);
});

test('MCP App view: offers of one product are one card; the detail lists the shops first, then that shop\'s sizes, and the chosen offer goes into the cart', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { query: 'polo', shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: polo() });
  assert.match(view.text(), /Search results \(1\)/); assert.equal(cards(view).length, 1);
  assert.match(view.text(), /From 219[.,\s ]?000/); assert.match(view.text(), /Mây Studio \+ 1 other sellers/);
  assert.match(view.text(), /sellers and delivery fees are synthetic data/);
  openCard(view);
  // Step 1: every shop with its own price and delivery; no size or quantity yet.
  assert.match(view.text(), /Choose a shop/); assert.match(view.text(), /2 shops sell this/);
  assert.equal(shopRows(view).length, 2); assert.equal(button(view, 'Size L - Basic polo shirt'), undefined); assert.equal(button(view, 'Add to cart'), undefined);
  assert.match(shopRows(view)[0]!.textContent, /Mây Studio/); assert.match(shopRows(view)[0]!.textContent, /Delivery 20[.,\s ]?000 VND · estimated/); assert.match(shopRows(view)[0]!.textContent, /1 colour · 2 sizes/);
  assert.match(shopRows(view)[1]!.textContent, /Free delivery · estimated/);
  assert.equal(all(view, node => node.tag === 'nav').length, 0); // Two shops fit on one page: no page buttons.
  // Step 2: only the chosen shop's offers.
  chooseShop(view, 'Fashion Depot 24h');
  assert.match(view.text(), /Fashion Depot 24h/); assert.equal(shopRows(view).length, 0); assert.equal(sellerRows(view).length, 0);
  assert(button(view, 'Change shop - Basic polo shirt'));
  button(view, 'Size L - Basic polo shirt').fire('click');
  assert.match(view.text(), /not available from Fashion Depot 24h/); assert.equal(button(view, 'Add to cart').disabled, true); // Out-of-stock combination cannot be bought.
  button(view, 'Size M - Basic polo shirt').fire('click');
  assert.match(view.text(), /234[.,\s ]?000/);
  button(view, 'One more').fire('click');
  button(view, 'Add to cart').fire('click');
  await nextCall(view, 'get_active_cart'); ok(view, { v: 1, kind: 'cart' });
  assert.deepEqual((await nextCall(view, 'prepare_mutation')).items, [{ variantId: OFFER(2), quantity: 2 }]);
});

test('MCP App view: the initial search supplies the session for subsequent searches in the same card', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { query: 'shirt', shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: polo() });
  assert(!view.text().includes(SESSION));
  view.app.find(node => node.attributes['aria-label'] === 'Search products')!.value = 'Tops';
  button(view, 'Search').fire('click');
  assert.deepEqual(await nextCall(view, 'search_products'), { query: 'Tops', shoppingSession: SESSION });
  ok(view, polo()); await tick();
  assert.equal(cards(view).length, 1);
});

test('MCP App view: a cached session opener supplies both cards and a reusable private session', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-result', {
    content: [{ type: 'text', text: JSON.stringify({ shoppingSession: SESSION, results: [] }) }],
    structuredContent: polo()
  });
  assert.equal(cards(view).length, 1);
  assert(!view.text().includes(SESSION));
  view.app.find(node => node.attributes['aria-label'] === 'Search products')!.value = 'shirts';
  button(view, 'Search').fire('click');
  assert.deepEqual(await nextCall(view, 'search_products'), { query: 'shirts', shoppingSession: SESSION });
  ok(view, polo()); await tick();
});

test('MCP App view: switching search frames leaves one picker and preserves the previous selection', async () => {
  const upper = mountView(), lower = mountView();
  for (const view of [upper, lower]) {
    await connected(view);
    view.notify('ui/notifications/tool-result', { structuredContent: polo() });
  }
  openCard(upper);
  upper.setFocus(false);
  openCard(lower);
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(shopRows(upper).length, 0);
  assert.equal(shopRows(lower).length, 2);
  chooseShop(lower, 'Fashion Depot 24h');
  button(lower, 'One more').fire('click');
  lower.setFocus(false);
  upper.setFocus(true);
  button(upper, 'Resume selection').fire('click');
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(shopRows(upper).length, 2);
  assert.equal(button(lower, 'Add to cart'), undefined);
  lower.setFocus(true);
  button(lower, 'Resume selection').fire('click');
  assert(button(lower, 'Change shop - Basic polo shirt'));
  assert.equal(lower.app.find(node => node.className === 'qty')?.textContent, '2');
  for (const view of [upper, lower]) assert(!last(view.posted, 'tools/call'));
});

test('MCP App view: changing shop goes back to the list and the other shop has its own price; the header arrow follows the step', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-result', { structuredContent: polo() });
  openCard(view); chooseShop(view, 'Mây Studio');
  assert.match(view.text(), /219[.,\s ]?000/);
  button(view, 'Change shop - Basic polo shirt').fire('click'); assert.match(view.text(), /Choose a shop/);
  chooseShop(view, 'Fashion Depot 24h'); assert.match(view.text(), /234[.,\s ]?000/);
  button(view, 'Back').fire('click'); assert.match(view.text(), /Choose a shop/); // From the options, the arrow returns to the shop list.
  assert.equal(shopRows(view).length, 2);
  button(view, 'Back').fire('click'); assert.equal(cards(view).length, 1); // From the list, it returns to the products.
});

const MANY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const crowd = (count: number, unavailable: number[] = []) => ({ v: 1, kind: 'products', items: Array.from({ length: count }, (_, n) => ({
  id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, '0')}`, title: 'Canvas tote', priceMinor: 100000 + n * 1000, currency: 'VND',
  availability: unavailable.includes(n) ? 'out_of_stock' : 'in_stock', snapshotFresh: true, productId: MANY, productTitle: 'Canvas tote', category: 'accessories',
  options: { size: 'One size', color: n % 2 ? 'black' : 'cream' }, seller: { id: `shop-${n + 1}`, name: `Shop ${n + 1}` },
  delivery: { feeMinor: 0, minDays: 1, maxDays: 3 } })) });
const shopNames = (view: View) => shopRows(view).map(row => /Shop \d+/.exec(row.textContent)![0]);

test('MCP App view: a popular product lists every shop, five per page, reachable with arrows and page numbers', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-result', { structuredContent: crowd(12, [7]) });
  openCard(view);
  assert.match(view.text(), /12 shops sell this/);
  assert.deepEqual(shopNames(view), ['Shop 1', 'Shop 2', 'Shop 3', 'Shop 4', 'Shop 5']); assert.match(view.text(), /Shops 1–5 of 12/);
  assert.equal(button(view, 'Previous page').disabled, true); assert.equal(button(view, 'Page 1 of 3').attributes['aria-current'], 'page');
  button(view, 'Next page').fire('click');
  assert.deepEqual(shopNames(view), ['Shop 6', 'Shop 7', 'Shop 8', 'Shop 9', 'Shop 10']); assert.match(view.text(), /Shops 6–10 of 12/);
  // A shop that is out of stock is still listed, but cannot be chosen.
  const sold = shopRows(view)[2]!; assert.match(sold.className, /off/); assert.match(sold.textContent, /Not available/); assert.equal(sold.attributes['aria-disabled'], 'true');
  assert.equal(button(view, 'Choose shop Shop 8 - Shop 8, Not available'), undefined);
  button(view, 'Page 3 of 3').fire('click');
  assert.deepEqual(shopNames(view), ['Shop 11', 'Shop 12']); assert.match(view.text(), /Shops 11–12 of 12/); assert.equal(button(view, 'Next page').disabled, true);
  button(view, 'Page 1 of 3').fire('click'); assert.equal(shopNames(view)[0], 'Shop 1');
  assert.equal(button(view, 'Page 4 of 3'), undefined);
  // Every shop is reachable: the last one, then back to the same page of the list.
  button(view, 'Page 3 of 3').fire('click'); chooseShop(view, 'Shop 12');
  assert.match(view.text(), /Shop 12/); assert.equal(shopRows(view).length, 0); assert.match(view.text(), /111[.,\s ]?000/);
  button(view, 'Change shop - Canvas tote').fire('click'); assert.deepEqual(shopNames(view), ['Shop 11', 'Shop 12']);
  assert.equal(button(view, 'Page 3 of 3').attributes['aria-current'], 'page');
});

test('MCP App view: five shops fit on one page; a long list shows the first, last and neighbouring page numbers', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-result', { structuredContent: crowd(5) });
  openCard(view); assert.equal(shopRows(view).length, 5); assert.equal(all(view, node => node.tag === 'nav').length, 0);
  const long = mountView(); await connected(long);
  long.notify('ui/notifications/tool-result', { structuredContent: crowd(60) });
  openCard(long);
  const pages = () => all(long, node => node.tag === 'nav')[0]!.textContent.replace(/\s+/g, ' ');
  assert.equal(pages(), '‹ 1 2 … 12 ›');
  for (let n = 0; n < 5; n++) button(long, 'Next page').fire('click');
  assert.equal(pages(), '‹ 1 … 5 6 7 … 12 ›'); assert.equal(shopNames(long)[0], 'Shop 26');
});

test('MCP App view: the cart shows retailer bundle promotions and accepted codes', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 1, catalogId: ITEM }], {
    discount: 60000, total: 90000, vouchers: [{ code: 'SAVE10', status: 'accepted' }],
    promotions: [{ code: 'TOP_BOTTOM_COMBO', title: 'Top + bottom combo: 50,000 VND off each set', amount: 50000 }] }) });
  assert.match(view.text(), /Promotion TOP_BOTTOM_COMBO/); assert.match(view.text(), /-50[.,\s ]?000/);
  assert.match(view.text(), /Code SAVE10 Applied/); assert.match(view.text(), /Total 90[.,\s ]?000/);
  assert.match(view.text(), /does not include the sellers' delivery fees/);
});

const lookOf = (name: string, seller: string, size: string, color: string, minDays = 2, maxDays = 4) => ({
  productTitle: name, category: 'tops', options: { size, color }, seller: { id: seller.toLowerCase(), name: seller },
  delivery: { feeMinor: 0, minDays, maxDays } });

test('MCP App view: the cart groups lines by seller with pictures and options, and the bag reads the open cart', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  button(view, 'Open cart').fire('click'); // No cart is known yet: the bag asks the retailer, which has none.
  assert.deepEqual(await nextCall(view, 'get_active_cart'), { shoppingSession: SESSION });
  ok(view, { v: 1, kind: 'cart' }); await tick();
  assert.match(view.text(), /has no open cart yet/);
  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([
    { quantity: 1, catalogId: ITEM, title: 'Polo shirt M', ...lookOf('Basic polo shirt', 'VESNA', 'M', 'white') },
    { quantity: 2, catalogId: PANTS, title: 'Jeans L', ...lookOf('Jeans', 'VESNA', 'L', 'denim blue'), category: 'bottoms' },
    { quantity: 1, catalogId: OFFER(2), title: 'Jacket', ...lookOf('Jacket', 'Archive 31', 'S', 'black', 3, 6), category: 'tops' }]) });
  const groups = all(view, node => node.className === 'grp'); assert.equal(groups.length, 2);
  assert.match(groups[0]!.textContent, /VESNA/); assert.match(groups[0]!.textContent, /Basic polo shirt/); assert.match(groups[0]!.textContent, /white · Size M/);
  assert.match(groups[0]!.textContent, /denim blue · Size L/); assert.match(groups[1]!.textContent, /Archive 31/);
  assert.equal(all(view, node => node.tag === 'svg').length, 3); // One drawn illustration per line.
  // The bill is split per seller: no whole-cart checkout, one checkout button per seller with that seller's subtotal.
  assert.equal(button(view, 'Create checkout'), undefined);
  assert.match(button(view, 'Check out only Archive 31').textContent, /Check out only Archive 31\s*150[.,\s ]?000/);
  button(view, 'Check out only VESNA').fire('click');
  assert.match(button(view, 'Check out only VESNA').textContent, /Check out only VESNA\s*450[.,\s ]?000/);
  assert.deepEqual(await nextCall(view, 'prepare_mutation'), { shoppingSession: SESSION, operationId: last(view.posted, 'tools/call').params!.arguments!.operationId,
    type: 'create_checkout', cartId: CART, expectedRevision: 1, sellerId: 'vesna' });
});

test('MCP App view: cart and product pictures share a bundled preview without host reads', async () => {
  const view = mountView();
  view.reply('ui/initialize', { hostCapabilities: { serverResources: {} } });
  await tick();
  const photo = 'dress-02-white';
  const imageUrl = 'https://retailer.example/assets/dress-02-white.jpg';
  const items = [{ ...products.items[0], photo, imageUrl }];
  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'products', items } });
  const picture = () => view.app.find(node => node.tag === 'img')?.src;
  const preview = picture();
  assert.match(String(preview), /^data:image\/webp;base64,UklGR/);
  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 1, photo, imageUrl }]) });
  await tick();
  assert.equal(picture(), preview);
  assert.equal(view.posted.filter(message => message.method === 'resources/read').length, 0);
});

test('MCP App view: pictures are drawn locally, and a retailer picture is used only when it is https', async () => {
  const view = mountView(); await connected(view);
  const withImage = { ...offer(OFFER(1), 'M', 'a', 219000), imageUrl: 'https://retailer.example/assets/polo.svg', productId: 'p1' };
  const plain = { ...offer(OFFER(2), 'M', 'a', 219000), imageUrl: 'http://retailer.example/assets/polo.svg', productId: 'p2', productTitle: 'Other top' };
  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'products', items: [withImage, plain] } });
  // One drawn picture per product; the colour dots are separate, tiny svgs.
  for (const card of cards(view)) assert(card.find(node => node.tag === 'svg' && node.attributes.class !== 'dot'));
  assert(all(view, node => node.tag === 'svg' && node.attributes.class === 'dot').length >= 2);
  const images = all(view, node => node.tag === 'img');
  assert.equal(images.length, 1); assert.equal(images[0]!.src, 'https://retailer.example/assets/polo.svg');
});

test('MCP App view: "Buy now" adds to the cart and creates the checkout of that cart', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  openCard(view); button(view, 'Buy now').fire('click');
  await nextCall(view, 'get_active_cart'); ok(view, { v: 1, kind: 'cart' });
  assert.equal((await nextCall(view, 'prepare_mutation')).type, 'create_cart'); ok(view);
  await nextCall(view, 'execute_mutation'); ok(view, revised([{ quantity: 1, catalogId: ITEM }], 4));
  const checkout = await nextCall(view, 'prepare_mutation');
  assert.deepEqual({ type: checkout.type, cartId: checkout.cartId, expectedRevision: checkout.expectedRevision }, { type: 'create_checkout', cartId: CART, expectedRevision: 4 });
  ok(view); await nextCall(view, 'execute_mutation');
  ok(view, { v: 1, kind: 'checkout', checkout: { id: ITEM, status: 'requires_buyer', total: 150000, currency: 'VND', expiresAt: '2026-10-20T12:00:00Z',
    continueUrl: 'https://retailer.example/c?t=1' } }); await tick();
  assert.match(view.text(), /Checkout/); assert.match(view.text(), /Tee/); assert(button(view, 'Open the confirmation page of the retailer'));
});

const buyCode = (view: View) => view.app.find(node => node.attributes['aria-label'] === 'Discount code for Buy now')!;
const preparedCount = (view: View) => view.posted.filter(message => message.method === 'tools/call' && message.params!.name === 'prepare_mutation').length;

test('MCP App view: "Buy now" with a discount code applies it (keeping the cart\'s accepted codes) before the checkout', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  openCard(view); assert(buyCode(view), 'the detail screen has a discount code field for Buy now');
  buyCode(view).value = ' save10 '; button(view, 'Buy now').fire('click');
  await nextCall(view, 'get_active_cart');
  ok(view, cartOf([{ quantity: 1, catalogId: ITEM }], { revision: 3, vouchers: [{ code: 'OLD', status: 'accepted' }, { code: 'BAD', status: 'rejected' }] }));
  assert.equal((await nextCall(view, 'prepare_mutation')).type, 'replace_cart'); ok(view);
  await nextCall(view, 'execute_mutation'); ok(view, revised([{ quantity: 2, catalogId: ITEM }], 4)); // replace_cart drops the codes.
  const vouchers = await nextCall(view, 'prepare_mutation');
  assert.deepEqual({ type: vouchers.type, cartId: vouchers.cartId, expectedRevision: vouchers.expectedRevision, codes: vouchers.codes },
    { type: 'set_vouchers', cartId: CART, expectedRevision: 4, codes: ['OLD', 'save10'] });
  ok(view); await nextCall(view, 'execute_mutation');
  ok(view, cartOf([{ quantity: 2, catalogId: ITEM }], { revision: 5, discount: 30000, vouchers: [{ code: 'OLD', status: 'accepted' }, { code: 'SAVE10', status: 'accepted' }] }));
  const checkout = await nextCall(view, 'prepare_mutation');
  assert.deepEqual({ type: checkout.type, expectedRevision: checkout.expectedRevision }, { type: 'create_checkout', expectedRevision: 5 });
  ok(view); await nextCall(view, 'execute_mutation');
  ok(view, { v: 1, kind: 'checkout', checkout: { id: ITEM, status: 'requires_buyer', total: 270000, currency: 'VND', expiresAt: '2026-10-20T12:00:00Z',
    continueUrl: 'https://retailer.example/c?t=1' } }); await tick();
  assert(button(view, 'Open the confirmation page of the retailer'));
});

test('MCP App view: "Buy now" with a code the shop rejects stops at the cart, says so, and makes no checkout', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  openCard(view); buyCode(view).value = 'NOPE'; buyCode(view).fire('input');
  button(view, 'One more').fire('click'); button(view, 'One less').fire('click'); // The detail redraws on each pick.
  assert.equal(buyCode(view).value, 'NOPE', 'a typed code survives a redraw'); button(view, 'Buy now').fire('click');
  await nextCall(view, 'get_active_cart'); ok(view, { v: 1, kind: 'cart' });
  assert.equal((await nextCall(view, 'prepare_mutation')).type, 'create_cart'); ok(view);
  await nextCall(view, 'execute_mutation'); ok(view, revised([{ quantity: 1, catalogId: ITEM }], 4));
  const vouchers = await nextCall(view, 'prepare_mutation');
  assert.deepEqual({ type: vouchers.type, codes: vouchers.codes }, { type: 'set_vouchers', codes: ['NOPE'] });
  ok(view); await nextCall(view, 'execute_mutation');
  const before = preparedCount(view);
  ok(view, cartOf([{ quantity: 1, catalogId: ITEM }], { revision: 5, vouchers: [{ code: 'NOPE', status: 'rejected' }] })); await tick();
  assert.equal(preparedCount(view), before, 'no checkout is prepared after a rejected code');
  assert.match(view.text(), /did not accept the code NOPE, so no checkout was made/); assert.match(view.text(), /Rejected/);
  assert(button(view, 'Create checkout'), 'the shopper can still check out from the cart');
});

test('MCP App view: "Buy now" on a view that cannot call tools asks Claude, naming the discount code', async () => {
  const view = mountView(); view.reply('ui/initialize', {}); await tick(); // Host did not advertise serverTools.
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  openCard(view); buyCode(view).value = 'SAVE10'; button(view, 'Buy now').fire('click');
  await nextCall(view, 'start_shopping_session');
  view.reply('tools/call', undefined, { code: -32601, message: 'Method not found' }); await tick();
  assert.match(last(view.posted, 'ui/message').params!.content[0].text, /apply discount code SAVE10 to the cart \(set_vouchers/);
});

test('MCP App view: a completed order shows what was bought, the sellers and the delivery estimate', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([
    { quantity: 1, catalogId: ITEM, title: 'Polo shirt M', ...lookOf('Basic polo shirt', 'VESNA', 'M', 'white', 2, 4) }]) });
  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'checkout',
    checkout: { id: ITEM, status: 'completed', total: 150000, currency: 'VND', expiresAt: '2026-10-20T12:00:00Z' }, order: { id: 'order-7' } } });
  assert.match(view.text(), /The synthetic order has been placed/); assert.match(view.text(), /Basic polo shirt/); assert.match(view.text(), /Sold by VESNA/);
  assert.match(view.text(), /Estimated delivery/); assert.match(view.text(), /Order number order-7/); assert.match(view.text(), /No payment collected/);
  // From a finished order: the rest of a split bill (other sellers stay in the open cart), or back to the shop.
  assert.deepEqual(all(view, node => node.tag === 'button').filter(node => node.className !== 'icon').map(node => node.textContent), ['Back to cart', 'Back to shop']);
  button(view, 'Back to cart').fire('click');
  assert.deepEqual(await nextCall(view, 'get_active_cart'), { shoppingSession: SESSION });
});

test('MCP App view: an order paid on delivery shows its stage and the final price, and can be read again', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  const order = (status: string, more: object) => view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'checkout',
    checkout: { id: ITEM, status, total: 150000, currency: 'VND', expiresAt: '2026-10-20T12:00:00Z', payOnDelivery: true, seller: { id: 'vesna', name: 'VESNA' } }, ...more } });
  order('requires_buyer', {}); assert.match(view.text(), /full amount with delivery before you order/); assert.doesNotMatch(view.text(), /synthetic order/);
  order('completed', { order: { id: 'order-7', stage: 'requested', code: 'HC-7', shippingFee: 25000, total: 150000 } });
  assert.match(view.text(), /Waiting for the shop/); assert.match(view.text(), /Order number HC-7/); assert.match(view.text(), /Pay on delivery 175[,.]000/);
  button(view, 'Check order status').fire('click');
  assert.deepEqual(await nextCall(view, 'get_checkout'), { shoppingSession: SESSION, id: ITEM });
  // The shop sent less, and the buyer agreed: the view follows the order, not the checkout it came from.
  order('completed', { order: { id: 'order-7', stage: 'preparing', code: 'HC-7', shippingFee: 25000, total: 100000 } });
  assert.match(view.text(), /The shop is preparing it/); assert.match(view.text(), /Pay on delivery 125[,.]000/);
  order('completed', { order: { id: 'order-7', stage: 'rejected', code: 'HC-7' } });
  assert.match(view.text(), /You pay nothing/); assert.doesNotMatch(view.text(), /Pay on delivery/);
});

test('MCP App view: picking size, seller and quantity is a notification (local only); adding is a tool_call; a view without tool access sends a prompt', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-result', { structuredContent: polo() });
  openCard(view); chooseShop(view, 'Mây Studio');
  const before = view.posted.length;
  button(view, 'Size L - Basic polo shirt').fire('click');
  button(view, 'One more').fire('click');
  // Nothing was sent to the host: these three clicks only changed what this view shows.
  assert.equal(view.posted.length, before);
  assert.match(view.text(), /− 2 \+/); // The quantity changed on screen.
  // The cart change is a tool_call, not a chat message.
  button(view, 'Add to cart').fire('click');
  assert.deepEqual(await nextCall(view, 'start_shopping_session'), {});
  assert(!view.posted.some(message => message.method === 'ui/message'));

  // A host that cannot run tools gets the same request as a prompt.
  const plain = mountView(); plain.reply('ui/initialize', {}); await tick();
  plain.notify('ui/notifications/tool-result', { structuredContent: polo() });
  openCard(plain); chooseShop(plain, 'Mây Studio'); button(plain, 'Add to cart').fire('click'); await tick();
  plain.reply('tools/call', { content: [{ type: 'text', text: 'x' }] }, { message: 'no tools' }); await tick();
  assert(plain.posted.some(message => message.method === 'ui/message'));
});

test('MCP App view: "Back to shop" returns to the last products, or to the shop page; it is on every screen', async () => {
  const done = { structuredContent: { v: 1, kind: 'checkout', checkout: { id: ITEM, status: 'completed', total: 150000, currency: 'VND' }, order: { id: 'order-7' } } };
  const shop = mountView(); await connected(shop);
  shop.notify('ui/notifications/tool-result', { structuredContent: polo() });
  shop.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 2, catalogId: ITEM }]) });
  assert(button(shop, 'Back to shop')); // cart
  shop.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'checkout', checkout: { id: ITEM, status: 'requires_buyer', total: 1, currency: 'VND', expiresAt: '2026-10-20T12:00:00Z' } } });
  assert(button(shop, 'Back to shop')); // checkout
  shop.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'status', state: 'failed', error: 'variant_unavailable' } });
  assert(button(shop, 'Back to shop')); // status
  shop.notify('ui/notifications/tool-result', { isError: true, content: [{ type: 'text', text: 'ownership_denied' }] });
  assert(button(shop, 'Back to shop')); // tool error
  shop.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'cart' } });
  assert(button(shop, 'Back to shop')); // no open cart
  shop.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 2, catalogId: ITEM }]) });
  shop.notify('ui/notifications/tool-result', done);
  assert.match(shop.text(), /The synthetic order has been placed/);
  button(shop, 'Back to shop').fire('click');
  assert.match(shop.text(), /Search results \(1\)/); assert.equal(cards(shop).length, 1);
  assert.equal(all(shop, node => node.className === 'count').length, 0); // The finished cart no longer counts in the bag.
  openCard(shop); assert(button(shop, 'Back to shop')); // detail

  // With nothing to return to, the button opens the shop page, which searches without asking Claude.
  const bare = mountView(); await connected(bare);
  bare.notify('ui/notifications/tool-result', done);
  button(bare, 'Back to shop').fire('click');
  assert.match(bare.text(), /Shop/); assert(button(bare, 'Show only Tops'));
  assert(!bare.posted.some(message => message.method === 'ui/message'));
});

test('MCP App view: a search made in the view is one tool_call and replaces the screen; an empty result ends there', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'products', items: [] } });
  assert.match(view.text(), /No matching products/);
  const input = view.app.find(node => node.attributes['aria-label'] === 'Search products')!;
  input.value = 'skirts, caps';
  button(view, 'Search').fire('click');
  assert.deepEqual(await nextCall(view, 'start_shopping_session'), {});
  view.reply('tools/call', { content: [{ type: 'text', text: JSON.stringify({ shoppingSession: SESSION }) }] });
  const sent = await nextCall(view, 'search_products');
  assert.deepEqual(sent, { queries: ['skirts', 'caps'], shoppingSession: SESSION });
  ok(view, { v: 1, kind: 'products', items: [], groups: [{ query: 'skirts', itemIds: [] }, { query: 'caps', itemIds: [] }] }); await tick();
  assert.match(view.text(), /No matching products for "skirts, caps"/); assert.match(view.text(), /The shop does not carry this/);
  // No automatic retry and nothing sent to the chat.
  await tick(); assert.equal(view.posted.filter(message => message.method === 'tools/call').length, 2);
  assert(!view.posted.some(message => message.method === 'ui/message'));
  // A category browses without the words that matched nothing, and found products replace the empty screen.
  button(view, 'Show only Tops').fire('click'); assert.deepEqual(await nextCall(view, 'search_products'), { categories: ['tops'], shoppingSession: SESSION });
  ok(view, polo()); await tick();
  assert.equal(cards(view).length, 1);
});

test('MCP App view: tapping the detail picture opens a large viewer in the same frame; Close, Esc and the backdrop close it', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { query: 'polo', shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: polo() });
  openCard(view); chooseShop(view, 'Mây Studio');
  const dialog = () => view.app.find(node => node.attributes.role === 'dialog');
  const hero = () => view.app.find(node => node.className === 'zoombtn')!;
  assert.equal(dialog(), undefined);
  assert.match(hero().attributes['aria-label']!, /^View large picture - Basic polo shirt/); assert.match(hero().textContent, /Zoom/);
  const before = view.posted.length;
  hero().fire('click'); // a notification: it changes only this view, nothing is sent out
  assert.equal(view.posted.filter((m, i) => i >= before && (m.method === 'tools/call' || m.method === 'ui/message')).length, 0);
  assert.equal(dialog()?.attributes['aria-modal'], 'true'); assert.match(dialog()!.attributes['aria-label']!, /Basic polo shirt/);
  assert(dialog()!.find(node => /\bzoom\b/.test(node.className))); assert.match(dialog()!.textContent, /Close/);
  button(view, 'Close picture').fire('click'); assert.equal(dialog(), undefined);
  hero().fire('click'); (dialog()!.listeners.keydown![0] as (e: unknown) => void)({ key: 'Escape' }); assert.equal(dialog(), undefined);
  hero().fire('click'); const box = dialog()!;
  (box.listeners.click![0] as (e: unknown) => void)({ target: box.children[0] }); assert(dialog()); // a tap on the picture itself keeps it open
  (box.listeners.click![0] as (e: unknown) => void)({ target: box }); assert.equal(dialog(), undefined);
  // The choice made before opening survives the viewer.
  button(view, 'Size L - Basic polo shirt').fire('click'); hero().fire('click'); button(view, 'Close picture').fire('click');
  assert.equal(button(view, 'Size L - Basic polo shirt').attributes['aria-pressed'], 'true');
});

test('MCP App view: one "Check out" on a two-seller cart makes one checkout per seller, each with its own retailer button', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([
    { quantity: 1, catalogId: ITEM, title: 'Polo shirt M', ...lookOf('Basic polo shirt', 'VESNA', 'M', 'white') },
    { quantity: 1, catalogId: OFFER(2), title: 'Jacket', ...lookOf('Jacket', 'Archive 31', 'S', 'black') }]) });
  button(view, 'Check out all 2 shops').fire('click');
  const checkoutOf = (id: string, seller: string, total: number) => ({ v: 1, kind: 'checkout', checkout: { id, status: 'requires_buyer', total, currency: 'VND',
    expiresAt: '2099-10-12T10:00:00Z', continueUrl: `https://retailer.example/checkout/continue?token=${seller}`, seller: { id: seller.toLowerCase(), name: seller } } });
  // Each seller in turn on the same cart; every split bumps the cart revision by one.
  const first = await nextCall(view, 'prepare_mutation');
  assert.deepEqual([first.type, first.cartId, first.expectedRevision, first.sellerId], ['create_checkout', CART, 1, 'vesna']);
  ok(view); await nextCall(view, 'execute_mutation'); ok(view, checkoutOf(OFFER(7), 'VESNA', 150000));
  const second = await nextCall(view, 'prepare_mutation');
  assert.deepEqual([second.expectedRevision, second.sellerId], [2, 'archive 31']);
  ok(view); await nextCall(view, 'execute_mutation'); ok(view, checkoutOf(OFFER(8), 'Archive 31', 150000)); await tick();
  assert.match(view.text(), /Checkout of every shop/); assert.match(view.text(), /Grand total/);
  button(view, 'Open the confirmation page of VESNA').fire('click');
  assert.equal(last(view.posted, 'ui/open-link').params!.url, 'https://retailer.example/checkout/continue?token=VESNA');
  view.reply('ui/open-link', {}); await tick();
  button(view, 'Open the confirmation page of Archive 31').fire('click');
  assert.equal(last(view.posted, 'ui/open-link').params!.url, 'https://retailer.example/checkout/continue?token=Archive 31');
});

test('MCP App view: every result the server builds renders (never the "no view" fallback), including a multi-seller checkout', async () => {
  const cartLike = (id: string, variantId: string) => ({ id, status: 'checked_out', revision: 2, currency: 'VND', subtotal: 150000, discount: 0, total: 150000,
    items: [{ variantId, title: 'Tee', quantity: 1, unitPrice: 150000 }], vouchers: [] });
  const checkoutLike = (id: string, seller: string, cart?: ReturnType<typeof cartLike>) => ({ id, cartId: cart?.id ?? CART, status: 'requires_buyer', revision: 1,
    currency: 'VND', total: 150000, expiresAt: '2099-01-01T00:00:00Z', continueUrl: `https://retailer.example/checkout/continue?token=${seller}`,
    seller: { id: seller, name: seller }, ...(cart ? { cart } : {}) });
  const item = { id: ITEM, title: 'Polo shirt M', priceMinor: 150000, currency: 'VND', availability: 'in_stock', snapshotFresh: true };
  const results = {
    products: productsView([item]), groups: productsView({ groups: [{ query: 'tee', items: [item] }] }), empty: productsView([]), product: productView(item),
    cart: cartView(cartLike(CART, 'a')), noCart: { v: 1, kind: 'cart' }, status: operationView({ state: 'failed_confirmed', outcome: { status: 'failed_confirmed', error: 'revision_conflict' } }),
    checkout: checkoutView({ checkout: checkoutLike(OFFER(1), 'one') }),
    completed: checkoutView({ checkout: { ...checkoutLike(OFFER(1), 'one'), status: 'completed' }, order: { id: 'order-1' } }),
    split: operationView({ state: 'succeeded', outcome: { status: 'succeeded', checkout: checkoutLike(OFFER(1), 'one', cartLike(OFFER(3), 'a')) },
      more: [{ state: 'succeeded', outcome: { status: 'succeeded', checkout: checkoutLike(OFFER(2), 'two', cartLike(OFFER(4), 'b')) } }] }),
  };
  for (const [name, structured] of Object.entries(results)) {
    assert(viewOutputSchema.safeParse(structured).success, name); // The SDK validates every view result against this schema.
    const view = mountView(); await connected(view);
    view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
    view.notify('ui/notifications/tool-result', { structuredContent: structured }); await tick();
    assert.doesNotMatch(view.text(), /has no view yet/, name);
  }
  // The multi-seller result stays a plain checkout (an older cached view shows its first seller) and lists every seller.
  assert.equal(results.split.kind, 'checkout'); assert.equal((results.split as { checkouts: unknown[] }).checkouts.length, 2);
  // Its top-level checkout, lines and total all belong to the same (first) seller; other sellers are only in checkouts.
  const split = results.split as { checkout: { seller: { id: string }; total: number }; cart: { items: { variantId: string }[]; total: number } };
  assert.equal(split.checkout.seller.id, 'one'); assert.deepEqual(split.cart.items.map(line => line.variantId), ['a']); assert.equal(split.cart.total, split.checkout.total);
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-result', { structuredContent: results.split }); await tick();
  assert(button(view, 'Open the confirmation page of one')); assert(button(view, 'Open the confirmation page of two'));
});
