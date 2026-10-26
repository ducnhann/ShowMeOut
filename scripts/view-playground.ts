// Local test host for the MCP Apps view (no Claude, no database, no network beyond localhost).
// It plays the Chat App side of the standard: it fetches the ui:// HTML, renders it in a sandboxed iframe, answers the view's
// JSON-RPC over postMessage, applies a tool allowlist, and shows every message the view sends, sorted into the three event kinds:
//   notification = ui/notifications/* (size-changed, initialized)   tool_call = tools/call   prompt = ui/message
// The "retailer" is a small in-page fixture, so cart totals here are only a stand-in for the real retailer's numbers.
// Run: pnpm dev:view   then open the address it prints (127.0.0.1 only).
import { createServer } from 'node:http';
import { mcpAppHtml } from '../apps/api/mcp-app-view.ts';

const port = Number(process.env.VIEW_PLAYGROUND_PORT ?? 4179);

// Written as a plain string with no template placeholders, so it is served as is.
const hostPage = String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ShowMeOut view playground</title>
<style>
:root{color-scheme:light dark;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
body{margin:0;display:grid;grid-template-columns:minmax(320px,auto) 1fr;gap:20px;padding:16px;background:#e9ecf1;color:#18213b}
@media (prefers-color-scheme:dark){body{background:#0b0f1e;color:#e6e9f2}}
@media (max-width:900px){body{grid-template-columns:1fr}}
h2{font-size:13px;margin:0 0 6px}
.bar{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
button,select{font:inherit;padding:5px 10px;border-radius:6px;border:1px solid #8c95a8;background:transparent;color:inherit;cursor:pointer}
#stage{background:#fff;border-radius:10px;padding:10px;min-width:340px}
#frame{border:0;width:420px;max-width:100%;height:300px;display:block;margin:0 auto}
.panel{background:rgba(127,127,127,.1);border-radius:10px;padding:10px;margin-bottom:12px}
table{width:100%;border-collapse:collapse;font-size:12.5px}
td:first-child{white-space:nowrap;width:1%}
td{padding:3px 6px;border-top:1px solid rgba(127,127,127,.25);vertical-align:top;word-break:break-word}
.k-notification{color:#6b7280}.k-tool_call{color:#1d4ed8}.k-prompt{color:#b45309}.k-service{color:#0f766e}.k-blocked{color:#b91c1c;font-weight:700}
#chat div{background:#dbe4ff;color:#18213b;border-radius:10px;padding:6px 10px;margin:4px 0;max-width:80%}
pre{white-space:pre-wrap;word-break:break-word;margin:0;font-size:12px}
</style></head><body>
<section>
  <div class="bar">
    <button data-s="search">Search tops + pants</button><button data-s="detail">One product detail</button><button data-s="empty">Empty cart</button>
    <button id="theme">Toggle light/dark</button>
    <select id="width"><option>320</option><option selected>420</option><option>640</option></select>
  </div>
  <div id="stage"><iframe id="frame" title="MCP App view" sandbox="allow-scripts"></iframe></div>
</section>
<section>
  <div class="panel"><h2>Events the view sends to the host</h2><table id="log"></table></div>
  <div class="panel"><h2>Messages the view asks the host to send (prompt)</h2><div id="chat"></div></div>
  <div class="panel"><h2>Context the view shares with the model (ui/update-model-context)</h2><pre id="ctx">(none yet)</pre></div>
</section>
<script>
(function () {
  'use strict';
  var frame = document.getElementById('frame'); var logEl = document.getElementById('log');
  var theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  var SESSION = 'P'.repeat(43);
  // The host decides which tools a view may run. These are the ones the view uses; anything else is refused.
  var ALLOWED = ['start_shopping_session', 'search_products', 'get_active_cart', 'get_cart', 'prepare_mutation', 'execute_mutation', 'recover_mutation', 'get_checkout'];

  // ---- fixture retailer ----
  var CAT = {
    a1: { t: 'Basic polo shirt M', pt: 'Basic polo shirt', c: 'tops', s: 'M', col: 'white', sel: ['vesna', 'VESNA'], p: 219000, d: [0, 3, 7], rid: 'polo-M-a' },
    a2: { t: 'Basic polo shirt M', pt: 'Basic polo shirt', c: 'tops', s: 'M', col: 'white', sel: ['archive', 'Archive 31'], p: 225000, d: [20000, 2, 5], rid: 'polo-M-b' },
    a3: { t: 'Basic polo shirt L', pt: 'Basic polo shirt', c: 'tops', s: 'L', col: 'black', sel: ['vesna', 'VESNA'], p: 219000, d: [0, 3, 7], rid: 'polo-L-a' },
    a4: { t: 'Basic polo shirt L', pt: 'Basic polo shirt', c: 'tops', s: 'L', col: 'black', sel: ['maison', 'Maison Vandal'], p: 205000, d: [10950, 6, 12], rid: 'polo-L-c' },
    q1: { t: 'Slim jeans L', pt: 'Slim jeans', c: 'bottoms', s: 'L', col: 'denim blue', sel: ['vesna', 'VESNA'], p: 480000, d: [0, 3, 7], rid: 'jean-L-a' },
    q2: { t: 'Joggers black M', pt: 'Joggers', c: 'bottoms', s: 'M', col: 'black', sel: ['street', 'Street Style Shop'], p: 259000, d: [25000, 3, 6], rid: 'jogger-M-t' },
    v1: { t: 'Floral dress M', pt: 'Floral dress', c: 'dresses', s: 'M', col: 'floral', sel: ['vesna', 'VESNA'], p: 350000, d: [0, 3, 7], rid: 'dress-M-a' },
    k1: { t: 'Denim jacket S', pt: 'Denim jacket', c: 'tops', s: 'S', col: 'blue', sel: ['archive', 'Archive 31'], p: 690000, d: [5000, 5, 9], rid: 'jacket-S-b' }
  };
  var PRODUCT = { a1: 'p-polo', a2: 'p-polo', a3: 'p-polo', a4: 'p-polo', q1: 'p-jean', q2: 'p-jogger', v1: 'p-dress', k1: 'p-jacket' };
  function offer(id) {
    var o = CAT[id];
    return { id: id, title: o.t, productTitle: o.pt, category: o.c, productId: PRODUCT[id], priceMinor: o.p, currency: 'VND', availability: 'in_stock', snapshotFresh: true,
      options: { size: o.s, color: o.col }, seller: { id: o.sel[0], name: o.sel[1] }, delivery: { feeMinor: o.d[0], minDays: o.d[1], maxDays: o.d[2] } };
  }
  var cart = null; var rev = 0; var ops = {};
  function line(l) {
    var o = CAT[l.variantId];
    return { variantId: o.rid, catalogId: l.variantId, productId: PRODUCT[l.variantId], productTitle: o.pt, category: o.c, options: { size: o.s, color: o.col },
      seller: { id: o.sel[0], name: o.sel[1] }, delivery: { feeMinor: o.d[0], minDays: o.d[1], maxDays: o.d[2] }, title: o.t, quantity: l.quantity, unitPrice: o.p };
  }
  function cartView() {
    return { v: 1, kind: 'cart', cart: { id: '33333333-3333-4333-8333-333333333333', status: cart.status, revision: rev, currency: 'VND', subtotal: cart.sub, discount: cart.disc,
      total: cart.sub - cart.disc, items: cart.lines.map(line), vouchers: [],
      promotions: cart.disc ? [{ code: 'TOP_BOTTOM_COMBO', title: 'Top + bottom combo: 50,000 VND off', amount: cart.disc }] : [] } };
  }
  function result(structured, text) { var r = { content: [{ type: 'text', text: text || '{}' }] }; if (structured) r.structuredContent = structured; return r; }
  function fail(code) { return { isError: true, content: [{ type: 'text', text: code }] }; }
  // Same rule as the catalog: a term must start a word of the product name, colour or size; the seller is never searched.
  function plain(text) { return String(text).normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase(); }
  function findOffers(query) {
    var terms = plain(query).split(/\s+/).filter(Boolean);
    return Object.keys(CAT).filter(function (id) {
      var words = plain(CAT[id].t + ' ' + CAT[id].pt + ' ' + CAT[id].col).split(/\s+/);
      return terms.every(function (term) { return words.some(function (w) { return w.indexOf(term) === 0; }); });
    });
  }
  function runTool(name, a) {
    if (name === 'search_products' && a.shoppingSession === SESSION) {
      var qs = a.queries || [a.query]; var seen = {}; var all = [];
      var groups = qs.map(function (q) { var ids = findOffers(q); ids.forEach(function (id) { if (!seen[id]) { seen[id] = 1; all.push(id); } }); return { query: q, itemIds: ids }; });
      var view = { v: 1, kind: 'products', items: all.map(offer) }; if (a.queries) view.groups = groups;
      return result(view, JSON.stringify(all));
    }
    if (name === 'start_shopping_session') return result(null, JSON.stringify({ shoppingSession: SESSION }));
    if (a.shoppingSession !== SESSION) return fail('shopping_session_required');
    if (name === 'get_active_cart') return cart && cart.status === 'active' ? result(cartView()) : result({ v: 1, kind: 'cart' }, JSON.stringify({ cart: null }));
    if (name === 'get_cart') return cart ? result(cartView()) : fail('not_found');
    if (name === 'prepare_mutation') { ops[a.operationId] = a; return result(); }
    if (name === 'execute_mutation') {
      var o = ops[a.id]; if (!o) return fail('operation_not_found');
      if (o.type === 'create_cart' || o.type === 'replace_cart') {
        if (o.type === 'replace_cart' && cart && o.expectedRevision !== rev) return result({ v: 1, kind: 'status', state: 'failed_confirmed', error: 'revision_conflict' });
        rev++;
        var sub = 0; var hasTop = false; var hasPants = false;
        o.items.forEach(function (l) { sub += l.quantity * CAT[l.variantId].p; if (CAT[l.variantId].c === 'tops') hasTop = true; if (CAT[l.variantId].c === 'bottoms') hasPants = true; });
        cart = { status: 'active', lines: o.items, sub: sub, disc: hasTop && hasPants ? 50000 : 0 };
        return result(cartView());
      }
      if (o.type === 'cancel_cart') { rev++; cart = null; return result({ v: 1, kind: 'cart' }); }
      if (o.type === 'create_checkout') {
        rev++; cart.status = 'checked_out';
        return result({ v: 1, kind: 'checkout', checkout: { id: 'chk-1', status: 'requires_buyer', total: cart.sub - cart.disc, currency: 'VND', expiresAt: new Date(Date.now() + 86400000).toISOString(), continueUrl: 'https://retailer.example/checkout-demo' } });
      }
      return fail('not_found');
    }
    if (name === 'get_checkout') return result({ v: 1, kind: 'checkout', checkout: { id: 'chk-1', status: 'completed', total: cart.sub - cart.disc, currency: 'VND' }, order: { id: 'ord-7f3a' } });
    return fail('not_found');
  }

  // ---- host side of the postMessage bridge ----
  function kindOf(method) {
    if (method === 'tools/call') return 'tool_call';
    if (method === 'ui/message') return 'prompt';
    if (typeof method === 'string' && method.indexOf('ui/notifications/') === 0) return 'notification';
    return 'service';
  }
  function logLine(kind, text) {
    var tr = document.createElement('tr'); var a = document.createElement('td'); var b = document.createElement('td');
    a.textContent = kind; a.className = 'k-' + kind; b.textContent = text; tr.appendChild(a); tr.appendChild(b); logEl.insertBefore(tr, logEl.firstChild);
    while (logEl.children.length > 60) logEl.removeChild(logEl.lastChild);
  }
  function reply(id, res) { frame.contentWindow.postMessage({ jsonrpc: '2.0', id: id, result: res }, '*'); }
  function refuse(id, code, text) { frame.contentWindow.postMessage({ jsonrpc: '2.0', id: id, error: { code: code, message: text } }, '*'); }
  window.addEventListener('message', function (event) {
    // Only the iframe we created may talk to us; a sandboxed srcdoc has an opaque origin, so the window is the identity.
    if (event.source !== frame.contentWindow) return;
    var m = event.data;
    if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return;
    var kind = kindOf(m.method); var p = m.params || {};
    if (m.method === 'ui/initialize') {
      logLine('service', 'ui/initialize'); reply(m.id, { protocolVersion: '2026-01-26', hostInfo: { name: 'showmeout-playground', version: '1' },
        hostCapabilities: { serverTools: {}, updateModelContext: {} }, hostContext: { theme: theme } }); return;
    }
    if (m.method === 'ui/notifications/size-changed') { if (typeof p.height === 'number') frame.style.height = Math.min(4000, Math.max(80, p.height)) + 'px'; logLine(kind, 'size-changed ' + p.height); return; }
    if (kind === 'notification') { logLine(kind, m.method); return; }
    if (m.method === 'tools/call') {
      if (ALLOWED.indexOf(p.name) < 0) { logLine('blocked', 'tools/call ' + p.name + ' (not on the allow list)'); refuse(m.id, -32601, 'Tool not allowed'); return; }
      var hidden = p.arguments && p.arguments.shoppingSession ? 'shoppingSession hidden' : '';
      logLine(kind, p.name + ' ' + JSON.stringify(Object.assign({}, p.arguments, p.arguments && p.arguments.shoppingSession ? { shoppingSession: '…' } : {})).slice(0, 220) + (hidden ? ' (' + hidden + ')' : ''));
      setTimeout(function () { reply(m.id, runTool(p.name, p.arguments || {})); }, 60); return;
    }
    if (m.method === 'ui/message') {
      var text = p.content && p.content[0] && p.content[0].text ? String(p.content[0].text) : '';
      logLine(kind, text.slice(0, 160)); var bubble = document.createElement('div'); bubble.textContent = text; document.getElementById('chat').appendChild(bubble); reply(m.id, {}); return;
    }
    if (m.method === 'ui/update-model-context') {
      var t = p.content && p.content[0] && p.content[0].text ? String(p.content[0].text) : ''; document.getElementById('ctx').textContent = t; logLine(kind, 'update-model-context (' + t.length + ' characters)'); reply(m.id, {}); return;
    }
    if (m.method === 'ui/open-link') {
      logLine(kind, 'open-link ' + String(p.url).slice(0, 120) + ' (the playground does not open external pages)'); reply(m.id, {}); return;
    }
    if (m.id !== undefined) refuse(m.id, -32601, 'Method not found');
  });

  // ---- scenarios: the host pushes data into the view (state hydration) ----
  function toView(method, params) { frame.contentWindow.postMessage({ jsonrpc: '2.0', method: method, params: params }, '*'); }
  var SCENARIOS = {
    search: function () {
      toView('ui/notifications/tool-input', { arguments: { queries: ['polo', 'jeans'] } });
      toView('ui/notifications/tool-result', { content: [{ type: 'text', text: 'ok' }], structuredContent: { v: 1, kind: 'products', items: ['a1', 'a2', 'a3', 'a4', 'k1', 'q1'].map(offer),
        groups: [{ query: 'polo', itemIds: ['a1', 'a2', 'a3', 'a4', 'k1'] }, { query: 'jeans', itemIds: ['q1'] }] } });
    },
    detail: function () { toView('ui/notifications/tool-result', { content: [{ type: 'text', text: 'ok' }], structuredContent: { v: 1, kind: 'product', item: offer('a1') } }); },
    empty: function () { toView('ui/notifications/tool-result', { content: [{ type: 'text', text: 'ok' }], structuredContent: { v: 1, kind: 'cart' } }); }
  };
  function start(name) {
    frame.onload = function () { setTimeout(SCENARIOS[name], 250); };
    cart = null; rev = 0; ops = {};
    fetch('/view.html').then(function (r) { return r.text(); }).then(function (html) { frame.srcdoc = html; });
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-s]'), function (b) { b.addEventListener('click', function () { start(b.getAttribute('data-s')); }); });
  document.getElementById('theme').addEventListener('click', function () { theme = theme === 'dark' ? 'light' : 'dark'; toView('ui/notifications/host-context-changed', { theme: theme }); });
  document.getElementById('width').addEventListener('change', function (e) { frame.style.width = e.target.value + 'px'; });
  start('search');
})();
</script></body></html>`;

const server = createServer((request, response) => {
  const path = (request.url ?? '/').split('?')[0];
  if (path === '/view.html') { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); response.end(mcpAppHtml); return; }
  if (path === '/') {
    // The host page itself needs inline script; the view loads in a sandbox with no network access of its own.
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    response.end(hostPage); return;
  }
  response.writeHead(404, { 'content-type': 'text/plain' }); response.end('not found');
});
server.listen(port, '127.0.0.1', () => { console.log('View playground: http://127.0.0.1:' + port + '/'); });
