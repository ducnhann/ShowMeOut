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
// The picture of every product is an illustration the view draws itself (category and colour), so it needs no network; a retailer
// picture (https, from an origin the server lists in the CSP) is laid over it when the host loads it.
// Keep this string free of backticks and dollar-brace sequences (it is a raw template literal).
export const mcpAppHtml = String.raw`<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ShowMeOut</title>
<style>
:root{color-scheme:light dark;--ink:#18213b;--paper:#f4f6f5;--card:#ffffff;--line:#d9dde3;--muted:#586075;--tape:#f6c945;--tape-ink:#18213b;--soft:#e8ebf0;--pic:#e6e9ee;--ok:#17794f;--warn:#8a5a00;--bad:#c23b22;--focus:#2b4bdb;--outline:#4b5563}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--ink:#edf0f7;--paper:#121830;--card:#1a2140;--line:#2e3758;--muted:#9ba5be;--tape-ink:#121830;--soft:#232b4c;--pic:#252d4e;--ok:#4cc38a;--warn:#e0a93b;--bad:#ff8a73;--focus:#8da2ff;--outline:#8793b3}}
:root[data-theme="dark"]{--ink:#edf0f7;--paper:#121830;--card:#1a2140;--line:#2e3758;--muted:#9ba5be;--tape-ink:#121830;--soft:#232b4c;--pic:#252d4e;--ok:#4cc38a;--warn:#e0a93b;--bad:#ff8a73;--focus:#8da2ff;--outline:#8793b3}
*{box-sizing:border-box}
body{margin:0;padding:6px;font:14px/1.45 "Avenir Next","Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,Roboto,sans-serif;color:var(--ink);background:transparent}
#app{background:var(--paper);border:1px solid var(--line);border-radius:14px;padding:14px 14px 16px;min-height:80px;overflow:hidden}
h1{font-size:19px;line-height:1.2;margin:0;font-weight:800;letter-spacing:-.02em;flex:1;min-width:0;word-break:break-word}
h2{font-size:14px;margin:16px 0 8px;word-break:break-word;font-weight:800;letter-spacing:-.01em}
p{margin:0 0 10px}
.muted{color:var(--muted);font-size:12.5px}
.ok{color:var(--ok)}.warn{color:var(--warn)}.bad{color:var(--bad)}
.hd{display:flex;align-items:center;gap:10px;margin-bottom:10px}
button{font:inherit;font-weight:700;padding:9px 16px;border-radius:10px;border:1.5px solid var(--ink);background:var(--ink);color:var(--paper);cursor:pointer}
button:focus-visible,.pcard:focus-visible,.seller:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
button.ghost{background:transparent;color:var(--ink);border-color:var(--line)}
button.icon{width:34px;height:34px;padding:0;border-radius:8px;background:transparent;color:var(--ink);border-color:var(--line);font-size:16px;line-height:1}
button.bag{display:flex;align-items:center;gap:8px;padding:6px 10px;background:transparent;color:var(--ink);border-color:var(--line);font-size:13px;white-space:nowrap}
.count{background:var(--tape);color:var(--tape-ink);border-radius:4px;padding:0 6px;font-weight:800;font-variant-numeric:tabular-nums}
button.mini{padding:2px 10px;line-height:1.35;min-width:32px;border-radius:7px}
button.cta{width:100%;display:flex;justify-content:center;align-items:center;padding:14px 18px;font-weight:800;font-size:15px;margin-top:14px;font-variant-numeric:tabular-nums}
button.cta.split{justify-content:space-between}
button.back{width:100%;margin-top:12px}
button:disabled{opacity:.45;cursor:not-allowed}
.busy{pointer-events:none;opacity:.7}
.rail{display:flex;align-items:stretch;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;margin:0 -14px;padding:2px 14px 12px;scroll-padding:0 14px;-webkit-overflow-scrolling:touch;scrollbar-width:thin;scrollbar-color:var(--line) transparent}
.rail::-webkit-scrollbar{height:6px}.rail::-webkit-scrollbar-thumb{background:var(--line);border-radius:3px}.rail::-webkit-scrollbar-track{background:transparent}
.pcard{flex:0 0 164px;scroll-snap-align:start;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:8px;cursor:pointer;display:flex;flex-direction:column;transition:border-color .15s}
.pcard:hover{border-color:var(--muted)}
.pcard .meta{display:flex;flex-direction:column;gap:3px;padding:9px 3px 3px;flex:1}
.pic{position:relative;overflow:hidden;border-radius:10px;background:var(--pic);aspect-ratio:1/1;width:100%}
.pic::after{content:'';position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1px rgba(127,127,127,.22);pointer-events:none}
.pic svg,.pic img{position:absolute;inset:0;width:100%;height:100%}
.pic img{object-fit:cover}
.pic svg rect{fill:var(--pic)}
.pic svg path{stroke:var(--outline)}
.pic.sm{width:64px;height:64px;flex:none;border-radius:8px}
.pic.thumb{width:48px;height:48px;border-radius:6px;flex:none}
.pic.hero img,.pic.zoom img{object-fit:contain}
.zoombtn{position:relative;display:block;width:min(100%,340px);margin:0 auto;padding:0;border:0;background:none;border-radius:10px;cursor:zoom-in;line-height:0}
.zoomhint{position:absolute;right:8px;bottom:8px;padding:3px 9px;border-radius:999px;background:var(--card);color:var(--ink);border:1px solid var(--line);font-size:12px;font-weight:700;line-height:1.4}
.lightbox{position:fixed;inset:0;z-index:20;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:16px;background:rgba(8,11,24,.92)}
.lightbox .pic.zoom{width:min(100%,520px,calc(100vh - 120px));min-width:180px;flex:none;border-radius:12px}
.lightbox .cap{color:#fff;font-weight:700;text-align:center;line-height:1.3;max-width:520px}
.lightbox .close{min-width:120px;background:var(--card);color:var(--ink);border:1px solid var(--line);font-weight:700}
.pcard .name{font-weight:700;word-break:break-word;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.pcard .sub{color:var(--muted);font-size:12.5px;line-height:1.35}
.pcard .colors{display:flex;align-items:center;gap:5px;color:var(--muted);font-size:12.5px}
.dot{width:11px;height:11px;flex:none}
.pcard .price{font-size:15.5px;letter-spacing:-.01em;margin-top:1px}
.pcard .price .from{font-weight:600;font-size:12px;color:var(--muted);margin-right:3px}
.pcard .who{margin-top:auto;padding-top:6px;border-top:1px solid var(--line)}
.badge{align-self:flex-start;padding:1px 8px;border-radius:6px;background:var(--soft);font-size:12px;font-weight:700}
.pcard .price,.big-price{font-weight:800;font-variant-numeric:tabular-nums}
.thumbs{display:flex;justify-content:center;gap:8px;margin:10px 0 4px}
.thumbbtn{padding:0;border-radius:8px;border:2px solid transparent;background:none;line-height:0}
.thumbbtn.on{border-color:var(--ink)}
.big-price{font-size:24px;letter-spacing:-.02em;margin:4px 0 12px}
.sizes{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 12px}
button.chip{min-width:46px;padding:7px 14px;border-radius:8px;background:transparent;color:var(--ink);border:1.5px solid var(--line);font-variant-numeric:tabular-nums}
button.chip.on{border-color:var(--ink);box-shadow:0 0 0 1px var(--ink)}
.sellers{display:flex;flex-direction:column;margin:6px 0 4px}
.seller{display:flex;align-items:center;gap:12px;padding:11px 8px 11px 12px;border-top:1px solid var(--line);cursor:pointer}
.seller:last-child{border-bottom:1px solid var(--line)}
.seller.on{box-shadow:inset 3px 0 0 var(--ink);background:var(--card)}
.seller.off{opacity:.5;cursor:not-allowed}
.avatar{width:34px;height:34px;border-radius:6px;background:var(--soft);display:flex;align-items:center;justify-content:center;font-weight:800;flex:none}
.seller.on .avatar{background:var(--tape);color:var(--tape-ink)}
.seller .grow{flex:1;min-width:0}
.seller .amt,.line .amt{font-weight:800;white-space:nowrap;font-variant-numeric:tabular-nums}
.dock{display:flex;align-items:center;gap:10px;margin-top:14px;flex-wrap:wrap}
.stepper{display:flex;align-items:center;gap:6px;border:1.5px solid var(--line);border-radius:10px;padding:3px 5px}
.stepper .qty{min-width:24px;text-align:center;font-variant-numeric:tabular-nums;font-weight:700}
.grp{border-top:2px solid var(--ink);padding:10px 0 2px;margin-bottom:14px}
.grp-hd{display:flex;align-items:center;gap:10px;margin-bottom:4px}
.grp-hd .avatar{width:36px;height:36px}
.line{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-top:1px solid var(--line)}
.line:first-of-type{border-top:0}
.line .info{flex:1;min-width:0}
.line .ttl,.grp-hd .ttl{font-weight:700;word-break:break-word}
.ctl{display:flex;align-items:center;gap:6px;margin-top:8px}
.qty{min-width:22px;text-align:center;font-variant-numeric:tabular-nums}
.rows{margin-top:12px}
.row{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:7px 0;border-bottom:1px dotted var(--muted)}
.row .name{min-width:0;word-break:break-word}
.row .amt{white-space:nowrap;font-variant-numeric:tabular-nums}
.row.ok .name,.row.ok .amt{color:var(--ok)}
.row.bad .amt{color:var(--bad)}
.row.tot{border-bottom:0;border-top:2px solid var(--ink);padding-top:10px;font-size:17px;font-weight:800;letter-spacing:-.01em}
.form{display:flex;gap:8px;margin-top:14px}
input[type=text]{flex:1;min-width:0;padding:9px 12px;border:1.5px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);font:inherit}
.acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.note{margin-top:12px}
.done{display:flex;align-items:center;gap:10px;font-weight:800;font-size:17px;letter-spacing:-.01em;margin-bottom:8px}
.done .tick{width:30px;height:30px;border-radius:6px;background:var(--tape);color:var(--tape-ink);display:flex;align-items:center;justify-content:center;font-size:16px}
textarea,input[readonly]{width:100%;margin-top:6px;padding:7px 9px;border:1.5px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);font:inherit}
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
  // checkouts: the checkouts this view saw, by id. The bill is split per seller, so several can wait for confirmation at once.
  var S = { session: null, own: false, cart: null, lastCart: null, products: null, groups: null, query: '', op: null, busy: false, checkouts: {} };
  var noticeEl = null;
  var CART_STATUS = { active: 'Đang mở', canceled: 'Đã hủy', checked_out: 'Đã chuyển sang bước thanh toán' };
  var CHECKOUT_STATUS = { requires_buyer: 'Chờ bạn xác nhận trên trang của retailer', completed: 'Đã đặt đơn giả lập, không thu tiền', canceled: 'Đã hủy' };
  var AVAILABILITY = { in_stock: ['Còn hàng', 'ok'], out_of_stock: ['Hết hàng', 'bad'] };
  // Error codes the tools return (the text of an isError result), in words a shopper can act on.
  var ERRORS = {
    shopping_session_required: 'Thiếu phiên mua sắm. Hãy nhắn Claude dùng lại phiên mua sắm hiện tại.',
    shopping_session_expired: 'Phiên mua sắm đã kết thúc vì không hoạt động một thời gian, giỏ hàng cũ không còn. Hãy nhờ Claude bắt đầu phiên mới.',
    seller_required: 'Giỏ có hàng của nhiều nhà bán: hãy thanh toán riêng từng nhà bán.',
    seller_not_in_cart: 'Nhà bán này không còn hàng trong giỏ. Hãy tải lại giỏ hàng.',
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
  var sentHeight = -1;
  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(function () {
      frame = 0;
      var height = Math.ceil(document.documentElement.getBoundingClientRect().height);
      if (height === sentHeight) return;
      sentHeight = height;
      notify('ui/notifications/size-changed', { height: height });
    });
  }

  // --- the three kinds of event this view raises ---
  // notification: changes only this view's own state (pick a size, a seller, a quantity); nothing leaves the iframe.
  // tool_call:    asks the host to run one MCP tool and return its result (JSON-RPC tools/call over postMessage).
  // prompt:       asks the host to post a natural-language message on the shopper's behalf (JSON-RPC ui/message).
  // The view never calls a retailer or any other network address itself; everything outside the iframe goes through these.
  var local = {};
  var events = {
    notification: function (name, detail) { if (Object.prototype.hasOwnProperty.call(local, name)) local[name](detail || {}); },
    tool_call: function (name, args) {
      return request('tools/call', { name: name, arguments: args || {} }, host.tools === 'yes' ? 30000 : 10000);
    },
    prompt: function (text) { return request('ui/message', { role: 'user', content: [{ type: 'text', text: text }] }); }
  };
  function callTool(name, args) { return events.tool_call(name, args); }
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
    events.prompt(text).then(function () {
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
    if (data.kind === 'cart') { S.cart = data.cart && data.cart.status === 'active' ? data.cart : null; if (S.cart) S.lastCart = S.cart; S.op = null; }
    // The checked-out lines moved on to checkout (lines of other sellers, if any, stay in the open cart: "Xem giỏ còn lại" reads it).
    else if (data.kind === 'checkout' && data.checkout) {
      S.op = null; S.cart = null; if (data.cart) S.lastCart = data.cart;
      S.checkouts[data.checkout.id] = data.checkout;
      if (Array.isArray(data.checkouts)) data.checkouts.forEach(function (d) { S.checkouts[d.checkout.id] = d.checkout; });
    } else if (data.kind === 'checkouts' && Array.isArray(data.checkouts)) {
      S.op = null; S.cart = null;
      data.checkouts.forEach(function (d) { S.checkouts[d.checkout.id] = d.checkout; });
    }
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
    S.query = query.split('", "').join(', ');
    message(query ? 'Đang tìm "' + query + '"...' : 'Đang tải kết quả...');
  }
  function failure(result) {
    clear(app);
    add(app, el('h1', '', 'Không thực hiện được'));
    add(app, el('p', 'bad', describeError(firstText(result))));
    add(app, el('p', 'muted', 'Claude nhận được cùng mã lỗi này và có thể giải thích bước tiếp theo.'));
    add(app, shopLink(false));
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
    else if ((data.kind === 'checkout' || data.kind === 'checkouts') && Array.isArray(data.checkouts) && data.checkouts.length > 1) splitCheckouts(data);
    else if (data.kind === 'checkout' && data.checkout) checkout(data);
    else if (data.kind === 'status') status(data);
    else add(app, el('p', 'muted', 'Kết quả này chưa có giao diện. Xem nội dung văn bản ở trên.'));
    add(app, noticeEl);
    if (note) setNotice(note.text, note.kind);
    schedule();
  }

  // --- screens: one view instance shows one screen at a time (list, product detail, cart, checkout) ---
  function screen(draw) {
    clear(app); noticeEl = el('div', 'note muted');
    draw();
    add(app, noticeEl); schedule();
  }
  function header(title, opts) {
    var hd = el('div', 'hd');
    if (opts && opts.back) add(hd, button('←', 'icon', opts.back, 'Quay lại'));
    add(hd, el('h1', '', title));
    if (!(opts && opts.nobag)) {
      var n = S.cart && Array.isArray(S.cart.items) ? S.cart.items.reduce(function (sum, l) { return sum + (l.quantity || 0); }, 0) : 0;
      var bag = el('button', 'bag'); bag.setAttribute('aria-label', 'Mở giỏ hàng');
      add(bag, el('span', '', 'Giỏ'), n ? el('span', 'count', n) : null);
      bag.addEventListener('click', openCart);
      add(hd, bag);
    }
    add(app, hd);
  }
  // The bag always reads the session's open cart from the retailer, so an older view in the chat never shows a stale cart.
  function openCart() {
    if (S.session) { act('Đang tải giỏ', activeCart, 'Hãy cho tôi xem giỏ hàng hiện tại. Dùng phiên mua sắm hiện tại.'); return; }
    if (S.cart) render({ v: 1, kind: 'cart', cart: S.cart }); else screen(noCart);
  }
  function backToProducts() { render({ v: 1, kind: 'products', items: S.products, groups: S.groups }); }

  // --- the shop: one search box and a few shortcuts, all inside this one view ---
  // The view searches through the same search_products tool Claude uses (a tool_call), so a new search replaces what this view
  // shows instead of adding another card to the chat. "Quay lại cửa hàng" on every screen leads here or to the last results.
  var SHORTCUTS = ['Áo', 'Quần', 'Váy', 'Vớ', 'Mũ', 'Túi'];
  function runSearch(text) {
    var parts = String(text || '').split(',').map(function (t) { return t.trim().slice(0, 120); }).filter(Boolean).slice(0, 5);
    if (!parts.length) { setNotice('Hãy nhập loại sản phẩm cần tìm, ví dụ "áo thun".', 'muted'); schedule(); return; }
    S.query = parts.join(', ');
    act('Đang tìm', function () {
      return ensureSession().then(function (session) {
        var args = parts.length > 1 ? { queries: parts } : { query: parts[0] };
        args.shoppingSession = session;
        return callTool('search_products', args).then(checked).then(viewData);
      });
    }, 'Hãy tìm ' + parts.join(' và ') + ' trong cửa hàng. Dùng phiên mua sắm hiện tại.');
  }
  function searchBox(value) {
    var form = el('div', 'form');
    var input = el('input'); input.type = 'text'; input.maxLength = 200; input.placeholder = 'Tìm sản phẩm, ví dụ áo thun';
    input.setAttribute('aria-label', 'Tìm sản phẩm');
    if (value) input.value = value;
    input.addEventListener('keydown', function (e) { if (e && e.key === 'Enter') runSearch(input.value); });
    add(form, input, button('Tìm', '', function () { runSearch(input.value); }));
    return form;
  }
  function shortcuts() {
    var row = el('div', 'sizes');
    SHORTCUTS.forEach(function (name) { add(row, button(name, 'chip', function () { runSearch(name); }, 'Tìm ' + name)); });
    return row;
  }
  function shopHome() {
    screen(function () {
      header('Cửa hàng');
      add(app, searchBox(''));
      add(app, el('p', 'muted note', 'Tìm theo loại sản phẩm. Tìm nhiều loại cùng lúc bằng dấu phẩy, ví dụ "áo, quần".'));
      add(app, shortcuts());
    });
  }
  // Back to the products this view last showed, else to the shop page; never a request to Claude.
  function backToShop() {
    if (S.products && S.products.length) { backToProducts(); return; }
    shopHome();
  }
  function shopLink(primary) { return button('Quay lại cửa hàng', primary ? 'cta' : 'ghost back', backToShop); }

  // --- pictures: an illustration drawn from category and colour, with the retailer's picture on top when the host loads it ---
  var PALETTE = { 'xanh': '#2f6fd6', 'xanh navy': '#1f2f5c', 'xanh rêu': '#55703a', 'xanh denim': '#3d5a80', 'trắng': '#f4f4f2', 'đen': '#26272b',
    'đỏ': '#d23a3a', 'vàng': '#f0c23b', 'xám': '#8a8f98', 'nâu': '#8b5a2b', 'be': '#d8c3a5', 'hoa': '#e889b5' };
  var SHAPES = {
    ao: 'M70 52 L100 40 Q120 56 140 40 L170 52 L196 92 L170 106 L164 96 L164 200 L76 200 L76 96 L70 106 L44 92 Z',
    quan: 'M78 40 L162 40 L170 204 L132 204 L120 100 L108 204 L70 204 Z',
    vay: 'M92 44 L148 44 L156 84 L190 200 L50 200 L84 84 Z',
    vo: 'M96 36 L136 36 L136 140 Q136 156 152 166 L176 180 Q192 196 172 206 L104 206 Q92 206 92 192 L96 140 Z',
    phu_kien: 'M64 92 L176 92 L184 204 L56 204 Z M92 92 Q92 52 120 52 Q148 52 148 92 L138 92 Q138 64 120 64 Q102 64 102 92 Z'
  };
  // The SVG namespace is a name, not a request; it is split so the page text contains no URL.
  var SVGNS = 'http:' + '//www.w3.org/2000/svg';
  function svgNode(name, attrs) {
    var n = document.createElementNS(SVGNS, name);
    Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  }
  // A small filled dot in the product's colour, drawn like the pictures (no style attribute, no network).
  function swatch(color) {
    var svg = svgNode('svg', { viewBox: '0 0 10 10', 'aria-hidden': 'true', focusable: 'false' }); svg.setAttribute('class', 'dot');
    add(svg, svgNode('circle', { cx: '5', cy: '5', r: '4.4', fill: PALETTE[String(color).toLowerCase()] || '#9aa4af', stroke: 'currentColor', 'stroke-opacity': '.35', 'stroke-width': '1' }));
    return svg;
  }
  function art(it, cls) {
    var wrap = el('div', 'pic ' + (cls || ''));
    var color = opt(it, 'color');
    var fill = (color && PALETTE[color.toLowerCase()]) || '#9aa4af';
    var shape = Object.prototype.hasOwnProperty.call(SHAPES, it.category) ? SHAPES[it.category] : SHAPES.phu_kien;
    var svg = svgNode('svg', { viewBox: '24 24 192 192', 'aria-hidden': 'true', focusable: 'false' });
    add(svg, svgNode('rect', { x: '0', y: '0', width: '240', height: '260' }),
      svgNode('path', { d: shape, fill: fill, stroke: '#4b5563', 'stroke-width': '3', 'stroke-linejoin': 'round' }));
    add(wrap, svg);
    if (typeof it.imageUrl === 'string' && /^https:\/\//.test(it.imageUrl)) {
      var img = el('img'); img.alt = '';
      img.addEventListener('error', function () { if (img.parentNode) img.parentNode.removeChild(img); });
      img.src = it.imageUrl; add(wrap, img);
    }
    return wrap;
  }

  // --- adding to the retailer cart right from the product screens ---
  function addToCart(chosen) {
    var fallback = 'Hãy thêm vào giỏ hàng hiện có của tôi (không tạo giỏ mới nếu đã có): ' +
      chosen.map(function (c) { return c.qty + ' × ' + c.title + ' (variantId: ' + c.id + ')'; }).join('; ') + '. Dùng phiên mua sắm hiện tại.';
    act('Đang thêm vào giỏ', function () { return addLines(chosen, 2); }, fallback, true);
  }
  // "Mua ngay": add, then create the checkout of the chosen offer's seller (the bill is split per seller; other sellers' lines stay in the cart).
  function buyNow(chosen) {
    var fallback = 'Hãy thêm vào giỏ hàng hiện có của tôi: ' +
      chosen.map(function (c) { return c.qty + ' × ' + c.title + ' (variantId: ' + c.id + ')'; }).join('; ') +
      ', rồi tạo checkout riêng cho nhà bán của món đó. Dùng phiên mua sắm hiện tại.';
    act('Đang chuẩn bị thanh toán', function () {
      return addLines(chosen, 2).then(function (d) {
        if (d.kind !== 'cart' || !d.cart) return d;
        applyState(d);
        var intent = { type: 'create_checkout', cartId: d.cart.id, expectedRevision: d.cart.revision };
        var shops = groupBySeller(d.cart.items || []);
        var line = (d.cart.items || []).filter(function (l) { return l.catalogId === chosen[0].id; })[0];
        if (shops.length > 1 && line && line.seller && typeof line.seller.id === 'string') intent.sellerId = line.seller.id;
        return mutate(intent);
      });
    }, fallback, true);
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

  // --- offer helpers ---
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
  function productName(it) { return typeof it.productTitle === 'string' ? it.productTitle : typeof it.title === 'string' ? it.title : ''; }
  function shortDate(days) { return new Date(Date.now() + days * 86400000).toLocaleDateString('vi-VN', { day: 'numeric', month: 'numeric' }); }
  function window_(minDays, maxDays) { return minDays === maxDays ? shortDate(minDays) : shortDate(minDays) + ' – ' + shortDate(maxDays); }
  function delivery(d) {
    if (!d || typeof d.minDays !== 'number' || typeof d.maxDays !== 'number') return '';
    var fee = typeof d.feeMinor !== 'number' ? 'Phí giao chưa xác nhận' : d.feeMinor === 0 ? 'Miễn phí giao' : 'Phí giao ' + vnd(d.feeMinor);
    return fee + ' · dự kiến ' + window_(d.minDays, d.maxDays);
  }
  function sellerLine(rows) {
    var names = [];
    rows.forEach(function (r) { if (r.seller && typeof r.seller.name === 'string' && names.indexOf(r.seller.name) < 0) names.push(r.seller.name); });
    if (!names.length) return '';
    return names.length > 1 ? names[0] + ' + ' + (names.length - 1) + ' nhà bán khác' : names[0];
  }
  function initial(text) { return String(text || '?').trim().charAt(0).toUpperCase() || '?'; }
  function optionText(l) {
    var parts = [];
    var color = opt(l, 'color'); var size = opt(l, 'size');
    if (color) parts.push(color);
    if (size) parts.push('Size ' + size);
    return parts.join(' · ');
  }

  // --- product list: a swipeable row of cards per query; tap a card for its detail ---
  function products(items, single, groups) {
    // A multi-query search shows one row per query, all feeding the same cart.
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
    if (single && total === 1) { detail(sections[0].cards[0], false); return; }
    header(single ? 'Chi tiết sản phẩm' : total ? 'Kết quả tìm kiếm (' + total + ')' : 'Cửa hàng');
    add(app, searchBox(S.query));
    if (!items.length) {
      add(app, el('p', 'note', 'Không có sản phẩm phù hợp' + (S.query ? ' với "' + S.query + '"' : '') + '.'));
      add(app, el('p', 'muted', 'Cửa hàng không có mặt hàng này. Thử một loại khác bên dưới.'));
      add(app, shortcuts());
      return;
    }
    add(app, el('p', 'muted note', 'Giá, tồn kho và giao hàng là ảnh chụp có hạn dùng; nhà bán và phí giao là dữ liệu giả lập. Retailer kiểm tra lại khi bạn thêm vào giỏ và khi xác nhận.'));
    sections.forEach(function (section) {
      if (section.title !== null) add(app, el('h2', '', 'Kết quả cho "' + section.title + '" (' + section.cards.length + ')'));
      if (!section.cards.length) { add(app, el('p', 'muted', 'Không có sản phẩm phù hợp.')); return; }
      var rail = el('div', 'rail');
      section.cards.forEach(function (group) { add(rail, listCard(group)); });
      add(app, rail);
    });
  }
  function listCard(group) {
    var rows = group.rows; var first = rows[0]; var name = productName(first);
    var sellable = rows.filter(canSell);
    var prices = sellable.map(function (r) { return r.priceMinor; });
    var low = prices.length ? Math.min.apply(null, prices) : null;
    var node = el('div', 'pcard');
    node.setAttribute('role', 'button'); node.setAttribute('tabindex', '0'); node.setAttribute('aria-label', 'Xem ' + name);
    var meta = el('div', 'meta');
    add(node, art(first, ''), meta);
    add(meta, el('div', 'name', name));
    var colors = distinct(rows, 'color');
    if (colors.length) {
      var dots = el('div', 'colors');
      colors.slice(0, 4).forEach(function (c) { add(dots, swatch(c)); });
      add(dots, el('span', '', colors.join(', ')));
      add(meta, dots);
    }
    var price = el('div', 'price');
    if (sellable.length && prices.some(function (p) { return p !== low; })) add(price, el('span', 'from', 'Từ'));
    add(price, el('span', '', sellable.length ? vnd(low) : 'Chưa có giá'));
    add(meta, price);
    if (!sellable.length) add(meta, el('span', 'badge warn', 'Chưa xác nhận'));
    var seller = sellerLine(rows);
    if (seller) add(meta, el('div', 'sub who', seller));
    function open() { screen(function () { detail(group, true); }); }
    node.addEventListener('click', open);
    node.addEventListener('keydown', function (e) { if (e && (e.key === 'Enter' || e.key === ' ')) open(); });
    return node;
  }

  // --- picture viewer: the same picture, large, inside this iframe (no new window, no network); Esc, the scrim or Đóng closes it ---
  function lightbox(it, name) {
    var box = el('div', 'lightbox'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Ảnh sản phẩm - ' + name);
    var shut = button('Đóng', 'ghost close', function () { events.notification('zoom', { open: false }); }, 'Đóng ảnh');
    add(box, art(it, 'zoom'), el('div', 'cap', name + (opt(it, 'color') ? ' - ' + opt(it, 'color') : '')), shut);
    box.addEventListener('click', function (e) { if (e && e.target === box) events.notification('zoom', { open: false }); });
    box.addEventListener('keydown', function (e) {
      if (!e) return;
      if (e.key === 'Escape') events.notification('zoom', { open: false });
      else if (e.key === 'Tab') { if (e.preventDefault) e.preventDefault(); if (shut.focus) shut.focus(); }
    });
    if (shut.focus) setTimeout(function () { shut.focus(); }, 0);
    return box;
  }

  // --- product detail: pictures by colour, size chips, one row per seller, then add to cart or buy now ---
  function detail(group, canGoBack) {
    var rows = group.rows; var first = rows[0]; var name = productName(first);
    var sizes = distinct(rows, 'size'); var colors = distinct(rows, 'color');
    var state = { size: sizes[0] || null, color: colors[0] || null, offer: null, qty: 1, zoom: false };
    header(name, { back: canGoBack || (S.products && S.products.length > 1) ? backToProducts : null });
    var body = el('div', 'detail'); add(app, body);
    function matching() {
      return rows.filter(function (r) { return (!state.size || opt(r, 'size') === state.size) && (!state.color || opt(r, 'color') === state.color); });
    }
    local.pick = function (d) { pick(d.key, d.value); };
    local.offer = function (d) { state.offer = d.offer; draw(); };
    local.quantity = function (d) { state.qty = Math.max(1, Math.min(20, state.qty + d.by)); draw(); };
    local.zoom = function (d) { state.zoom = !!d.open; draw(); if (!state.zoom && opener && opener.focus) opener.focus(); };
    function pick(key, value) {
      state[key] = value; state.offer = null;
      if (!matching().length) {
        var r = rows.filter(function (x) { return opt(x, key) === value; })[0];
        if (r) { state.size = opt(r, 'size'); state.color = opt(r, 'color'); }
      }
      draw();
    }
    var opener = null;
    function draw() {
      clear(body);
      var list = matching();
      if (!state.offer || list.indexOf(state.offer) < 0) state.offer = list.filter(canSell)[0] || list[0] || null;
      var it = state.offer || first;
      var zoomBtn = opener = el('button', 'zoombtn'); zoomBtn.setAttribute('aria-label', 'Xem ảnh lớn - ' + name);
      add(zoomBtn, art(it, 'hero'), el('span', 'zoomhint', 'Phóng to'));
      zoomBtn.addEventListener('click', function () { events.notification('zoom', { open: true }); });
      add(body, zoomBtn);
      if (colors.length > 1) {
        var thumbs = el('div', 'thumbs');
        colors.forEach(function (c) {
          var sample = rows.filter(function (r) { return opt(r, 'color') === c; })[0];
          var tb = el('button', 'thumbbtn' + (state.color === c ? ' on' : ''));
          tb.setAttribute('aria-label', 'Màu ' + c); tb.setAttribute('aria-pressed', state.color === c ? 'true' : 'false');
          add(tb, art(sample, 'thumb'));
          tb.addEventListener('click', function () { events.notification('pick', { key: 'color', value: c }); });
          add(thumbs, tb);
        });
        add(body, thumbs);
      }
      var who = sellerLine(rows);
      if (who) add(body, el('div', 'muted', who));
      add(body, el('div', 'big-price', it && canSell(it) ? vnd(it.priceMinor) : 'Chưa có giá'));
      if (sizes.length) {
        add(body, el('div', 'muted', 'Size'));
        var sz = el('div', 'sizes');
        sizes.forEach(function (s) {
          var chip = button(s, 'chip' + (state.size === s ? ' on' : ''), function () { events.notification('pick', { key: 'size', value: s }); }, 'Size ' + s + ' - ' + name);
          chip.setAttribute('aria-pressed', state.size === s ? 'true' : 'false');
          add(sz, chip);
        });
        add(body, sz);
      }
      if (state.color) add(body, el('div', 'muted', 'Màu: ' + state.color));
      if (list.length) {
        add(body, el('div', 'muted', list.some(function (o) { return o.seller; }) ? 'Nhà bán (giả lập)' : 'Phiên bản'));
        var sellers = el('div', 'sellers');
        list.forEach(function (o) {
          var ok = canSell(o);
          var text = (o.seller ? o.seller.name : String(o.title || '')) + ', ' + vnd(o.priceMinor) + (o.delivery ? ', ' + delivery(o.delivery) : '') + (ok ? '' : ', không bán được');
          var line = el('div', 'seller' + (o === it ? ' on' : '') + (ok ? '' : ' off'));
          line.setAttribute('role', 'radio'); line.setAttribute('aria-checked', o === it ? 'true' : 'false'); line.setAttribute('aria-label', text);
          line.setAttribute('tabindex', ok ? '0' : '-1');
          var mid = el('div', 'grow'); add(mid, el('div', '', o.seller ? o.seller.name : String(o.title || '')), el('div', 'muted', delivery(o.delivery) || (ok ? '' : 'Không bán được')));
          add(line, el('div', 'avatar', initial(o.seller ? o.seller.name : o.title)), mid, el('div', 'amt', vnd(o.priceMinor)));
          function choose() { if (ok) events.notification('offer', { offer: o }); }
          line.addEventListener('click', choose);
          line.addEventListener('keydown', function (e) { if (e && (e.key === 'Enter' || e.key === ' ')) choose(); });
          add(sellers, line);
        });
        add(body, sellers);
      }
      var ready = canSell(state.offer);
      var dock = el('div', 'dock');
      var less = button('−', 'ghost mini', function () { events.notification('quantity', { by: -1 }); }, 'Bớt 1 sản phẩm');
      var more = button('+', 'ghost mini', function () { events.notification('quantity', { by: 1 }); }, 'Thêm 1 sản phẩm');
      less.disabled = !ready || state.qty <= 1; more.disabled = !ready || state.qty >= 20;
      add(dock, add(el('div', 'stepper'), less, el('span', 'qty', state.qty), more));
      var chosen = function () { return [{ id: state.offer.id, title: state.offer.title, qty: state.qty }]; };
      var addBtn = button('Thêm vào giỏ', 'ghost', function () { if (ready) addToCart(chosen()); });
      addBtn.disabled = !ready; add(dock, addBtn);
      add(body, dock);
      var buy = button('Mua ngay', 'cta', function () { if (ready) buyNow(chosen()); });
      buy.disabled = !ready; add(body, buy);
      add(body, el('p', 'muted note', 'Mua ngay thanh toán cả giỏ hàng của phiên này, gồm cả sản phẩm đã thêm trước đó.'));
      add(body, shopLink(false));
      if (state.zoom) add(body, lightbox(it, name));
      schedule();
    }
    draw();
  }
  function noCart() {
    header('Giỏ hàng', { nobag: true, back: S.products && S.products.length ? backToProducts : null });
    add(app, el('p', '', 'Phiên mua sắm này chưa có giỏ hàng nào đang mở.'));
    pendingCheckouts();
    add(app, shopLink(false));
  }
  // Checkouts of the split bill still waiting for the shopper: each one opens its own seller's retailer page.
  function openLink(url) {
    request('ui/open-link', { url: url }).catch(function () {
      setNotice('Claude chưa mở được liên kết. Hãy sao chép địa chỉ dưới đây vào trình duyệt.', 'muted');
      var input = el('input'); input.readOnly = true; input.value = url;
      input.addEventListener('focus', function () { input.select(); });
      if (noticeEl) add(noticeEl, input);
      schedule();
    });
  }
  function pendingCheckouts() {
    var list = Object.keys(S.checkouts).map(function (id) { return S.checkouts[id]; }).filter(function (c) {
      return c.status === 'requires_buyer' && typeof c.continueUrl === 'string' && /^https:\/\//.test(c.continueUrl) &&
        !(c.expiresAt && new Date(c.expiresAt).getTime() <= Date.now());
    });
    if (!list.length) return;
    var box = el('div', 'grp');
    add(box, el('div', 'ttl', 'Đơn chờ bạn xác nhận'));
    list.forEach(function (c) {
      var name = c.seller && c.seller.name ? c.seller.name : 'retailer';
      add(box, button('Mở trang xác nhận của ' + name + ' · ' + vnd(c.total), 'ghost', function () { openLink(c.continueUrl); }));
    });
    add(app, box);
  }

  // --- cart: lines grouped by seller, edited in place through prepare/execute; totals always come from the retailer ---
  function lineRow(l, controls) {
    var node = el('div', 'line');
    add(node, art(l, 'sm'));
    var info = el('div', 'info');
    var name = typeof l.productTitle === 'string' ? l.productTitle : l.title;
    add(info, el('div', 'ttl', name));
    var meta = optionText(l) || (name !== l.title ? l.title : '');
    if (meta) add(info, el('div', 'muted', meta));
    if (controls) add(info, controls);
    else add(info, el('div', 'muted', 'Số lượng: ' + l.quantity));
    var price = el('div', 'amt', vnd(l.quantity * l.unitPrice));
    add(node, info, price);
    return node;
  }
  function groupBySeller(items) {
    var order = []; var map = {};
    items.forEach(function (l) {
      var key = l.seller && typeof l.seller.id === 'string' ? l.seller.id : '_';
      if (!Object.prototype.hasOwnProperty.call(map, key)) { map[key] = []; order.push(key); }
      map[key].push(l);
    });
    return order.map(function (key) { return { id: key === '_' ? null : key, name: map[key][0].seller ? map[key][0].seller.name : null, lines: map[key] }; });
  }
  function groupBox(g, build) {
    var box = el('div', 'grp');
    var hd = el('div', 'grp-hd');
    var mid = el('div', ''); add(mid, el('div', 'ttl', g.name || 'Sản phẩm'), el('div', 'muted', g.lines.length + (g.lines.length === 1 ? ' món' : ' món')));
    add(hd, el('div', 'avatar', initial(g.name || 'S')), mid);
    add(box, hd);
    var ship = delivery(g.lines[0].delivery);
    g.lines.forEach(function (l) { add(box, build(l)); });
    if (ship) add(box, el('div', 'muted', ship));
    return box;
  }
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
    header('Giỏ hàng', { nobag: true, back: S.products && S.products.length ? backToProducts : null });
    add(app, el('p', 'muted', (CART_STATUS[c.status] || String(c.status || '')) + (c.revision ? ' · phiên bản ' + c.revision : '')));
    if (!items.length) add(app, add(el('div', 'rows'), row('Giỏ hàng trống', '')));
    var shops = groupBySeller(items);
    if (shops.length > 1) add(app, el('p', 'note muted', 'Giỏ có hàng của ' + shops.length + ' nhà bán: mỗi nhà bán thanh toán riêng và bạn xác nhận trên trang của từng nhà bán.'));
    shops.forEach(function (g) {
      var box = groupBox(g, function (l) {
        if (!editable) return lineRow(l, null);
        var ctl = el('div', 'ctl');
        var less = button('−', 'ghost mini', function () { change('Đang cập nhật', withQty(l, l.quantity - 1), 'Hãy giảm số lượng "' + l.title + '" còn ' + (l.quantity - 1) + ' trong ' + where + '. Dùng phiên mua sắm hiện tại.'); }, 'Giảm số lượng ' + l.title);
        var more = button('+', 'ghost mini', function () { change('Đang cập nhật', withQty(l, l.quantity + 1), 'Hãy tăng số lượng "' + l.title + '" lên ' + (l.quantity + 1) + ' trong ' + where + '. Dùng phiên mua sắm hiện tại.'); }, 'Tăng số lượng ' + l.title);
        var drop = button('Xóa', 'ghost mini', function () { change('Đang xóa', items.filter(function (x) { return x !== l; }), 'Hãy xóa "' + l.title + '" khỏi ' + where + '. Dùng phiên mua sắm hiện tại.'); }, 'Xóa ' + l.title);
        less.disabled = l.quantity <= 1; more.disabled = l.quantity >= 20;
        add(ctl, less, el('span', 'qty', l.quantity), more, drop);
        return lineRow(l, ctl);
      });
      // One checkout per seller: each group pays separately and opens that seller's own retailer page.
      if (editable && shops.length > 1 && g.id) {
        var sub = g.lines.reduce(function (sum, l) { return sum + l.quantity * l.unitPrice; }, 0);
        var payShop = el('button', 'cta split'); payShop.setAttribute('aria-label', 'Thanh toán riêng ' + (g.name || 'nhà bán này'));
        add(payShop, el('span', '', 'Thanh toán ' + (g.name || 'nhà bán này')), el('span', '', vnd(sub)));
        payShop.addEventListener('click', function () {
          act('Đang tạo thanh toán', function () { return mutate({ type: 'create_checkout', cartId: c.id, expectedRevision: c.revision, sellerId: g.id }); },
            'Hãy tạo checkout riêng cho nhà bán ' + (g.name || g.id) + ' (sellerId: ' + g.id + ') trong ' + where + '. Dùng phiên mua sắm hiện tại.', true);
        });
        add(box, payShop);
      }
      add(app, box);
    });
    // Discounts the retailer applied: automatic bundle promotions with their amounts, then voucher codes.
    var promotions = Array.isArray(c.promotions) ? c.promotions : [];
    if (vouchers.length || promotions.length) {
      var vr = el('div', 'rows');
      promotions.forEach(function (p) { add(vr, row('Khuyến mãi ' + p.code + ': ' + p.title, '-' + vnd(p.amount), 'ok')); });
      vouchers.forEach(function (v) { add(vr, row('Mã ' + v.code, v.status === 'accepted' ? 'Đã áp dụng' : 'Bị từ chối', v.status === 'accepted' ? 'ok' : 'bad')); });
      add(app, vr);
    }
    var totals = el('div', 'rows');
    add(totals, row('Tạm tính', vnd(c.subtotal)));
    if (c.discount > 0) add(totals, row('Giảm giá', '-' + vnd(c.discount), 'ok'));
    add(totals, row('Tổng cộng', vnd(c.total), 'tot'));
    add(app, totals);
    if (editable) {
      var code = el('input'); code.type = 'text'; code.maxLength = 40; code.setAttribute('aria-label', 'Mã giảm giá'); code.placeholder = 'Thêm mã giảm giá';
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
    if (direct) add(acts, button('Làm mới giỏ', 'ghost', function () { act('Đang tải giỏ', read('get_cart', c.id), 'Hãy cho tôi xem ' + where + '. Dùng phiên mua sắm hiện tại.'); }));
    if (acts.firstChild) add(app, acts);
    if (editable && items.length && shops.length > 1 && shops.every(function (g) { return g.id; })) {
      var payAll = el('button', 'cta split'); payAll.setAttribute('aria-label', 'Thanh toán, tách theo ' + shops.length + ' nhà bán');
      add(payAll, el('span', '', 'Thanh toán (' + shops.length + ' nhà bán)'), el('span', '', vnd(c.total)));
      payAll.addEventListener('click', function () {
        act('Đang tạo thanh toán cho từng nhà bán', function () { return checkoutEach(c, shops); },
          'Hãy tạo checkout riêng cho từng nhà bán trong ' + where + ' (create_checkout với sellerId: ' + shops.map(function (g) { return g.id; }).join(', ') + '). Dùng phiên mua sắm hiện tại.', true);
      });
      add(app, payAll);
    }
    if (editable && items.length && shops.length <= 1) {
      var pay = el('button', 'cta split'); pay.setAttribute('aria-label', 'Tạo thanh toán');
      add(pay, el('span', '', 'Thanh toán'), el('span', '', vnd(c.total)));
      pay.addEventListener('click', function () {
        act('Đang tạo thanh toán', function () { return mutate({ type: 'create_checkout', cartId: c.id, expectedRevision: c.revision }); },
          'Hãy tạo checkout cho ' + where + '. Dùng phiên mua sắm hiện tại.', true);
      });
      add(app, pay);
    }
    pendingCheckouts();
    add(app, shopLink(false));
    add(app, el('p', 'note muted', (editable ? 'Tổng tiền do retailer tính; giá và tồn kho được kiểm tra lại mỗi lần bạn thay đổi.' :
      'Tổng tiền do retailer tính. Muốn đổi số lượng hoặc áp mã, hãy nhắn cho Claude.') + ' Tổng chưa gồm phí giao của nhà bán (giả lập).'));
  }

  // --- checkout: the buyer confirms on the retailer page, never here ---
  // The cart the shopper just checked out is remembered by this view (S.lastCart) so the screens can show what is being bought.
  function summary(cartLike) {
    var items = cartLike && Array.isArray(cartLike.items) ? cartLike.items : [];
    if (!items.length) return null;
    var box = el('div', 'grp');
    items.forEach(function (l) { add(box, lineRow(l, null)); });
    return box;
  }
  function estimate(cartLike) {
    var min = null; var max = null;
    ((cartLike && cartLike.items) || []).forEach(function (l) {
      if (l.delivery && typeof l.delivery.minDays === 'number' && typeof l.delivery.maxDays === 'number') {
        min = min === null ? l.delivery.minDays : Math.min(min, l.delivery.minDays);
        max = max === null ? l.delivery.maxDays : Math.max(max, l.delivery.maxDays);
      }
    });
    return min === null ? '' : window_(min, max);
  }
  function sellersOf(cartLike) {
    var names = [];
    ((cartLike && cartLike.items) || []).forEach(function (l) { if (l.seller && names.indexOf(l.seller.name) < 0) names.push(l.seller.name); });
    return names.join(', ');
  }
  // One checkout per seller, created one after another on the same open cart: each split takes that seller's lines and bumps
  // the cart's revision by one; the last seller takes the cart itself. A failure stops the run; checkouts already made stay
  // listed (S.checkouts) under the cart.
  function checkoutEach(c, shops) {
    var made = [];
    function next(i, revision) {
      if (i >= shops.length) return Promise.resolve({ v: 1, kind: 'checkouts', checkouts: made });
      return mutate({ type: 'create_checkout', cartId: c.id, expectedRevision: revision, sellerId: shops[i].id }).then(function (d) {
        if (d.kind !== 'checkout' || !d.checkout) {
          if (!made.length) return d;
          return { v: 1, kind: 'checkouts', checkouts: made, error: d.error || d.state };
        }
        made.push(d);
        return next(i + 1, revision + 1);
      });
    }
    return next(0, c.revision);
  }
  // The bill split per seller: every checkout with its own lines, total and button to that seller's retailer page.
  function splitCheckouts(d) {
    header('Thanh toán theo từng nhà bán', { nobag: true });
    add(app, el('p', '', 'Đơn được tách thành ' + d.checkouts.length + ' phần, mỗi nhà bán một trang xác nhận riêng. Hãy xác nhận lần lượt từng trang.'));
    if (d.error) add(app, el('p', 'bad', 'Chưa tạo được hết: ' + describeError(d.error) + ' Phần còn lại vẫn ở trong giỏ.'));
    var grand = 0;
    d.checkouts.forEach(function (one) {
      var c = one.checkout; grand += c.total;
      var name = c.seller && c.seller.name ? c.seller.name : 'Retailer';
      var box = el('div', 'grp');
      var hd = el('div', 'grp-hd'); var mid = el('div', '');
      add(mid, el('div', 'ttl', name), el('div', 'muted', CHECKOUT_STATUS[c.status] || String(c.status || '')));
      add(hd, el('div', 'avatar', initial(name)), mid); add(box, hd);
      ((one.cart && one.cart.items) || []).forEach(function (l) { add(box, lineRow(l, null)); });
      add(box, add(el('div', 'rows'), row('Tổng ' + name, vnd(c.total), 'tot')));
      if (c.status === 'requires_buyer' && typeof c.continueUrl === 'string' && /^https:\/\//.test(c.continueUrl)) {
        add(box, button('Mở trang xác nhận của ' + name, 'cta', function () { openLink(c.continueUrl); }));
      }
      if (S.session && host.tools !== 'no') add(box, button('Kiểm tra trạng thái đơn ' + name, 'ghost', function () {
        act('Đang kiểm tra', read('get_checkout', c.id), 'Hãy kiểm tra trạng thái checkout ' + c.id + '. Dùng phiên mua sắm hiện tại.');
      }));
      add(app, box);
    });
    add(app, add(el('div', 'rows'), row('Tổng tất cả', vnd(grand), 'tot')));
    if (S.session && host.tools !== 'no') add(app, add(el('div', 'acts'), button('Xem giỏ còn lại', 'ghost', function () {
      act('Đang tải giỏ', activeCart, 'Hãy cho tôi xem giỏ hàng đang mở. Dùng phiên mua sắm hiện tại.');
    })));
    add(app, shopLink(false));
    add(app, el('p', 'note muted', 'Bạn xác nhận cuối cùng trên trang của từng nhà bán. Hoàn tất nghĩa là đặt đơn giả lập, không thu tiền.'));
  }
  function checkout(d) {
    var c = d.checkout; var snap = d.cart || S.lastCart;
    if (c.status === 'completed') { complete(d, snap); return; }
    header('Thanh toán', { nobag: true });
    add(app, el('p', '', CHECKOUT_STATUS[c.status] || String(c.status || '')));
    var sum = summary(snap); if (sum) add(app, sum);
    var rows = el('div', 'rows');
    if (c.seller && c.seller.name) add(rows, row('Nhà bán', c.seller.name));
    add(rows, row('Tổng cộng', vnd(c.total), 'tot'));
    if (c.status === 'requires_buyer' && c.expiresAt) add(rows, row('Link hết hạn lúc', when(c.expiresAt)));
    if (d.order) add(rows, row('Mã đơn', String(d.order.id)));
    add(app, rows);
    var acts = el('div', 'acts');
    if (c.status === 'requires_buyer' && typeof c.continueUrl === 'string' && /^https:\/\//.test(c.continueUrl)) {
      var go = button('Mở trang xác nhận của ' + (c.seller && c.seller.name ? c.seller.name : 'retailer'), 'cta', function () {
        request('ui/open-link', { url: c.continueUrl }).catch(function () {
          setNotice('Claude chưa mở được liên kết. Hãy sao chép địa chỉ dưới đây vào trình duyệt.', 'muted');
          var input = el('input'); input.readOnly = true; input.value = c.continueUrl;
          input.addEventListener('focus', function () { input.select(); });
          if (noticeEl) add(noticeEl, input);
          schedule();
        });
      });
      add(app, go);
    }
    if (c.status === 'requires_buyer' && S.session && host.tools !== 'no') {
      add(acts, button('Kiểm tra trạng thái đơn', 'ghost', function () {
        act('Đang kiểm tra', read('get_checkout', c.id), 'Hãy kiểm tra trạng thái checkout ' + c.id + '. Dùng phiên mua sắm hiện tại.');
      }));
      // Lines of other sellers stay in the open cart, each checked out on its own.
      add(acts, button('Xem giỏ còn lại', 'ghost', function () {
        act('Đang tải giỏ', activeCart, 'Hãy cho tôi xem giỏ hàng đang mở. Dùng phiên mua sắm hiện tại.');
      }));
    }
    if (acts.firstChild) add(app, acts);
    add(app, shopLink(false));
    add(app, el('p', 'note muted', 'Bạn xác nhận cuối cùng trên trang của retailer. Hoàn tất nghĩa là đặt đơn giả lập, không thu tiền. Sau khi xác nhận, bấm "Kiểm tra trạng thái đơn" hoặc nhờ Claude kiểm tra.'));
  }
  function complete(d, snap) {
    var c = d.checkout;
    header('Đặt đơn thành công', { nobag: true });
    var ok = el('div', 'done'); add(ok, el('span', 'tick', '✓'), el('span', '', 'Đơn giả lập đã được đặt')); add(app, ok);
    var sum = summary(snap); if (sum) add(app, sum);
    var rows = el('div', 'rows');
    var eta = estimate(snap); if (eta) add(rows, row('Dự kiến giao', eta + ' (giả lập)'));
    var who = sellersOf(snap); if (who) add(rows, row('Bán bởi', who));
    add(rows, row('Tổng đơn', vnd(c.total), 'tot'));
    if (d.order) add(rows, row('Mã đơn', String(d.order.id)));
    add(app, rows);
    add(app, el('p', 'note muted', 'Không thu tiền: đây là đơn giả lập của retailer thử nghiệm.'));
    // Other sellers of the split bill may still be in the open cart or waiting for their own confirmation.
    if (S.session && host.tools !== 'no') add(app, add(el('div', 'acts'), button('Xem giỏ còn lại', 'ghost', function () {
      act('Đang tải giỏ', activeCart, 'Hãy cho tôi xem giỏ hàng đang mở. Dùng phiên mua sắm hiện tại.');
    })));
    add(app, shopLink(true));
  }

  function status(d) {
    header('Kết quả thao tác', { nobag: true });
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
    add(app, shopLink(false));
  }

  applyContext({});
  if (window.parent === window) { message('Hãy mở giao diện này trong Claude.'); return; }
  if (window.ResizeObserver) new ResizeObserver(schedule).observe(document.body);
  request('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'showmeout-shop', version: '0.4.0' }, appCapabilities: {} })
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
