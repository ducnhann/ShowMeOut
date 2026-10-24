import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { mcpAppHtml } from '../apps/api/mcp-app-view.ts';
import { cartView, checkoutView, operationView, productsView, productView, viewOutputSchema } from '../apps/api/mcp-app.ts';

// Runs the real view script against a minimal DOM and a fake host speaking the MCP Apps postMessage protocol.
class FakeNode {
  children: FakeNode[] = []; className = ''; ownText = ''; attributes: Record<string, string> = {};
  listeners: Record<string, ((event?: unknown) => void)[]> = {};
  classList = { add: () => {}, remove: () => {} };
  [key: string]: unknown;
  constructor(public tag: string) {}
  get firstChild(): FakeNode | null { return this.children[0] ?? null; }
  appendChild(child: FakeNode) { this.children.push(child); return child; }
  removeChild(child: FakeNode) { this.children = this.children.filter(node => node !== child); return child; }
  get textContent(): string { return [this.ownText, ...this.children.map(child => child.textContent)].filter(Boolean).join(' '); }
  set textContent(value: string) { this.ownText = value; this.children = []; }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  addEventListener(type: string, listener: (event?: unknown) => void) { (this.listeners[type] ??= []).push(listener); }
  fire(type: string) { for (const listener of this.listeners[type] ?? []) listener(); }
  getBoundingClientRect() { return { height: 100 }; }
  find(match: (node: FakeNode) => boolean): FakeNode | undefined {
    if (match(this)) return this;
    for (const child of this.children) { const found = child.find(match); if (found) return found; }
    return undefined;
  }
}

type Posted = { id?: number; method?: string; params?: Record<string, any> };
const last = (posted: Posted[], method: string) => [...posted].reverse().find(message => message.method === method)!;

function mountView() {
  const app = new FakeNode('main'); const root = new FakeNode('html');
  const posted: Posted[] = [];
  const listeners: ((event: unknown) => void)[] = [];
  const parent = { postMessage: (message: Posted) => { posted.push(message); } };
  const window: Record<string, unknown> = {
    parent, addEventListener: (type: string, listener: (event: unknown) => void) => { if (type === 'message') listeners.push(listener); } };
  const document = { getElementById: () => app, createElement: (tag: string) => new FakeNode(tag),
    createElementNS: (_namespace: string, tag: string) => new FakeNode(tag), documentElement: root };
  Object.assign(window, { window, document, requestAnimationFrame: () => 0, Intl, Date, Promise, Math, Uint8Array, JSON,
    setTimeout: (run: () => void, ms: number) => { const timer = setTimeout(run, ms); timer.unref(); return timer; }, clearTimeout });
  const script = /<script>([\s\S]*)<\/script>/.exec(mcpAppHtml)![1]!;
  runInNewContext(script, window);
  const send = (data: Record<string, unknown>) => { for (const listener of listeners) listener({ source: parent, data: { jsonrpc: '2.0', ...data } }); };
  const notify = (method: string, params: unknown) => send({ method, params });
  const reply = (method: string, result: unknown, error?: unknown) =>
    send({ id: last(posted, method).id, ...(error ? { error } : { result }) });
  return { app, root, posted, notify, reply, text: () => app.textContent };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('MCP App view: handshake, loading without keeping the session, and readable tool errors', async () => {
  const view = mountView();
  assert.equal(view.posted[0]?.method, 'ui/initialize');
  view.reply('ui/initialize', { hostContext: { theme: 'dark' } }); await tick();
  assert(view.posted.some(message => message.method === 'ui/notifications/initialized'));
  assert.equal(view.root.attributes['data-theme'], 'dark');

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
const cards = (view: View) => all(view, node => node.className === 'pcard');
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
  button(view, 'Check order status').fire('click');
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
  options: { size, color: 'white' }, seller: { id: seller, name: seller === 'a' ? 'ShowMeOut Official' : 'Fashion Depot 24h' },
  delivery: { feeMinor: seller === 'a' ? 20000 : 0, minDays: seller === 'a' ? 2 : 1, maxDays: seller === 'a' ? 4 : 2 }, ...extra });
const OFFER = (n: number) => `6666666${n}-6666-4666-8666-666666666666`;
const polo = () => ({ v: 1, kind: 'products', items: [
  offer(OFFER(1), 'M', 'a', 219000), offer(OFFER(2), 'M', 'b', 234000), offer(OFFER(3), 'L', 'a', 219000),
  offer(OFFER(4), 'L', 'b', 234000, { availability: 'out_of_stock' })] });
const sellerRows = (view: View) => all(view, node => node.attributes.role === 'radio');

test('MCP App view: offers of one product are one card; the detail shows size, seller rows and delivery, and the chosen offer goes into the cart', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { query: 'polo', shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: polo() });
  assert.match(view.text(), /Search results \(1\)/); assert.equal(cards(view).length, 1);
  assert.match(view.text(), /From 219[.,\s ]?000/); assert.match(view.text(), /ShowMeOut Official \+ 1 other sellers/);
  assert.match(view.text(), /sellers and delivery fees are synthetic data/);
  openCard(view);
  assert.match(view.text(), /Delivery 20[.,\s ]?000 VND · estimated/); assert.match(view.text(), /Free delivery · estimated/);
  button(view, 'Size L - Basic polo shirt').fire('click');
  assert.equal(sellerRows(view).length, 2); assert.match(sellerRows(view)[1]!.className, /off/); // Out-of-stock seller cannot be chosen.
  sellerRows(view)[1]!.fire('click'); assert.match(view.text(), /219[.,\s ]?000/); assert(!/234[.,\s ]?000 +Order/.test(view.text()));
  button(view, 'Size M - Basic polo shirt').fire('click');
  sellerRows(view)[1]!.fire('click');
  assert.equal(sellerRows(view)[1]!.attributes['aria-checked'], 'true');
  button(view, 'One more').fire('click');
  button(view, 'Add to cart').fire('click');
  await nextCall(view, 'get_active_cart'); ok(view, { v: 1, kind: 'cart' });
  assert.deepEqual((await nextCall(view, 'prepare_mutation')).items, [{ variantId: OFFER(2), quantity: 2 }]);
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
  assert.match(button(view, 'Check out Archive 31 separately').textContent, /Check out Archive 31\s*150[.,\s ]?000/);
  button(view, 'Check out VESNA separately').fire('click');
  assert.match(button(view, 'Check out VESNA separately').textContent, /Check out VESNA\s*450[.,\s ]?000/);
  assert.deepEqual(await nextCall(view, 'prepare_mutation'), { shoppingSession: SESSION, operationId: last(view.posted, 'tools/call').params!.arguments!.operationId,
    type: 'create_checkout', cartId: CART, expectedRevision: 1, sellerId: 'vesna' });
});

test('MCP App view: pictures are drawn locally, and a retailer picture is used only when it is https', async () => {
  const view = mountView(); await connected(view);
  const withImage = { ...offer(OFFER(1), 'M', 'a', 219000), imageUrl: 'https://retailer.example/assets/polo.svg', productId: 'p1' };
  const plain = { ...offer(OFFER(2), 'M', 'a', 219000), imageUrl: 'http://retailer.example/assets/polo.svg', productId: 'p2', productTitle: 'Other top' };
  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'products', items: [withImage, plain] } });
  // One drawn picture per product; the colour dots are separate, tiny svgs.
  assert.equal(all(view, node => node.tag === 'svg' && node.attributes.class !== 'dot').length, 2);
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
  assert.deepEqual(all(view, node => node.tag === 'button').filter(node => node.className !== 'icon').map(node => node.textContent), ['View remaining cart', 'Back to shop']);
  button(view, 'View remaining cart').fire('click');
  assert.deepEqual(await nextCall(view, 'get_active_cart'), { shoppingSession: SESSION });
});

test('MCP App view: picking size, seller and quantity is a notification (local only); adding is a tool_call; a view without tool access sends a prompt', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-result', { structuredContent: polo() });
  openCard(view);
  const before = view.posted.length;
  button(view, 'Size L - Basic polo shirt').fire('click');
  sellerRows(view)[0]!.fire('click');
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
  openCard(plain); button(plain, 'Add to cart').fire('click'); await tick();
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
  assert.match(bare.text(), /Shop/); assert(button(bare, 'Search Tops'));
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
  // A shortcut searches again, and found products replace the empty screen.
  button(view, 'Search Tops').fire('click'); assert.deepEqual(await nextCall(view, 'search_products'), { query: 'Tops', shoppingSession: SESSION });
  ok(view, polo()); await tick();
  assert.equal(cards(view).length, 1);
});

test('MCP App view: tapping the detail picture opens a large viewer in the same frame; Close, Esc and the backdrop close it', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { query: 'polo', shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: polo() });
  openCard(view);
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
  button(view, 'Check out, split across 2 sellers').fire('click');
  const checkoutOf = (id: string, seller: string, total: number) => ({ v: 1, kind: 'checkout', checkout: { id, status: 'requires_buyer', total, currency: 'VND',
    expiresAt: '2099-10-12T10:00:00Z', continueUrl: `https://retailer.example/checkout/continue?token=${seller}`, seller: { id: seller.toLowerCase(), name: seller } } });
  // Each seller in turn on the same cart; every split bumps the cart revision by one.
  const first = await nextCall(view, 'prepare_mutation');
  assert.deepEqual([first.type, first.cartId, first.expectedRevision, first.sellerId], ['create_checkout', CART, 1, 'vesna']);
  ok(view); await nextCall(view, 'execute_mutation'); ok(view, checkoutOf(OFFER(7), 'VESNA', 150000));
  const second = await nextCall(view, 'prepare_mutation');
  assert.deepEqual([second.expectedRevision, second.sellerId], [2, 'archive 31']);
  ok(view); await nextCall(view, 'execute_mutation'); ok(view, checkoutOf(OFFER(8), 'Archive 31', 150000)); await tick();
  assert.match(view.text(), /Checkout by seller/); assert.match(view.text(), /Grand total/);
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
