// MCP Apps view for ShowMeOut: one self-contained page served as the ui:// resource.
// It makes no network request and loads no external script. Every value from a tool result is rendered with
// textContent, so retailer text can never become markup. It holds no shopping proof: actions go to Claude
// through ui/message, and the retailer checkout opens through ui/open-link.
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
.bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:12px;padding-top:10px;border-top:1px solid var(--line)}
button{font:inherit;padding:7px 14px;border-radius:8px;border:1px solid var(--accent);background:var(--accent);color:var(--accent-fg);cursor:pointer}
button:disabled{opacity:.5;cursor:not-allowed}
.rows{border:1px solid var(--line);border-radius:10px;background:var(--card);overflow:hidden}
.row{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:8px 12px;border-top:1px solid var(--line)}
.row:first-child{border-top:0}
.row .name{min-width:0;word-break:break-word}
.row .amt{white-space:nowrap;font-variant-numeric:tabular-nums}
.tot{font-weight:600}
.note{margin-top:10px}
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
  var CART_STATUS = { active: 'Đang mở', canceled: 'Đã hủy', checked_out: 'Đã chuyển sang bước thanh toán' };
  var CHECKOUT_STATUS = { requires_buyer: 'Chờ bạn xác nhận trên trang của retailer', completed: 'Đã đặt đơn giả lập, không thu tiền', canceled: 'Đã hủy' };
  var AVAILABILITY = { in_stock: ['Còn hàng', 'ok'], out_of_stock: ['Hết hàng', 'bad'] };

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
  function message(text) { clear(app); add(app, el('p', 'muted', text)); schedule(); }

  // --- JSON-RPC over postMessage with the host ---
  function post(msg) { window.parent.postMessage(msg, '*'); }
  function notify(method, params) { post({ jsonrpc: '2.0', method: method, params: params || {} }); }
  function request(method, params) {
    return new Promise(function (resolve, reject) {
      var id = seq++;
      var timer = setTimeout(function () { delete waiting[id]; reject(new Error('timeout')); }, 8000);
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
    if (m.method === 'ui/notifications/tool-result') show(m.params);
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

  function show(result) {
    var data = result && result.structuredContent;
    if (!data || data.v !== 1) { message('Kết quả này chưa có giao diện. Xem nội dung văn bản ở trên.'); return; }
    clear(app);
    if (data.kind === 'products') products(Array.isArray(data.items) ? data.items : [], false);
    else if (data.kind === 'product') products(data.item ? [data.item] : [], true);
    else if (data.kind === 'cart' && data.cart) cart(data.cart);
    else if (data.kind === 'checkout' && data.checkout) checkout(data);
    else if (data.kind === 'status') status(data);
    else message('Kết quả này chưa có giao diện. Xem nội dung văn bản ở trên.');
    schedule();
  }

  // --- products: local selection only; adding to the cart is an explicit message to Claude ---
  function products(items, single) {
    add(app, el('h1', '', single ? 'Chi tiết sản phẩm' : 'Kết quả tìm kiếm (' + items.length + ')'));
    add(app, el('p', 'muted', 'Giá và tồn kho là ảnh chụp có hạn dùng. Retailer kiểm tra lại khi bạn thêm vào giỏ và khi xác nhận.'));
    if (!items.length) { add(app, el('p', '', 'Không có sản phẩm phù hợp.')); return; }
    var picked = {};
    var grid = el('div', 'grid');
    var count = el('span', '', '');
    var send = el('button', '', 'Thêm vào giỏ');
    var note = el('div', 'note muted');
    function refresh() {
      var n = Object.keys(picked).length;
      count.textContent = n ? 'Đã chọn ' + n + ' sản phẩm' : 'Chưa chọn sản phẩm nào';
      send.disabled = !n;
      schedule();
    }
    items.forEach(function (it) {
      var title = typeof it.title === 'string' ? it.title : '';
      var sellable = it.availability === 'in_stock' && it.snapshotFresh === true && typeof it.priceMinor === 'number';
      var card = el('div', 'card');
      add(card, el('div', 'thumb', title.trim().charAt(0).toUpperCase() || '?'));
      add(card, el('div', 'title', title));
      add(card, el('div', 'price', vnd(it.priceMinor)));
      var tag = it.snapshotFresh === true ? (AVAILABILITY[it.availability] || ['Chưa xác nhận', 'warn']) : ['Chưa xác nhận', 'warn'];
      add(card, el('span', 'badge ' + tag[1], tag[0]));
      if (sellable) {
        var qty = el('input'); qty.type = 'number'; qty.min = '1'; qty.max = '20'; qty.value = '1';
        qty.setAttribute('aria-label', 'Số lượng ' + title);
        var box = el('input'); box.type = 'checkbox'; box.setAttribute('aria-label', 'Chọn ' + title);
        var label = el('label'); add(label, box, el('span', '', 'Chọn'));
        add(card, add(el('div', 'pick'), label, qty));
        box.addEventListener('change', function () {
          if (box.checked) { picked[it.id] = { item: it, qty: qty }; card.classList.add('on'); }
          else { delete picked[it.id]; card.classList.remove('on'); }
          refresh();
        });
        qty.addEventListener('change', function () { qty.value = String(clampQty(qty.value)); });
      }
      add(grid, card);
    });
    add(app, grid);
    add(app, add(el('div', 'bar'), count, send), note);
    send.addEventListener('click', function () {
      var lines = Object.keys(picked).map(function (key) {
        var p = picked[key];
        return clampQty(p.qty.value) + ' × ' + p.item.title + ' (variantId: ' + p.item.id + ')';
      });
      var text = 'Hãy thêm vào giỏ hàng của tôi: ' + lines.join('; ') + '. Dùng phiên mua sắm hiện tại, sau đó cho tôi xem giỏ hàng.';
      send.disabled = true;
      note.textContent = 'Đang gửi yêu cầu cho Claude...';
      request('ui/message', { role: 'user', content: [{ type: 'text', text: text }] }).then(function () {
        note.textContent = 'Đã gửi yêu cầu. Claude sẽ thêm vào giỏ và hiển thị lại giỏ hàng.';
      }).catch(function () {
        note.textContent = 'Giao diện này chưa gửi được yêu cầu cho Claude. Hãy sao chép đoạn dưới đây và gửi trong khung chat.';
        var area = el('textarea'); area.readOnly = true; area.rows = 3; area.value = text;
        area.addEventListener('focus', function () { area.select(); });
        add(note, area);
        send.disabled = false;
        schedule();
      });
    });
    refresh();
  }

  // --- cart: read-only; Claude changes it through the existing prepare/execute tools ---
  function cart(c) {
    var items = Array.isArray(c.items) ? c.items : [];
    var vouchers = Array.isArray(c.vouchers) ? c.vouchers : [];
    add(app, el('h1', '', 'Giỏ hàng'));
    add(app, el('p', 'muted', (CART_STATUS[c.status] || String(c.status || '')) + (c.revision ? ' · phiên bản ' + c.revision : '')));
    var rows = el('div', 'rows');
    if (!items.length) add(rows, row('Giỏ hàng trống', ''));
    items.forEach(function (l) { add(rows, row(l.quantity + ' × ' + l.title, vnd(l.quantity * l.unitPrice))); });
    add(app, rows);
    if (vouchers.length) {
      var vr = el('div', 'rows note');
      vouchers.forEach(function (v) { add(vr, row('Mã ' + v.code, v.status === 'accepted' ? 'Đã áp dụng' : 'Bị từ chối', v.status === 'accepted' ? 'ok' : 'bad')); });
      add(app, vr);
    }
    var totals = el('div', 'rows note');
    add(totals, row('Tạm tính', vnd(c.subtotal)));
    if (c.discount > 0) add(totals, row('Giảm giá', '-' + vnd(c.discount)));
    add(totals, row('Tổng cộng', vnd(c.total), 'tot'));
    add(app, totals);
    add(app, el('p', 'note muted', 'Tổng tiền do retailer tính. Muốn đổi số lượng hoặc áp mã, hãy nhắn cho Claude.'));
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
    if (c.status === 'requires_buyer' && typeof c.continueUrl === 'string' && /^https:\/\//.test(c.continueUrl)) {
      var open = el('button', '', 'Mở trang xác nhận của retailer');
      var note = el('div', 'note muted');
      open.addEventListener('click', function () {
        request('ui/open-link', { url: c.continueUrl }).catch(function () {
          note.textContent = 'Claude chưa mở được liên kết. Hãy sao chép địa chỉ dưới đây vào trình duyệt.';
          var input = el('input'); input.readOnly = true; input.value = c.continueUrl;
          input.addEventListener('focus', function () { input.select(); });
          add(note, input);
          schedule();
        });
      });
      add(app, add(el('div', 'note'), open), note);
    }
    add(app, el('p', 'note muted', 'Bạn xác nhận cuối cùng trên trang của retailer. Hoàn tất nghĩa là đặt đơn giả lập, không thu tiền. Sau đó hãy nhờ Claude kiểm tra lại trạng thái.'));
  }

  function status(d) {
    add(app, el('h1', '', 'Kết quả thao tác'));
    var text = d.state === 'unknown_outcome' ? 'Chưa rõ kết quả. Claude sẽ tra lại thay vì gửi yêu cầu mới.' :
      d.error ? 'Không thực hiện được: ' + d.error : 'Trạng thái: ' + (d.state || 'không rõ');
    add(app, el('p', d.error ? 'bad' : '', text));
  }

  applyContext({});
  if (window.parent === window) { message('Hãy mở giao diện này trong Claude.'); return; }
  if (window.ResizeObserver) new ResizeObserver(schedule).observe(document.body);
  request('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'showmeout-shop', version: '0.1.0' }, appCapabilities: {} })
    .then(function (res) {
      if (res && res.hostContext) applyContext(res.hostContext);
      notify('ui/notifications/initialized', {});
      schedule();
    })
    .catch(function () { message('Không kết nối được với Claude. Xem nội dung văn bản ở trên.'); });
})();
</script>
</body>
</html>`;
