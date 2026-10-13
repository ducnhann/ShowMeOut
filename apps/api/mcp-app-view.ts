// MCP Apps view for ShowMeOut: one self-contained page served as the ui:// resource.
// It makes no network request and loads no external script. Every value from a tool result is rendered with
// textContent, so retailer text can never become markup.
// Actions run directly: the view asks the host to proxy tools/call to the same MCP tools Claude uses (start_shopping_session,
// get_active_cart, prepare_mutation, execute_mutation, recover_mutation, get_cart, get_checkout), so "add to cart", quantity, remove, voucher and
// "create checkout" change the retailer cart and redraw it without a chat message. The shopping session lives only in this
// page's memory (never stored; the CSP allows no network). It is adopted from the host's tool-input when Claude made the call, or
// started by the view and then shared with Claude through ui/update-model-context so both act on one cart. Each tool result is a
// separate view instance, so "add to cart" always reads the session's open cart (get_active_cart) first and merges into it.
// Hosts that cannot proxy tool calls fall back to ui/message (a request typed on the shopper's behalf), then to copyable text.
// The retailer checkout opens through ui/open-link; the buyer confirms on the retailer page, never here.
// Keep this string free of backticks and dollar-brace sequences (it is a raw template literal).
export const mcpAppHtml = String.raw`<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ShowMeOut</title>
<style>
:root{color-scheme:light dark;--fg:#1f2328;--muted:#59636e;--line:#d1d9e0;--card:#ffffff;--soft:#f3f5f7;--accent:#0b5cad;--accent-fg:#ffffff;--ok:#1a7f37;--warn:#8a5a00;--bad:#c4262e}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--fg:#e6edf3;--muted:#9aa4af;--line:#3b434d;--card:#161b22;--soft:#1f2630;--accent:#58a6ff;--accent-fg:#0d1117;--ok:#3fb950;--warn:#d29922;--bad:#ff7b72}}
:root[data-theme="dark"]{--fg:#e6edf3;--muted:#9aa4af;--line:#3b434d;--card:#161b22;--soft:#1f2630;--accent:#58a6ff;--accent-fg:#0d1117;--ok:#3fb950;--warn:#d29922;--bad:#ff7b72}
*{box-sizing:border-box}
body{margin:0;padding:12px;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--fg);background:transparent}
h1{font-size:15px;margin:0 0 4px}
h2{font-size:13.5px;margin:12px 0 6px;word-break:break-word}
p{margin:0 0 10px}
.muted{color:var(--muted);font-size:12.5px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(176px,1fr));gap:10px}
.card{border:1px solid var(--line);border-radius:10px;padding:10px;background:var(--card);display:flex;flex-direction:column;gap:6px}
.card.on{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
.thumb{height:60px;border-radius:8px;background:var(--soft);display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:600;color:var(--muted)}
.title{font-weight:600;font-size:13.5px;word-break:break-word}
.price{font-variant-numeric:tabular-nums}
.badge{display:inline-block;width:fit-content;font-size:11.5px;padding:1px 8px;border-radius:999px;border:1px solid currentColor}
.ok{color:var(--ok)}.warn{color:var(--warn)}.bad{color:var(--bad)}
.pick{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;font-size:13px}
.pick label{display:flex;align-items:center;gap:6px}
input[type=number]{width:58px;padding:3px 6px;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--fg);font:inherit}
input[type=text]{flex:1;min-width:0;padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--fg);font:inherit}
.bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:12px;padding-top:10px;border-top:1px solid var(--line)}
.acts{display:flex;gap:8px;flex-wrap:wrap}
.form{display:flex;gap:8px;margin-top:10px}
button{font:inherit;padding:7px 14px;border-radius:8px;border:1px solid var(--accent);background:var(--accent);color:var(--accent-fg);cursor:pointer}
button.ghost{background:transparent;color:var(--fg);border-color:var(--line)}
button.mini{padding:2px 9px;line-height:1.3}
button:disabled{opacity:.5;cursor:not-allowed}
.busy{pointer-events:none;opacity:.7}
.rows{border:1px solid var(--line);border-radius:10px;background:var(--card);overflow:hidden}
.row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 12px;border-top:1px solid var(--line)}
.row:first-child{border-top:0}
.row .name{min-width:0;word-break:break-word}
.row .amt{white-space:nowrap;font-variant-numeric:tabular-nums}
.ctl{display:flex;align-items:center;gap:6px;white-space:nowrap}
.qty{min-width:22px;text-align:center;font-variant-numeric:tabular-nums}
.tot{font-weight:600}
.note{margin-top:10px}
.chips{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:12.5px}
button.chip{padding:2px 10px;background:transparent;color:var(--fg);border-color:var(--line)}
button.chip.on{border-color:var(--accent);color:var(--accent);font-weight:600}
.offers{display:flex;flex-direction:column;gap:4px;font-size:12.5px}
.offer{display:flex;gap:6px;align-items:flex-start}
.offer.on{font-weight:600}
textarea,input[readonly]{width:100%;margin-top:6px;padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--fg);font:inherit}
</style>
</head>
<body>
<main id="app" aria-live="polite"><p class="muted">Đang kết nối với Claude...</p></main>
<script>
(function () {
  'use strict';
  var app = document.getElementById('app');
  var seq = 1;
  var waiting = {};
  var frame = 0;
  var answered = false;
  var SESSION_RE = /^[A-Za-z0-9_-]{43}$/;
  // host.tools: 'yes' = the host advertised serverTools, 'unknown' = try it once, 'no' = it failed, use ui/message instead.
  var host = { tools: 'unknown', context: false };
  // The shopping session lives only here. own = this view started it (so Claude must be told); otherwise Claude's call supplied it.
  var S = { session: null, own: false, cart: null, products: null, groups: null, op: null, busy: false };
  var noticeEl = null;
  var CART_STATUS = { active: 'Đang mở', canceled: 'Đã hủy', checked_out: 'Đã chuyển sang bước thanh toán' };
  var CHECKOUT_STATUS = { requires_buyer: 'Chờ bạn xác nhận trên trang của retailer', completed: 'Đã đặt đơn giả lập, không thu tiền', canceled: 'Đã hủy' };
  var AVAILABILITY = { in_stock: ['Còn hàng', 'ok'], out_of_stock: ['Hết hàng', 'bad'] };
  // Error codes the tools return (the text of an isError result), in words a shopper can act on.
  var ERRORS = {
    shopping_session_required: 'Thiếu phiên mua sắm. Hãy nhắn Claude dùng lại phiên mua sắm hiện tại.',
    shopping_session_expired: 'Phiên mua sắm đã hết hạn (24 giờ). Hãy nhờ Claude bắt đầu phiên mới.',
    ownership_denied: 'Giỏ hàng hoặc thao tác này không thuộc phiên mua sắm hiện tại. Hãy nhắn Claude dùng lại phiên mua sắm hiện tại.',
    grant_inactive: 'Quyền mua sắm của phiên này đang bị tạm dừng.',
    variant_unavailable: 'Sản phẩm đã hết hàng hoặc giá chưa được cập nhật. Hãy tìm lại sản phẩm.',
    not_found: 'Không tìm thấy sản phẩm hoặc giỏ hàng này.',
    operation_not_found: 'Không tìm thấy thao tác này.',
    operation_payload_conflict: 'Đang có một thao tác khác chờ xử lý. Claude cần hoàn tất hoặc tra lại thao tác đó trước.',
    operation_slot_conflict: 'Đang có một thao tác khác chờ xử lý. Claude cần hoàn tất hoặc tra lại thao tác đó trước.',
    revision_conflict: 'Giỏ hàng vừa thay đổi. Hãy tải lại giỏ trước khi sửa.',
    active_cart_exists: 'Phiên này đã có một giỏ hàng đang mở; sản phẩm được thêm vào giỏ đó.',
    cart_not_active: 'Giỏ hàng này không còn mở (đã hủy hoặc đã sang bước thanh toán).',
    cart_expired: 'Giỏ hàng đã hết hạn. Hãy thêm sản phẩm vào giỏ mới.',
    out_of_stock: 'Có sản phẩm vừa hết hàng ở retailer.',
    price_changed: 'Giá ở retailer vừa thay đổi. Hãy tải lại giỏ để xem giá mới.',
    invalid_search: 'Yêu cầu tìm kiếm không hợp lệ.',
    rate_limited: 'Có quá nhiều yêu cầu. Hãy thử lại sau một phút.',
    shopping_rate_limited: 'Có quá nhiều yêu cầu. Hãy thử lại sau một phút.',
    shopping_capacity_reached: 'Hệ thống đang quá tải. Hãy thử lại sau.',
    retailer_busy: 'Retailer đang bận. Hãy thử lại sau ít phút.',
    retailer_response_rejected: 'Retailer trả về dữ liệu không hợp lệ nên thao tác bị dừng. Hãy thử lại sau.',
    commerce_unavailable: 'Retailer tạm thời không phản hồi. Hãy thử lại sau.',
    catalog_unavailable: 'Catalog tạm thời không phản hồi. Hãy thử lại sau.',
    no_view_data: 'Thao tác đã gửi nhưng giao diện chưa nhận được kết quả. Hãy nhờ Claude xem lại giỏ hàng.'
  };

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function vnd(value) {
    return typeof value === 'number' && isFinite(value) ? new Intl.NumberFormat('vi-VN').format(value) + ' ₫' : 'Chưa có giá';
  }
  function clampQty(value) {
    var n = parseInt(value, 10);
    return isNaN(n) ? 1 : Math.max(1, Math.min(20, n));
  }
  function when(value) {
    var d = new Date(value);
    return isNaN(d.getTime()) ? '' : d.toLocaleString('vi-VN');
  }
  function row(name, amount, cls) {
    var r = el('div', 'row' + (cls ? ' ' + cls : ''));
    add(r, el('span', 'name', name), el('span', 'amt', amount));
    return r;
  }
  function button(text, cls, onClick, label) {
    var b = el('button', cls || '', text);
    if (label) b.setAttribute('aria-label', label);
    b.addEventListener('click', onClick);
    return b;
  }
  function message(text) { clear(app); add(app, el('p', 'muted', text)); schedule(); }
  function describeError(code) {
    if (typeof code !== 'string' || !/^[a-z_]{1,64}$/.test(code)) return 'Yêu cầu không hợp lệ.';
    return Object.prototype.hasOwnProperty.call(ERRORS, code) ? ERRORS[code] : 'Không thực hiện được (mã lỗi: ' + code + ').';
  }
  // Idempotency key for one prepare/execute pair; it is not a secret, so a weaker fallback generator is acceptable.
  function uuid() {
    var c = window.crypto; var b = new Uint8Array(16);
    if (c && c.randomUUID) return c.randomUUID();
    if (c && c.getRandomValues) c.getRandomValues(b); else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = []; for (var j = 0; j < 16; j++) h.push((b[j] + 256).toString(16).slice(1));
    return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' + h.slice(6, 8).join('') + '-' + h.slice(8, 10).join('') + '-' + h.slice(10).join('');
  }

  // --- JSON-RPC over postMessage with the host ---
  function post(msg) { window.parent.postMessage(msg, '*'); }
  function notify(method, params) { post({ jsonrpc: '2.0', method: method, params: params || {} }); }
  function request(method, params, ms) {
    return new Promise(function (resolve, reject) {
      var id = seq++;
      var timer = setTimeout(function () { delete waiting[id]; reject(new Error('timeout')); }, ms || 8000);
      waiting[id] = { resolve: resolve, reject: reject, timer: timer };
      post({ jsonrpc: '2.0', id: id, method: method, params: params || {} });
    });
  }
  window.addEventListener('message', function (event) {
    if (event.source !== window.parent) return;
    var m = event.data;
    if (!m || m.jsonrpc !== '2.0') return;
    if (m.method === undefined && m.id !== undefined) {
      var w = waiting[m.id];
      if (!w) return;
      clearTimeout(w.timer);
      delete waiting[m.id];
      if (m.error) w.reject(new Error(m.error.message || 'error')); else w.resolve(m.result);
      return;
    }
    if (m.id !== undefined) {
      if (m.method === 'ui/resource-teardown' || m.method === 'ping') post({ jsonrpc: '2.0', id: m.id, result: {} });
      else post({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
      return;
    }
    if (m.method === 'ui/notifications/tool-result') { answered = true; show(m.params); }
    else if (m.method === 'ui/notifications/tool-input') { var args = m.params && m.params.arguments; adopt(args); if (!answered) loading(args); }
    else if (m.method === 'ui/notifications/tool-cancelled') { answered = true; message('Thao tác đã bị hủy trước khi có kết quả.'); }
    else if (m.method === 'ui/notifications/host-context-changed') applyContext(m.params);
  });
  function applyContext(ctx) {
    if (ctx && (ctx.theme === 'dark' || ctx.theme === 'light')) document.documentElement.setAttribute('data-theme', ctx.theme);
  }
  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(function () {
      frame = 0;
      notify('ui/notifications/size-changed', { height: Math.ceil(document.documentElement.getBoundingClientRect().height) });
    });
  }

  // --- tool calls proxied by the host ---
  function callTool(name, args) {
    return request('tools/call', { name: name, arguments: args || {} }, host.tools === 'yes' ? 30000 : 10000);
  }
  function firstText(result) {
    var c = result && Array.isArray(result.content) ? result.content[0] : null;
    return c && c.type === 'text' && typeof c.text === 'string' ? c.text : '';
  }
  function toolFailure(result) {
    var code = firstText(result); var e = new Error(code || 'tool_error'); e.tool = true; e.code = code; return e;
  }
  // A tool-level error (isError) is a real answer from the retailer side; anything else is a host or transport failure.
  function checked(result) {
    if (!result || typeof result !== 'object') throw new Error('bad_host_result');
    if (result.isError) throw toolFailure(result);
    return result;
  }
  function viewData(result) {
    var d = result.structuredContent;
    if (!d || d.v !== 1) { var e = new Error('no_view_data'); e.tool = true; e.code = 'no_view_data'; throw e; }
    return d;
  }
  function adopt(args) {
    if (args && typeof args.shoppingSession === 'string' && SESSION_RE.test(args.shoppingSession) && args.shoppingSession !== S.session) {
      S.session = args.shoppingSession; S.own = false;
    }
  }
  function ensureSession() {
    if (S.session) return Promise.resolve(S.session);
    return callTool('start_shopping_session', {}).then(checked).then(function (r) {
      var d; try { d = JSON.parse(firstText(r)); } catch (e) { d = null; }
      if (!d || typeof d.shoppingSession !== 'string' || !SESSION_RE.test(d.shoppingSession)) throw new Error('bad_session');
      S.session = d.shoppingSession; S.own = true;
      return S.session;
    });
  }
  // One shopper action = one prepared operation with its own id, executed once; recover_mutation resolves an uncertain one.
  function mutate(intent) {
    return ensureSession().then(function (session) {
      var op = { id: uuid(), stage: 'preparing' }; S.op = op;
      var args = { shoppingSession: session, operationId: op.id };
      Object.keys(intent).forEach(function (key) { args[key] = intent[key]; });
      return callTool('prepare_mutation', args).then(checked).then(function () {
        op.stage = 'executing';
        return callTool('execute_mutation', { shoppingSession: session, id: op.id });
      }).then(checked).then(viewData);
    });
  }
  function read(name, id) {
    return function () { return callTool(name, { shoppingSession: S.session, id: id }).then(checked).then(viewData); };
  }

  function setNotice(text, kind) {
    if (!noticeEl) return;
    noticeEl.className = 'note ' + (kind || 'muted');
    noticeEl.textContent = text;
  }
  function done() { S.busy = false; app.classList.remove('busy'); }
  // Runs one action. fn is null when it cannot run directly; fallbackText is the request typed on the shopper's behalf.
  function act(label, fn, fallbackText, mutating) {
    if (S.busy) return;
    if (!fn || host.tools === 'no') { ask(fallbackText); return; }
    S.busy = true; app.classList.add('busy'); setNotice(label + '...', 'muted'); schedule();
    fn().then(function (data) {
      done(); host.tools = 'yes';
      if (mutating && data.kind === 'status' && data.error === 'revision_conflict' && S.session) { reload(); return; }
      applyState(data); render(data); shareContext(data);
    }).catch(function (e) {
      done();
      if (e && e.chat) { ask(fallbackText); return; }
      if (e && e.tool) { toolError(e); return; }
      // The prepared operation may have reached the retailer: never send a second one, check the first instead.
      if (mutating && S.op && S.op.stage === 'executing') { render({ v: 1, kind: 'status', state: 'unknown_outcome' }); return; }
      host.tools = 'no'; ask(fallbackText);
    });
  }
  function toolError(e) { setNotice(describeError(e.code), 'bad'); schedule(); }
  function activeCart() {
    return callTool('get_active_cart', { shoppingSession: S.session }).then(checked).then(viewData);
  }
  // The retailer refused a change made against an older revision: show the cart as it is now and let the shopper redo it.
  function reload() {
    S.busy = true; app.classList.add('busy');
    activeCart().then(function (d) {
      done(); applyState(d); render(d, { text: 'Giỏ hàng vừa thay đổi nên mình đã tải lại. Hãy thử lại thao tác.', kind: 'muted' }); shareContext(d);
    }).catch(function () { done(); render({ v: 1, kind: 'status', state: 'failed_confirmed', error: 'revision_conflict' }); });
  }
  // Last resort for hosts that cannot proxy tool calls: a message typed for the shopper, else text to copy.
  function ask(text) {
    setNotice('Đang gửi yêu cầu cho Claude...', 'muted');
    request('ui/message', { role: 'user', content: [{ type: 'text', text: text }] }).then(function () {
      setNotice('Host này chưa cho giao diện thao tác trực tiếp nên mình đã nhờ Claude làm giúp. Kết quả sẽ hiện trong khung chat.', 'muted');
      schedule();
    }).catch(function () {
      setNotice('Giao diện này chưa gửi được yêu cầu cho Claude. Hãy sao chép đoạn dưới đây và gửi trong khung chat.', 'muted');
      var area = el('textarea'); area.readOnly = true; area.rows = 3; area.value = text;
      area.addEventListener('focus', function () { area.select(); });
      if (noticeEl) add(noticeEl, area);
      schedule();
    });
  }
  function applyState(data) {
    if (data.kind === 'cart') { S.cart = data.cart && data.cart.status === 'active' ? data.cart : null; S.op = null; }
    else if (data.kind === 'checkout' && data.checkout) { S.op = null; }
    else if (data.kind === 'status' && data.state !== 'unknown_outcome') S.op = null;
  }
  // Tell Claude what the view just did, so a later chat request works on the same session and cart (best effort).
  function shareContext(data) {
    if (!host.context) return;
    var parts = ['Giao diện ShowMeOut vừa thao tác trực tiếp với retailer, không qua tin nhắn.'];
    if (S.own && S.session) parts.push('shoppingSession (phiên mua sắm, giữ bí mật, dùng cho mọi tool mua sắm): ' + S.session + '.');
    if (data.kind === 'cart' && data.cart) {
      var c = data.cart;
      parts.push('Giỏ ' + c.id + ' (' + (CART_STATUS[c.status] || c.status) + ', phiên bản ' + c.revision + '), tổng ' + vnd(c.total) + ': ' +
        (c.items.length ? c.items.map(function (l) { return l.quantity + ' × ' + l.title; }).join('; ') : 'trống') + '.');
    } else if (data.kind === 'checkout' && data.checkout) {
      parts.push('Checkout ' + data.checkout.id + ' (' + (CHECKOUT_STATUS[data.checkout.status] || data.checkout.status) + ').');
    } else return;
    request('ui/update-model-context', { content: [{ type: 'text', text: parts.join(' ') }] }).catch(function () {});
  }

  function loading(args) {
    var list = args && Array.isArray(args.queries) ? args.queries : [args && args.query];
    var query = list.filter(function (q) { return typeof q === 'string' && q.trim(); }).slice(0, 5)
      .map(function (q) { return q.trim(); }).join('", "').slice(0, 200);
    message(query ? 'Đang tìm "' + query + '"...' : 'Đang tải kết quả...');
  }
  function failure(result) {
    clear(app);
    add(app, el('h1', '', 'Không thực hiện được'));
    add(app, el('p', 'bad', describeError(firstText(result))));
    add(app, el('p', 'muted', 'Claude nhận được cùng mã lỗi này và có thể giải thích bước tiếp theo.'));
    schedule();
  }

  function show(result) {
    if (result && result.isError) { failure(result); return; }
    var data = result && result.structuredContent;
    if (!data || data.v !== 1) { message('Kết quả này chưa có giao diện. Xem nội dung văn bản ở trên.'); return; }
    applyState(data);
    render(data);
  }
  function render(data, note) {
    clear(app);
    noticeEl = el('div', 'note muted');
    if (data.kind === 'products') {
      S.products = Array.isArray(data.items) ? data.items : []; S.groups = Array.isArray(data.groups) ? data.groups : null;
      products(S.products, false, S.groups);
    }
    else if (data.kind === 'product') { S.products = data.item ? [data.item] : []; S.groups = null; products(S.products, true, null); }
    else if (data.kind === 'cart' && data.cart) cart(data.cart);
    else if (data.kind === 'cart') noCart();
    else if (data.kind === 'checkout' && data.checkout) checkout(data);
    else if (data.kind === 'status') status(data);
    else add(app, el('p', 'muted', 'Kết quả này chưa có giao diện. Xem nội dung văn bản ở trên.'));
    add(app, noticeEl);
    if (note) setNotice(note.text, note.kind);
    schedule();
  }

  // --- products: pick items, then add them to the retailer cart right here ---
  function addToCart(chosen) {
    var fallback = 'Hãy thêm vào giỏ hàng hiện có của tôi (không tạo giỏ mới nếu đã có): ' +
      chosen.map(function (c) { return c.qty + ' × ' + c.title + ' (variantId: ' + c.id + ')'; }).join('; ') + '. Dùng phiên mua sắm hiện tại.';
    act('Đang thêm vào giỏ', function () { return addLines(chosen, 2); }, fallback, true);
  }
  // Retailer answers that mean the open cart changed between reading it and adding: read it again and add once more.
  var RETRY = { revision_conflict: true, active_cart_exists: true };
  // One session, one cart: read the open cart first, merge into it with replace_cart, or create_cart when there is none.
  // A retried add is a new operation, but only after the retailer confirmed the previous one failed, so nothing is sent twice.
  function addLines(chosen, retries) {
    return ensureSession().then(activeCart).then(function (d) {
      var open = d.kind === 'cart' && d.cart && d.cart.status === 'active' ? d.cart : null;
      var intent;
      if (open) {
        var merged = mergeLines(open.items, chosen);
        if (!merged) { var e = new Error('needs_chat'); e.chat = true; throw e; }
        intent = { type: 'replace_cart', cartId: open.id, expectedRevision: open.revision, items: merged };
      } else {
        intent = { type: 'create_cart', items: chosen.map(function (c) { return { variantId: c.id, quantity: c.qty }; }) };
      }
      return mutate(intent).then(function (data) {
        return retries > 0 && data.kind === 'status' && RETRY[data.error] === true ? addLines(chosen, retries - 1) : data;
      }, function (e) {
        if (retries > 0 && e && e.tool && RETRY[e.code] === true) return addLines(chosen, retries - 1);
        throw e;
      });
    });
  }
  // Existing lines keep their quantity; chosen ones add to it (max 20 per line). Null when a line has no catalog id to resend.
  function mergeLines(items, chosen) {
    var list = []; var index = {};
    for (var i = 0; i < items.length; i++) {
      if (typeof items[i].catalogId !== 'string') return null;
      index[items[i].catalogId] = list.length; list.push({ variantId: items[i].catalogId, quantity: items[i].quantity });
    }
    chosen.forEach(function (c) {
      if (Object.prototype.hasOwnProperty.call(index, c.id)) list[index[c.id]].quantity = Math.min(20, list[index[c.id]].quantity + c.qty);
      else { index[c.id] = list.length; list.push({ variantId: c.id, quantity: c.qty }); }
    });
    return list;
  }
  // Offers of one product (sizes, colours, sellers) share productId and become one card; rows without it stand alone.
  function byProduct(rows) {
    var order = []; var map = {};
    rows.forEach(function (it) {
      var key = typeof it.productId === 'string' ? it.productId : it.id;
      if (!Object.prototype.hasOwnProperty.call(map, key)) { map[key] = []; order.push(key); }
      map[key].push(it);
    });
    return order.map(function (key) { return { key: key, rows: map[key] }; });
  }
  function opt(it, name) { return it && it.options && typeof it.options[name] === 'string' ? it.options[name] : null; }
  function distinct(rows, name) {
    var seen = [];
    rows.forEach(function (r) { var v = opt(r, name); if (v !== null && seen.indexOf(v) < 0) seen.push(v); });
    return seen;
  }
  function canSell(it) { return !!it && it.availability === 'in_stock' && it.snapshotFresh === true && typeof it.priceMinor === 'number'; }
  function delivery(d) {
    if (!d || typeof d.minDays !== 'number' || typeof d.maxDays !== 'number') return '';
    var days = d.minDays === d.maxDays ? d.minDays + ' ngày' : d.minDays + '–' + d.maxDays + ' ngày';
    var fee = typeof d.feeMinor !== 'number' ? 'phí giao chưa xác nhận' : d.feeMinor === 0 ? 'miễn phí giao' : 'phí giao ' + vnd(d.feeMinor);
    return 'Giao dự kiến ' + days + ' · ' + fee;
  }
  function products(items, single, groups) {
    // A multi-query search shows one section per query, but one selection and one button: everything goes into the same cart.
    var sections = [{ title: null, rows: items }];
    if (groups && groups.length) {
      var byId = {}; var shown = {};
      items.forEach(function (it) { if (it && typeof it.id === 'string') byId[it.id] = it; });
      sections = groups.map(function (g) {
        var ids = Array.isArray(g.itemIds) ? g.itemIds : [];
        return { title: typeof g.query === 'string' ? g.query : '', rows: ids.filter(function (id) {
          if (!Object.prototype.hasOwnProperty.call(byId, id) || shown[id]) return false; shown[id] = true; return true;
        }).map(function (id) { return byId[id]; }) };
      });
    }
    var total = 0;
    sections.forEach(function (section) { section.cards = byProduct(section.rows); total += section.cards.length; });
    add(app, el('h1', '', single ? 'Chi tiết sản phẩm' : 'Kết quả tìm kiếm (' + total + ')'));
    add(app, el('p', 'muted', 'Giá, tồn kho và giao hàng là ảnh chụp có hạn dùng; nhà bán và phí giao là dữ liệu giả lập. Retailer kiểm tra lại khi bạn thêm vào giỏ và khi xác nhận.'));
    if (!items.length) { add(app, el('p', '', 'Không có sản phẩm phù hợp.')); return; }
    var picked = {};
    var count = el('span', '', '');
    var send = el('button', '', 'Thêm vào giỏ');
    function refresh() {
      var n = Object.keys(picked).length;
      count.textContent = n ? 'Đã chọn ' + n + ' sản phẩm' : 'Chưa chọn sản phẩm nào';
      send.disabled = !n;
      schedule();
    }
    // One card per product: size and colour chips narrow the offers, the shopper picks a seller, and the chosen offer's own
    // variant id is what goes into the cart (the retailer prices that offer).
    function card(group) {
      var rows = group.rows; var first = rows[0];
      var name = typeof first.productTitle === 'string' ? first.productTitle : typeof first.title === 'string' ? first.title : '';
      var sizes = distinct(rows, 'size'); var colors = distinct(rows, 'color');
      var state = { size: sizes[0] || null, color: colors[0] || null, offer: null };
      var node = el('div', 'card');
      add(node, el('div', 'thumb', name.trim().charAt(0).toUpperCase() || '?'));
      add(node, el('div', 'title', name));
      var price = el('div', 'price'); var badge = el('span', 'badge'); var ship = el('div', 'muted');
      var choices = el('div', ''); var offers = el('div', 'offers');
      add(node, price, badge, ship, choices, offers);
      var qty = el('input'); qty.type = 'number'; qty.min = '1'; qty.max = '20'; qty.value = '1';
      qty.setAttribute('aria-label', 'Số lượng ' + name);
      var box = el('input'); box.type = 'checkbox'; box.setAttribute('aria-label', 'Chọn ' + name);
      // A product with no sellable offer at all (stale snapshot, out of stock) cannot be picked.
      if (rows.some(canSell)) { var label = el('label'); add(label, box, el('span', '', 'Chọn')); add(node, add(el('div', 'pick'), label, qty)); }
      function matching() {
        return rows.filter(function (r) { return (!state.size || opt(r, 'size') === state.size) && (!state.color || opt(r, 'color') === state.color); });
      }
      function chipRow(title, values, key) {
        if (!values.length) return;
        var line = el('div', 'chips'); add(line, el('span', 'muted', title + ':'));
        values.forEach(function (v) {
          var chip = button(v, 'chip' + (state[key] === v ? ' on' : ''), function () { state[key] = v; state.offer = null; draw(); }, title + ' ' + v + ' - ' + name);
          chip.setAttribute('aria-pressed', state[key] === v ? 'true' : 'false');
          add(line, chip);
        });
        add(choices, line);
      }
      function draw() {
        clear(choices); clear(offers);
        chipRow('Size', sizes, 'size'); chipRow('Màu', colors, 'color');
        var list = matching();
        if (!state.offer || list.indexOf(state.offer) < 0) state.offer = list.filter(canSell)[0] || list[0] || null;
        var it = state.offer;
        price.textContent = it ? vnd(it.priceMinor) : 'Chưa có giá';
        var tag = !it ? ['Không có phiên bản này', 'warn'] : it.snapshotFresh === true ? (AVAILABILITY[it.availability] || ['Chưa xác nhận', 'warn']) : ['Chưa xác nhận', 'warn'];
        badge.className = 'badge ' + tag[1]; badge.textContent = tag[0];
        ship.textContent = it ? delivery(it.delivery) : '';
        if (list.length > 1) {
          add(offers, el('div', 'muted', it && it.seller ? 'Nhà bán (giả lập):' : 'Phiên bản:'));
          list.forEach(function (o) {
            var text = (o.seller ? o.seller.name : String(o.title || '')) + ' · ' + vnd(o.priceMinor) + (o.delivery ? ' · ' + delivery(o.delivery) : '') + (canSell(o) ? '' : ' · không bán được');
            var radio = el('input'); radio.type = 'radio'; radio.name = 'offer-' + group.key; radio.checked = o === it; radio.disabled = !canSell(o);
            radio.setAttribute('aria-label', text);
            radio.addEventListener('change', function () { if (radio.checked) { state.offer = o; draw(); } });
            var line = el('label', 'offer' + (o === it ? ' on' : '')); add(line, radio, el('span', '', text));
            add(offers, line);
          });
        } else if (it && it.seller) add(offers, el('div', 'muted', 'Nhà bán (giả lập): ' + it.seller.name));
        var ok = canSell(it);
        box.disabled = !ok; qty.disabled = !ok;
        if (!ok) box.checked = false;
        sync();
      }
      function sync() {
        if (box.checked && canSell(state.offer)) { picked[group.key] = { offer: state.offer, qty: qty }; node.classList.add('on'); }
        else { delete picked[group.key]; node.classList.remove('on'); }
        refresh();
      }
      box.addEventListener('change', sync);
      qty.addEventListener('change', function () { qty.value = String(clampQty(qty.value)); });
      draw();
      return node;
    }
    sections.forEach(function (section) {
      if (section.title !== null) add(app, el('h2', '', 'Kết quả cho "' + section.title + '" (' + section.cards.length + ')'));
      if (!section.cards.length) { add(app, el('p', 'muted', 'Không có sản phẩm phù hợp.')); return; }
      var grid = el('div', 'grid');
      section.cards.forEach(function (group) { add(grid, card(group)); });
      add(app, grid);
    });
    add(app, add(el('div', 'bar'), count, send));
    send.addEventListener('click', function () {
      addToCart(Object.keys(picked).map(function (key) {
        return { id: picked[key].offer.id, title: picked[key].offer.title, qty: clampQty(picked[key].qty.value) };
      }));
    });
    refresh();
  }
  function noCart() {
    add(app, el('h1', '', 'Giỏ hàng'));
    add(app, el('p', '', 'Phiên mua sắm này chưa có giỏ hàng nào đang mở.'));
    if (S.products && S.products.length) add(app, add(el('div', 'acts note'), button('Chọn sản phẩm', 'ghost', backToProducts)));
  }
  function backToProducts() { render({ v: 1, kind: 'products', items: S.products, groups: S.groups }); }

  // --- cart: edited in place through prepare/execute; totals always come from the retailer ---
  function cart(c) {
    var items = Array.isArray(c.items) ? c.items : [];
    var vouchers = Array.isArray(c.vouchers) ? c.vouchers : [];
    var direct = c.status === 'active' && !!S.session && host.tools !== 'no';
    var editable = direct && items.every(function (l) { return typeof l.catalogId === 'string'; });
    var where = 'giỏ ' + c.id + ' (phiên bản ' + c.revision + ')';
    function change(label, next, fallback) {
      var list = next.map(function (l) { return { variantId: l.catalogId, quantity: l.quantity }; });
      var intent = list.length ? { type: 'replace_cart', cartId: c.id, expectedRevision: c.revision, items: list } :
        { type: 'cancel_cart', cartId: c.id, expectedRevision: c.revision };
      act(label, function () { return mutate(intent); }, fallback, true);
    }
    function withQty(line, qty) {
      return items.map(function (l) { return l === line ? { catalogId: l.catalogId, title: l.title, quantity: qty } : l; });
    }
    add(app, el('h1', '', 'Giỏ hàng'));
    add(app, el('p', 'muted', (CART_STATUS[c.status] || String(c.status || '')) + (c.revision ? ' · phiên bản ' + c.revision : '')));
    var rows = el('div', 'rows');
    if (!items.length) add(rows, row('Giỏ hàng trống', ''));
    items.forEach(function (l) {
      if (!editable) { add(rows, row(l.quantity + ' × ' + l.title, vnd(l.quantity * l.unitPrice))); return; }
      var r = el('div', 'row');
      var ctl = el('span', 'ctl');
      var less = button('−', 'ghost mini', function () { change('Đang cập nhật', withQty(l, l.quantity - 1), 'Hãy giảm số lượng "' + l.title + '" còn ' + (l.quantity - 1) + ' trong ' + where + '. Dùng phiên mua sắm hiện tại.'); }, 'Giảm số lượng ' + l.title);
      var more = button('+', 'ghost mini', function () { change('Đang cập nhật', withQty(l, l.quantity + 1), 'Hãy tăng số lượng "' + l.title + '" lên ' + (l.quantity + 1) + ' trong ' + where + '. Dùng phiên mua sắm hiện tại.'); }, 'Tăng số lượng ' + l.title);
      var drop = button('Xóa', 'ghost mini', function () { change('Đang xóa', items.filter(function (x) { return x !== l; }), 'Hãy xóa "' + l.title + '" khỏi ' + where + '. Dùng phiên mua sắm hiện tại.'); }, 'Xóa ' + l.title);
      less.disabled = l.quantity <= 1; more.disabled = l.quantity >= 20;
      add(ctl, less, el('span', 'qty', l.quantity), more, el('span', 'amt', vnd(l.quantity * l.unitPrice)), drop);
      add(r, el('span', 'name', l.title), ctl);
      add(rows, r);
    });
    add(app, rows);
    // Discounts the retailer applied: automatic bundle promotions with their amounts, then voucher codes.
    var promotions = Array.isArray(c.promotions) ? c.promotions : [];
    if (vouchers.length || promotions.length) {
      var vr = el('div', 'rows note');
      promotions.forEach(function (p) { add(vr, row('Khuyến mãi ' + p.code + ': ' + p.title, '-' + vnd(p.amount), 'ok')); });
      vouchers.forEach(function (v) { add(vr, row('Mã ' + v.code, v.status === 'accepted' ? 'Đã áp dụng' : 'Bị từ chối', v.status === 'accepted' ? 'ok' : 'bad')); });
      add(app, vr);
    }
    var totals = el('div', 'rows note');
    add(totals, row('Tạm tính', vnd(c.subtotal)));
    if (c.discount > 0) add(totals, row('Giảm giá', '-' + vnd(c.discount)));
    add(totals, row('Tổng cộng', vnd(c.total), 'tot'));
    add(app, totals);
    if (editable) {
      var code = el('input'); code.type = 'text'; code.maxLength = 40; code.setAttribute('aria-label', 'Mã giảm giá'); code.placeholder = 'Mã giảm giá';
      var apply = button('Áp mã', 'ghost', function () {
        var typed = String(code.value || '').trim().slice(0, 40);
        if (!typed) return;
        var codes = vouchers.filter(function (v) { return v.status === 'accepted'; }).map(function (v) { return v.code; });
        if (codes.indexOf(typed) < 0) codes.push(typed);
        act('Đang áp mã', function () { return mutate({ type: 'set_vouchers', cartId: c.id, expectedRevision: c.revision, codes: codes.slice(0, 10) }); },
          'Hãy áp mã giảm giá ' + typed + ' cho ' + where + '. Dùng phiên mua sắm hiện tại.', true);
      });
      add(app, add(el('div', 'form'), code, apply));
    }
    var acts = el('div', 'acts');
    if (S.products && S.products.length) add(acts, button('Chọn thêm sản phẩm', 'ghost', backToProducts));
    if (direct) add(acts, button('Làm mới giỏ', 'ghost', function () { act('Đang tải giỏ', read('get_cart', c.id), 'Hãy cho tôi xem ' + where + '. Dùng phiên mua sắm hiện tại.'); }));
    if (editable && items.length) {
      add(acts, button('Tạo thanh toán', '', function () {
        act('Đang tạo thanh toán', function () { return mutate({ type: 'create_checkout', cartId: c.id, expectedRevision: c.revision }); },
          'Hãy tạo checkout cho ' + where + '. Dùng phiên mua sắm hiện tại.', true);
      }));
    }
    if (acts.firstChild) add(app, add(el('div', 'bar'), el('span', '', ''), acts));
    add(app, el('p', 'note muted', (editable ? 'Tổng tiền do retailer tính; giá và tồn kho được kiểm tra lại mỗi lần bạn thay đổi.' :
      'Tổng tiền do retailer tính. Muốn đổi số lượng hoặc áp mã, hãy nhắn cho Claude.') + ' Tổng chưa gồm phí giao của nhà bán (giả lập).'));
  }

  // --- checkout: the buyer confirms on the retailer page, never here ---
  function checkout(d) {
    var c = d.checkout;
    add(app, el('h1', '', 'Thanh toán'));
    add(app, el('p', '', CHECKOUT_STATUS[c.status] || String(c.status || '')));
    var rows = el('div', 'rows');
    add(rows, row('Tổng cộng', vnd(c.total), 'tot'));
    if (c.status === 'requires_buyer' && c.expiresAt) add(rows, row('Link hết hạn lúc', when(c.expiresAt)));
    if (d.order) add(rows, row('Mã đơn', String(d.order.id)));
    add(app, rows);
    var acts = el('div', 'acts note');
    if (c.status === 'requires_buyer' && typeof c.continueUrl === 'string' && /^https:\/\//.test(c.continueUrl)) {
      add(acts, button('Mở trang xác nhận của retailer', '', function () {
        request('ui/open-link', { url: c.continueUrl }).catch(function () {
          setNotice('Claude chưa mở được liên kết. Hãy sao chép địa chỉ dưới đây vào trình duyệt.', 'muted');
          var input = el('input'); input.readOnly = true; input.value = c.continueUrl;
          input.addEventListener('focus', function () { input.select(); });
          if (noticeEl) add(noticeEl, input);
          schedule();
        });
      }));
    }
    if (c.status === 'requires_buyer' && S.session && host.tools !== 'no') {
      add(acts, button('Kiểm tra trạng thái đơn', 'ghost', function () {
        act('Đang kiểm tra', read('get_checkout', c.id), 'Hãy kiểm tra trạng thái checkout ' + c.id + '. Dùng phiên mua sắm hiện tại.');
      }));
    }
    if (acts.firstChild) add(app, acts);
    add(app, el('p', 'note muted', 'Bạn xác nhận cuối cùng trên trang của retailer. Hoàn tất nghĩa là đặt đơn giả lập, không thu tiền. Sau khi xác nhận, bấm "Kiểm tra trạng thái đơn" hoặc nhờ Claude kiểm tra.'));
  }

  function status(d) {
    add(app, el('h1', '', 'Kết quả thao tác'));
    var text = d.state === 'unknown_outcome' ? 'Chưa rõ kết quả. Giao diện sẽ tra lại thao tác cũ thay vì gửi yêu cầu mới.' :
      d.error ? 'Không thực hiện được: ' + describeError(d.error) : 'Trạng thái: ' + (d.state || 'không rõ');
    add(app, el('p', d.error ? 'bad' : '', text));
    if (d.state === 'unknown_outcome' && S.session && S.op && host.tools !== 'no') {
      var id = S.op.id;
      add(app, button('Kiểm tra lại', '', function () {
        act('Đang kiểm tra lại', function () { return callTool('recover_mutation', { shoppingSession: S.session, id: id }).then(checked).then(viewData); },
          'Hãy tra lại thao tác ' + id + ' bằng recover_mutation. Dùng phiên mua sắm hiện tại.');
      }));
    }
  }

  applyContext({});
  if (window.parent === window) { message('Hãy mở giao diện này trong Claude.'); return; }
  if (window.ResizeObserver) new ResizeObserver(schedule).observe(document.body);
  request('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'showmeout-shop', version: '0.2.0' }, appCapabilities: {} })
    .then(function (res) {
      var caps = res && res.hostCapabilities;
      if (caps && caps.serverTools) host.tools = 'yes';
      if (caps && caps.updateModelContext) host.context = true;
      if (res && res.hostContext) applyContext(res.hostContext);
      notify('ui/notifications/initialized', {});
      schedule();
    })
    .catch(function () { message('Không kết nối được với Claude. Xem nội dung văn bản ở trên.'); });
})();
</script>
</body>
</html>`;
