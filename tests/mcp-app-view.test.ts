import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { mcpAppHtml } from '../apps/api/mcp-app-view.ts';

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
  const document = { getElementById: () => app, createElement: (tag: string) => new FakeNode(tag), documentElement: root };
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
  view.notify('ui/notifications/tool-input', { arguments: { query: 'ao thun', shoppingSession: session } });
  assert.match(view.text(), /Đang tìm "ao thun"/); assert(!view.text().includes(session));

  view.notify('ui/notifications/tool-result', { isError: true, content: [{ type: 'text', text: 'ownership_denied' }] });
  assert.match(view.text(), /Không thực hiện được/); assert.match(view.text(), /không thuộc phiên mua sắm hiện tại/);
  // A late tool-input must not replace the result already shown.
  view.notify('ui/notifications/tool-input', { arguments: { query: 'khac' } }); assert(!view.text().includes('khac'));

  view.notify('ui/notifications/tool-result', { isError: true, content: [{ type: 'text', text: 'brand_new_code' }] });
  assert.match(view.text(), /mã lỗi: brand_new_code/);
  view.notify('ui/notifications/tool-result', { isError: true, content: [{ type: 'text', text: 'Input validation error: <b>x</b>' }] });
  assert.match(view.text(), /Yêu cầu không hợp lệ/); assert(!view.text().includes('<b>'));

  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'status', state: 'failed', error: 'variant_unavailable' } });
  assert.match(view.text(), /hết hàng hoặc giá chưa được cập nhật/);
});

const SESSION = 'S'.repeat(43);
const ITEM = '11111111-1111-4111-8111-111111111111';
const CART = '33333333-3333-4333-8333-333333333333';
const products = { v: 1, kind: 'products', items: [
  { id: ITEM, title: 'Áo thun', priceMinor: 150000, currency: 'VND', availability: 'in_stock', snapshotFresh: true },
  { id: '22222222-2222-4222-8222-222222222222', title: 'Cũ', priceMinor: null, currency: 'VND', availability: 'unknown', snapshotFresh: false }] };
const cartOf = (lines: { quantity: number; catalogId?: string }[], extra: Record<string, unknown> = {}) => {
  const items = lines.map(line => ({ variantId: 'shirt-01-M', title: 'Áo thun', unitPrice: 150000, ...line }));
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
const pickFirst = (view: View, qty = '1') => {
  const boxes: FakeNode[] = []; view.app.find(node => { if (node.type === 'checkbox') boxes.push(node); return false; });
  boxes[0]!.checked = true; boxes[0]!.fire('change'); view.app.find(node => node.type === 'number')!.value = qty;
  view.app.find(node => node.tag === 'button')!.fire('click');
};
const button = (view: View, label: string) => view.app.find(node => node.tag === 'button' && (node.attributes['aria-label'] === label || node.textContent === label))!;
const connected = async (view: View) => {
  view.reply('ui/initialize', { hostCapabilities: { serverTools: {}, updateModelContext: {} }, hostContext: {} }); await tick();
};

test('MCP App view: cancelled, empty and product list', async () => {
  const view = mountView();
  view.reply('ui/initialize', {}); await tick();
  view.notify('ui/notifications/tool-cancelled', { reason: 'user' });
  assert.match(view.text(), /đã bị hủy/);
  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'products', items: [] } });
  assert.match(view.text(), /Không có sản phẩm phù hợp/);
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  assert.match(view.text(), /Kết quả tìm kiếm \(2\)/); assert.match(view.text(), /Chưa xác nhận/);
  const boxes: FakeNode[] = []; view.app.find(node => { if (node.type === 'checkbox') boxes.push(node); return false; });
  assert.equal(boxes.length, 1); // Stale snapshots cannot be selected.
  const send = view.app.find(node => node.tag === 'button')!; assert.equal(send.disabled, true);
  boxes[0]!.checked = true; boxes[0]!.fire('change'); assert.equal(send.disabled, false);
});

test('MCP App view: "Thêm vào giỏ" adds to the cart directly, then edits it in place without chat messages', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  pickFirst(view, '3');
  // No session yet: the view starts one, then prepares and executes one operation.
  assert.deepEqual(await nextCall(view, 'start_shopping_session'), {});
  ok(view, undefined, JSON.stringify({ shoppingSession: SESSION }));
  const prepare = await nextCall(view, 'prepare_mutation');
  assert.equal(prepare.shoppingSession, SESSION); assert.match(prepare.operationId, /^[0-9a-f-]{36}$/);
  assert.deepEqual({ type: prepare.type, items: prepare.items }, { type: 'create_cart', items: [{ variantId: ITEM, quantity: 3 }] });
  ok(view);
  const execute = await nextCall(view, 'execute_mutation');
  assert.deepEqual(execute, { shoppingSession: SESSION, id: prepare.operationId });
  ok(view, cartOf([{ quantity: 3, catalogId: ITEM }])); await tick();
  assert.match(view.text(), /Giỏ hàng/); assert.match(view.text(), /450[.\s ]?000/);
  assert(!view.posted.some(message => message.method === 'ui/message')); // Nothing is typed into the chat.
  // Claude is told about the session and cart through the model context, not through a message.
  const context = last(view.posted, 'ui/update-model-context').params!.content[0].text as string;
  assert(context.includes(SESSION)); assert(context.includes(CART));

  button(view, 'Tăng số lượng Áo thun').fire('click');
  const edit = await nextCall(view, 'prepare_mutation');
  assert.deepEqual({ type: edit.type, cartId: edit.cartId, expectedRevision: edit.expectedRevision, items: edit.items },
    { type: 'replace_cart', cartId: CART, expectedRevision: 1, items: [{ variantId: ITEM, quantity: 4 }] });
  assert.notEqual(edit.operationId, prepare.operationId);
  ok(view); await nextCall(view, 'execute_mutation');
  ok(view, { ...cartOf([{ quantity: 4, catalogId: ITEM }]), cart: { ...cartOf([{ quantity: 4, catalogId: ITEM }]).cart, revision: 2 } }); await tick();
  assert.match(view.text(), /phiên bản 2/); assert.match(view.text(), /600[.\s ]?000/);

  // Removing the last line cancels the cart instead of sending an empty replace_cart.
  button(view, 'Xóa Áo thun').fire('click');
  const cancel = await nextCall(view, 'prepare_mutation');
  assert.deepEqual({ type: cancel.type, cartId: cancel.cartId, expectedRevision: cancel.expectedRevision }, { type: 'cancel_cart', cartId: CART, expectedRevision: 2 });
  assert(!('items' in cancel));
});

test('MCP App view: a session from Claude is reused, and picked products merge into the open cart', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { query: 'ao', shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 2, catalogId: ITEM }]) });
  assert.equal(button(view, 'Chọn thêm sản phẩm'), undefined);
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 2, catalogId: ITEM }]) });
  button(view, 'Chọn thêm sản phẩm').fire('click');
  pickFirst(view, '2');
  const prepare = await nextCall(view, 'prepare_mutation'); // No start_shopping_session: Claude's session is adopted.
  assert.equal(prepare.shoppingSession, SESSION);
  assert.deepEqual(prepare.items, [{ variantId: ITEM, quantity: 4 }]);
  ok(view); await nextCall(view, 'execute_mutation');
  ok(view, cartOf([{ quantity: 4, catalogId: ITEM }])); await tick();
  assert(!(last(view.posted, 'ui/update-model-context').params!.content[0].text as string).includes(SESSION)); // Claude already has it.
});

test('MCP App view: voucher, checkout, and an uncertain execution is recovered instead of repeated', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 1, catalogId: ITEM }], { vouchers: [{ code: 'OLD', status: 'accepted' }, { code: 'BAD', status: 'rejected' }] }) });
  assert.match(view.text(), /Đã áp dụng/); assert.match(view.text(), /Bị từ chối/);
  const code = view.app.find(node => node.type === 'text')!; code.value = ' NEW10 ';
  button(view, 'Áp mã').fire('click');
  const vouchers = await nextCall(view, 'prepare_mutation');
  assert.deepEqual({ type: vouchers.type, codes: vouchers.codes }, { type: 'set_vouchers', codes: ['OLD', 'NEW10'] });
  ok(view); await nextCall(view, 'execute_mutation');
  ok(view, { v: 1, kind: 'status', state: 'unknown' }); // Neither a cart nor a checkout came back.
  await tick(); assert.match(view.text(), /Trạng thái: unknown/);

  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 1, catalogId: ITEM }]) });
  button(view, 'Tạo thanh toán').fire('click');
  const checkoutPrepare = await nextCall(view, 'prepare_mutation'); assert.equal(checkoutPrepare.type, 'create_checkout');
  ok(view);
  const executed = await nextCall(view, 'execute_mutation');
  // The host lost the answer: the view must recover this operation, never prepare a new one.
  view.reply('tools/call', undefined, { code: -32000, message: 'connection lost' }); await tick();
  assert.match(view.text(), /Chưa rõ kết quả/);
  const preparedBefore = view.posted.filter(message => message.method === 'tools/call' && message.params!.name === 'prepare_mutation').length;
  button(view, 'Kiểm tra lại').fire('click');
  assert.deepEqual(await nextCall(view, 'recover_mutation'), { shoppingSession: SESSION, id: executed.id });
  const continueUrl = 'https://retailer.example/checkout/continue?token=t';
  ok(view, { v: 1, kind: 'checkout', checkout: { id: ITEM, status: 'requires_buyer', total: 150000, currency: 'VND', expiresAt: '2026-10-12T10:00:00Z', continueUrl } }); await tick();
  assert.equal(view.posted.filter(message => message.method === 'tools/call' && message.params!.name === 'prepare_mutation').length, preparedBefore);
  button(view, 'Mở trang xác nhận của retailer').fire('click');
  assert.equal(last(view.posted, 'ui/open-link').params!.url, continueUrl);
  view.reply('ui/open-link', {}); await tick();
  button(view, 'Kiểm tra trạng thái đơn').fire('click');
  assert.deepEqual(await nextCall(view, 'get_checkout'), { shoppingSession: SESSION, id: ITEM });

  view.notify('ui/notifications/tool-result', { structuredContent: { v: 1, kind: 'checkout',
    checkout: { id: ITEM, status: 'requires_buyer', total: 1, currency: 'VND', expiresAt: '2026-10-12T10:00:00Z', continueUrl: 'javascript:alert(1)' } } });
  assert.equal(button(view, 'Mở trang xác nhận của retailer'), undefined); // Only https handoff links get a button.
});

test('MCP App view: tool errors are shown in words, and a conflict reloads the cart', async () => {
  const view = mountView(); await connected(view);
  view.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  view.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 1, catalogId: ITEM }]) });
  button(view, 'Tăng số lượng Áo thun').fire('click');
  await nextCall(view, 'prepare_mutation');
  view.reply('tools/call', { isError: true, content: [{ type: 'text', text: 'variant_unavailable' }] }); await tick();
  assert.match(view.text(), /hết hàng hoặc giá chưa được cập nhật/);
  button(view, 'Tăng số lượng Áo thun').fire('click');
  await nextCall(view, 'prepare_mutation');
  view.reply('tools/call', { isError: true, content: [{ type: 'text', text: 'same_revision_conflict' }] });
  assert.deepEqual(await nextCall(view, 'get_cart'), { shoppingSession: SESSION, id: CART });
  ok(view, cartOf([{ quantity: 5, catalogId: ITEM }])); await tick();
  assert.match(view.text(), /đã tải lại/);
});

test('MCP App view: without catalog ids or tool proxying it falls back to a message, then to copyable text', async () => {
  const noIds = mountView(); await connected(noIds);
  noIds.notify('ui/notifications/tool-input', { arguments: { shoppingSession: SESSION } });
  noIds.notify('ui/notifications/tool-result', { structuredContent: cartOf([{ quantity: 1 }]) });
  assert.equal(button(noIds, 'Tăng số lượng Áo thun'), undefined); // Cannot send replace_cart without canonical ids.
  assert.match(noIds.text(), /hãy nhắn cho Claude/);

  const view = mountView(); view.reply('ui/initialize', {}); await tick(); // Host did not advertise serverTools.
  view.notify('ui/notifications/tool-result', { structuredContent: products });
  pickFirst(view, '3');
  await nextCall(view, 'start_shopping_session');
  view.reply('tools/call', undefined, { code: -32601, message: 'Method not found' }); await tick();
  const sent = last(view.posted, 'ui/message');
  assert.match(sent.params!.content[0].text, new RegExp('3 × Áo thun \\(variantId: ' + ITEM + '\\)'));
  view.reply('ui/message', {}); await tick();
  assert.match(view.text(), /nhờ Claude làm giúp/);
  const calls = view.posted.filter(message => message.method === 'tools/call').length;
  pickFirst(view, '1'); // The host is now known not to proxy tools: no further tools/call attempts.
  assert.equal(view.posted.filter(message => message.method === 'tools/call').length, calls);
  view.reply('ui/message', undefined, { code: -32601, message: 'unsupported' }); await tick();
  assert.match(view.text(), /sao chép đoạn dưới đây/);
});
