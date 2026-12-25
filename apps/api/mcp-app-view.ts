import sharp from 'sharp';
import { productPhotos, readProductPhoto } from '../../packages/contracts/product-photo-file.ts';
import { platformPolicyVi, platformPolicyVersion } from '../../packages/contracts/platform-policy.ts';
import { colorVi } from '../../packages/contracts/product-art.ts';
import { writtenLanguageSource } from '../../packages/contracts/written-language.ts';
import { codReview, lostStages, stageInChat } from '../../packages/contracts/cod-orders.ts';
import { viewVi } from './mcp-app-view-vi.ts';
import { shoppingTheme, shoppingProductStyles } from '../../packages/contracts/shopping-styles.ts';

// MCP Apps view for ShowMeOut: one self-contained page served as the ui:// resource.
// It makes no network request and loads no external script. Every value from a tool result is rendered with
// textContent, so retailer text can never become markup.
// Actions run directly: the view asks the host to proxy tools/call to the same MCP tools Claude uses (start_shopping_session,
// get_active_cart, prepare_mutation, execute_mutation, recover_mutation, get_cart, get_checkout), so "add to cart", quantity, remove, voucher and
// "create checkout" change the retailer cart and redraw it without a chat message. The shopping session lives only in this
// page's memory. Search opens the shop with an optional session from tool input. Subsequent tools return data
// for this frame. Always read the open cart before merging changes because Claude can change it from chat too.
// Hosts that cannot proxy tool calls fall back to ui/message (a request typed on the shopper's behalf), then to copyable text.
// The retailer checkout opens through ui/open-link; the buyer confirms on the retailer page, never here.
// Embed one preview per shipped photo in the versioned UI. A host may forward only structuredContent
// and block retailer image requests. Only repository keys and base64 bytes enter the script.
const previews = await Promise.all([...productPhotos].map(async key => {
  try {
    const jpeg = await readProductPhoto(key);
    const bytes = await sharp(jpeg).resize(224, 224, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 62, effort: 2 }).toBuffer();
    return [key, bytes.toString('base64')];
  } catch {
    // One unavailable image should fall back to retailer artwork, not prevent the API starting.
    console.warn('MCP preview unavailable for', key);
    return [key, null];
  }
}));

const policyVi = { title: 'Điều khoản ShowMeOut', lead: 'Trách nhiệm của ShowMeOut và từng shop.', version: platformPolicyVersion, sections: platformPolicyVi };

export const mcpAppHtml = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ShowMeOut</title>
<style>
${shoppingTheme}
*{box-sizing:border-box}
body{margin:0;font:14px/1.5 "Segoe UI",system-ui,sans-serif;overflow-wrap:anywhere;color:var(--ink);background:transparent}
#app{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px;min-height:80px}
#app:has(.product-rail){background:var(--paper)}
h1{font-size:19px;line-height:1.25;margin:0;font-weight:650;letter-spacing:-.02em;flex:1;min-width:0}
h2{font-size:15px;margin:16px 0 8px;font-weight:650}
p{margin:0 0 10px}
.muted{color:var(--muted);font-size:13px}
.ok{color:var(--good)}.warn{color:var(--star)}.bad{color:var(--danger)}
.hd{display:flex;align-items:center;gap:10px;margin-bottom:14px}
.mark{background:var(--yellow);color:var(--on-yellow);padding:6px 8px;border-radius:6px;font-size:12px;font-weight:650;line-height:1.2}
button{font:inherit;font-weight:600;padding:9px 14px;border-radius:10px;border:1px solid var(--ink);background:var(--ink);color:var(--on-ink);cursor:pointer}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
button.ghost,button.bag{background:var(--card);color:var(--ink);border-color:var(--line)}
button.ghost:hover,button.bag:hover{border-color:var(--ink)}
button.icon{width:38px;height:38px;padding:0;border-radius:50%;background:var(--soft);color:var(--ink);border:0;font-size:19px}
button.bag{display:flex;align-items:center;gap:8px;padding:0 13px;height:42px;border-radius:999px}
.count{display:grid;place-items:center;background:var(--ink);color:var(--on-ink);border-radius:999px;min-width:22px;height:22px;padding:0 6px;font-size:12px;font-variant-numeric:tabular-nums}
button.mini{padding:5px 10px;min-width:32px;border-radius:8px;font-size:13px}
button.cta{width:100%;display:flex;justify-content:center;align-items:center;padding:13px 14px;font-size:15px;margin-top:12px;font-variant-numeric:tabular-nums}
button.cta.split{justify-content:space-between;gap:10px;flex-wrap:wrap}
.grp .cta.split{background:var(--card);color:var(--ink);font-size:14px}
button.back{width:100%;margin-top:12px}
button:disabled{opacity:.5;cursor:not-allowed}
.busy{pointer-events:none;opacity:.7}
${shoppingProductStyles}
.product-rail{scrollbar-width:thin;scrollbar-color:var(--scroll) transparent}
.product-card{font-weight:400;color:var(--ink)}
.dot{width:11px;height:11px;margin-right:5px;vertical-align:middle}
.pic{display:block;position:relative;overflow:hidden;aspect-ratio:1;width:100%;flex:none}
.pic:not(.card-photo){border-radius:12px;background:#f2f2ef}
.pic svg,.pic img{position:absolute;inset:0;width:100%;height:100%}
.pic img{object-fit:contain}
.pic.card-photo img{object-fit:cover}
.pic:has(img) svg{display:none}
.pic svg rect{fill:#f2f2ef}
.pic.sm{width:68px;height:76px;border-radius:8px}
.pic.thumb{width:42px;height:42px;border-radius:7px}
.zoombtn{position:relative;display:block;width:min(100%,300px);margin:0 auto;padding:0;border:0;background:none;border-radius:15px;cursor:zoom-in;line-height:0}
.zoomhint{position:absolute;right:8px;bottom:8px;padding:3px 9px;border-radius:999px;background:var(--card);color:var(--ink);border:1px solid var(--line);font-size:12px;font-weight:600;line-height:1.4}
.lightbox{position:fixed;inset:0;z-index:20;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:16px;background:rgba(8,11,24,.92)}
.lightbox .pic.zoom{width:min(100%,520px,calc(100vh - 120px));min-width:180px;flex:none;border-radius:12px}
.lightbox .cap{color:#fff;font-weight:700;text-align:center;line-height:1.3;max-width:520px}
.lightbox .close{min-width:120px;background:var(--card);color:var(--ink);border:1px solid var(--line);font-weight:700}
.thumbs,.sizes{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 14px}
.thumbbtn{display:flex;align-items:center;gap:8px;padding:4px 12px 4px 4px;background:var(--card);color:var(--ink);border-color:var(--line);text-transform:capitalize}
.thumbbtn.on{background:var(--ink);color:var(--on-ink)}
.thumbbtn .pic{width:38px;height:36px}
.big-price{font-size:25px;letter-spacing:-.5px;font-weight:700}
.label{font-weight:650;margin-top:14px}
button.chip{background:var(--soft);border-color:var(--line);color:var(--ink);min-width:46px;min-height:42px;font-weight:500}
button.chip:hover:not(:disabled){border-color:var(--ink)}
button.chip.on{background:var(--ink);border-color:var(--ink);color:var(--paper)}
button.chip.ghost{background:transparent;border-style:dashed;color:var(--muted)}
button.chip.ghost:hover{color:var(--ink);border-color:var(--ink)}
.detail button.chip:not(.on){background:var(--card)}
.category-box{margin:10px 0 14px}
.category-head{display:flex;align-items:center;justify-content:space-between;min-height:28px;margin-bottom:6px}
.category-title{color:var(--body-text);font-size:13px;font-weight:600}
button.category-clear{border:0;background:transparent;color:var(--muted);padding:4px;font-size:13px;text-decoration:underline}
.categories{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:1fr;gap:8px}
.categories button.chip{min-width:0;min-height:42px;padding:6px 8px;font-size:13px;line-height:1.25}
@media(min-width:600px){.categories{grid-template-columns:repeat(6,minmax(0,1fr))}}
button.policy-link{display:block;margin:10px auto 0;border:0;background:transparent;padding:4px;text-decoration:underline;font-weight:400;font-size:13px;color:var(--muted)}
.policy-block{padding:12px 0;border-bottom:1px solid var(--line)}.policy-block:last-of-type{border-bottom:0}
.policy-q{margin:0 0 4px;font-weight:600}.policy-text{margin:0;white-space:pre-wrap}
.working{display:inline-flex;gap:5px;align-items:center;vertical-align:middle;margin-left:8px}
.working i{width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.4;animation:blink 1.2s infinite}
.working i:nth-child(2){animation-delay:.2s}.working i:nth-child(3){animation-delay:.4s}
@keyframes blink{0%,60%,100%{opacity:.35}30%{opacity:1}}
@media(prefers-reduced-motion:reduce){.working i{animation:none}}
.sellers{display:flex;flex-direction:column;gap:8px;margin:8px 0}
.shop-row{border:1px solid var(--line)}
.seller{cursor:pointer}
.seller:hover:not(.off){border-color:var(--hover-line)}
.shop-row.on{border-color:var(--focus);box-shadow:inset 0 0 0 1px var(--focus);background:var(--tint)}
.seller.off{opacity:.6;cursor:not-allowed}
.shop-info .muted,.shop-info .card-rating{display:block;color:var(--muted);font-size:12px;line-height:1.4}
.shop-price,.line .amt{font-weight:650;font-variant-numeric:tabular-nums}
.shophead{display:flex;align-items:center;gap:12px;margin:2px 0 8px}
.shophead .title,.shopname,.shopbar .title{font-weight:650}
.shopbar{margin-top:14px;flex-wrap:wrap}
.shopbar .shop-info{min-width:120px}
.shopbar .title:focus{outline:none}
.pager{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:6px;margin:12px 0 4px}
.pager .gap{color:var(--muted);padding:0 2px}
button.num.on{border-color:var(--ink);background:var(--ink);color:var(--on-ink)}
.range{text-align:center;margin:2px 0 0}
.detail-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-items:start}
.detail-actions{display:flex;align-items:center;gap:8px;margin-top:16px;flex-wrap:wrap;border-top:1px solid var(--line);padding-top:14px}
.detail-actions .add-button{min-width:130px}
.stepper{display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:8px}
.stepper button.mini{width:32px;height:32px;padding:0;border:0;background:transparent;font-size:17px}
.stepper button:hover:not(:disabled){background:var(--side)}
.stepper .qty{width:34px;text-align:center;font-weight:600;font-variant-numeric:tabular-nums}
.detail-actions .stepper{height:48px;border-radius:12px}
.detail-actions .stepper button{height:42px;width:36px;font-size:21px}
.grp{margin:16px 0}
.grp-hd{display:flex;align-items:center;gap:10px;margin-bottom:4px}
.grp-hd .shop-avatar{width:26px;height:26px;border-radius:8px;background:var(--ink);color:var(--on-ink);font-size:12px}
.line{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:6px 12px;align-items:start;padding:12px;margin:8px 0;border:1px solid var(--line);border-radius:12px}
.line .pic{grid-row:span 2}
.line .ttl,.grp-hd .ttl{font-weight:600}
.ctl{grid-column:2/-1;display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap}
.ctl>button.mini{border:0;color:var(--muted);padding:4px}
.ctl>button.mini:hover{color:var(--danger)}
.rows{margin-top:12px}
.row{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:5px 0}
.row .amt{font-variant-numeric:tabular-nums}
.row.tot{border-top:1px solid var(--line);margin-top:6px;padding-top:10px;font-size:16px;font-weight:650}
.form{display:flex;gap:8px;margin-top:12px}
input[type=text],textarea,input[readonly]{min-width:0;padding:10px 12px;border:1px solid var(--field);border-radius:12px;background:var(--card);color:var(--ink);font:inherit}
input[type=text]{flex:1}
textarea,input[readonly]{width:100%;margin-top:6px}
.search{padding:5px;border:1px solid var(--field);border-radius:20px;background:var(--card);box-shadow:0 2px 14px rgba(34,38,36,.06)}
::placeholder{color:var(--placeholder);opacity:1}
.search input{border:none;background:transparent}
.search:focus-within{border-color:var(--focus);box-shadow:0 0 0 3px var(--focus-glow)}
.search input:focus-visible{outline:none}
.search button{border-radius:999px}
.acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.note{margin:12px 0 0;padding:10px 12px;border-radius:10px;background:var(--note);font-size:13px}
.note:empty{display:none}
.note.bad{background:var(--danger-bg)}
.note.ok,.done{background:var(--good-bg);color:var(--good)}
.done{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;font-weight:650;font-size:16px;margin-bottom:10px}
@media(min-width:580px){.detail-layout{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:22px}}
@media(max-width:480px){
 .seller.shop{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:6px 10px}
 .seller.shop .shop-info{grid-column:2/-1}
 .seller.shop .shop-price{grid-column:2}
 .zoombtn{max-width:230px}
}
@media(max-width:380px){
 #app{padding:12px}
 .line{grid-template-columns:auto minmax(0,1fr)}
 .line .pic{grid-row:span 3}
 .line .amt{grid-column:2}
}
</style>
</head>
<body>
<main id="app" aria-live="polite"><p class="muted">Connecting to Claude...</p></main>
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
  // categories: the kinds of product the shopper is filtering to, chosen in this view and kept across searches until cleared.
  var S = { session: null, own: false, cart: null, lastCart: null, products: null, groups: null, query: '', categories: [], op: null, busy: false, checkouts: {} };
  var noticeEl = null;
  var CART_STATUS = { active: 'Open', canceled: 'Canceled', checked_out: 'Moved to checkout' };
  var CHECKOUT_STATUS = { requires_buyer: 'Waiting for you to confirm on the retailer page', completed: 'Synthetic order placed, no payment collected', canceled: 'Canceled' };
  // An order paid on delivery goes on after its checkout: what each stage is called and means, in English and Vietnamese.
  var STAGES = ${JSON.stringify(stageInChat)};
  var LOST = ${JSON.stringify(lostStages)};
  var COD_REVIEW = ${JSON.stringify(codReview)};
  var AVAILABILITY = { in_stock: ['In stock', 'ok'], out_of_stock: ['Out of stock', 'bad'] };
  // Error codes the tools return (the text of an isError result), in words a shopper can act on.
  var ERRORS = {
    shopping_session_required: 'The shopping session is missing. Ask Claude to reuse the current shopping session.',
    shopping_session_expired: 'The shopping session ended after a period of inactivity and the old cart is gone. Ask Claude to start a new session.',
    seller_required: 'The cart has items from several sellers: check out each seller separately.',
    seller_not_in_cart: 'This seller has no items left in the cart. Reload the cart.',
    ownership_denied: 'This cart or operation does not belong to the current shopping session. Ask Claude to reuse the current shopping session.',
    grant_inactive: 'Shopping is paused for this session.',
    buy_at_shop: 'This shop sells on its own website. Open the product and use the button to the shop\'s page.',
    shop_checkout_not_ready: 'This shop takes no orders at the moment.',
    shop_suspended: 'This shop is suspended and takes no new orders.',
    new_orders_closed: 'ShowMeOut takes no new orders at the moment.',
    variant_unavailable: 'The product is out of stock or its price is not up to date. Search for the product again.',
    not_found: 'This product or cart was not found.',
    operation_not_found: 'This operation was not found.',
    operation_payload_conflict: 'Another operation is still pending. Claude needs to finish or look up that operation first.',
    operation_slot_conflict: 'Another operation is still pending. Claude needs to finish or look up that operation first.',
    revision_conflict: 'The cart just changed. Reload the cart before editing it.',
    active_cart_exists: 'This session already has an open cart; the product is added to that cart.',
    cart_not_active: 'This cart is no longer open (canceled or moved to checkout).',
    cart_expired: 'The cart has expired. Add the products to a new cart.',
    out_of_stock: 'An item just went out of stock at the retailer.',
    price_changed: 'The retailer price just changed. Reload the cart to see the new price.',
    invalid_search: 'The search request is not valid.',
    rate_limited: 'Too many requests. Try again in a minute.',
    shopping_rate_limited: 'Too many requests. Try again in a minute.',
    shopping_capacity_reached: 'The system is overloaded. Try again later.',
    retailer_busy: 'The retailer is busy. Try again in a few minutes.',
    retailer_response_rejected: 'The retailer returned invalid data, so the operation was stopped. Try again later.',
    commerce_unavailable: 'The retailer is not responding right now. Try again later.',
    catalog_unavailable: 'The catalog is not responding right now. Try again later.',
    no_view_data: 'The operation was sent but this view has not received the result. Ask Claude to show the cart again.'
  };

  // --- language: the whole card is in one language, Vietnamese or English ---
  // The shopper decides: the language argument Claude passes, else the words of a search. Before that the host's locale, then the
  // browser's. English text is the key; VI holds the Vietnamese of every key.
  var VI = ${JSON.stringify(viewVi)};
  var COLOR_VI = ${JSON.stringify(colorVi)};
  ${writtenLanguageSource}
  var shopperLang = null; var hostLang = null;
  function known(tag) { var l = String(tag || '').slice(0, 2).toLowerCase(); return l === 'vi' || l === 'en' ? l : null; }
  function lang() { return shopperLang || hostLang || known(typeof navigator === 'object' && navigator ? navigator.language : '') || 'en'; }
  function say(both) { return both[lang() === 'vi' ? 1 : 0]; }
  function stageOf(d) { return d.order && Object.prototype.hasOwnProperty.call(STAGES, d.order.stage) ? STAGES[d.order.stage] : null; }
  function checkoutStatus(d) { var stage = stageOf(d); return stage ? say(stage.label) : d.checkout.payOnDelivery && d.checkout.status === 'requires_buyer' ? t('Waiting for you to order on the order page') : t(CHECKOUT_STATUS[d.checkout.status] || String(d.checkout.status || '')); }
  function applyLang() { document.documentElement.setAttribute('lang', lang()); }
  // Claude may have put a Vietnamese request into English words, so only text typed here can switch the card to English.
  function hear(text, typed) { var l = writtenLanguage(text); if (l === 'vi' || (l && typed)) { shopperLang = l; applyLang(); } }
  function hearArgs(args) {
    if (!args) return;
    if (known(args.language)) { shopperLang = known(args.language); applyLang(); }
    else [args.query].concat(Array.isArray(args.queries) ? args.queries : []).forEach(function (text) { hear(text, false); });
  }
  function t(text, values) {
    var out = lang() === 'vi' && Object.prototype.hasOwnProperty.call(VI, text) ? VI[text] : text;
    return values ? out.replace(/\{(\w+)\}/g, function (all, key) { return Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : all; }) : out;
  }
  function region() { return lang() === 'vi' ? 'vi-VN' : 'en-US'; }
  function colorName(c) { var k = String(c).toLowerCase(); return lang() === 'vi' && Object.prototype.hasOwnProperty.call(COLOR_VI, k) ? COLOR_VI[k] : c; }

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
  // Claude mounts each search in its own sandbox. A focus change works even across isolated frames.
  var collapsePicker = null;
  var collapseTimer;
  window.addEventListener('focus', function () { clearTimeout(collapseTimer); });
  window.addEventListener('blur', function () {
    var collapse = collapsePicker;
    if (!collapse || S.busy) return;
    // Let the click in the other frame finish before the host resizes this one.
    clearTimeout(collapseTimer);
    collapseTimer = setTimeout(function () {
      if (collapse === collapsePicker && !S.busy && !document.hidden && !document.hasFocus()) collapse();
    }, 250);
  });
  function clear(node) {
    if (node === app) collapsePicker = null;
    while (node.firstChild) node.removeChild(node.firstChild);
  }
  function vnd(value) {
    return typeof value === 'number' && isFinite(value) ? new Intl.NumberFormat(region()).format(value) + (lang() === 'vi' ? ' ₫' : ' VND') : t('No price yet');
  }
  function clampQty(value) {
    var n = parseInt(value, 10);
    return isNaN(n) ? 1 : Math.max(1, Math.min(20, n));
  }
  function when(value) {
    var d = new Date(value);
    return isNaN(d.getTime()) ? '' : d.toLocaleString(region());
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
  function message(text) { stopWatching(); clear(app); add(app, el('p', 'muted', text)); schedule(); }
  // The same line as message(), with three animated dots: the request arrived and the answer is on its way.
  function working(text) {
    stopWatching(); clear(app);
    var line = el('p', 'muted', text);
    var dots = el('span', 'working');
    dots.setAttribute('aria-hidden', 'true');
    add(dots, el('i'), el('i'), el('i'));
    line.appendChild(dots);
    add(app, line);
    schedule();
  }
  function describeError(code) {
    if (typeof code !== 'string' || !/^[a-z_]{1,64}$/.test(code)) return t('Invalid request.');
    return Object.prototype.hasOwnProperty.call(ERRORS, code) ? t(ERRORS[code]) : t('Could not complete this (error code: {code}).', { code: code });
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
    else if (m.method === 'ui/notifications/tool-input') { var args = m.params && m.params.arguments; adopt(args); hearArgs(args); if (!answered) loading(args); }
    else if (m.method === 'ui/notifications/tool-cancelled') { answered = true; message(t('The operation was canceled before it finished.')); }
    else if (m.method === 'ui/notifications/host-context-changed') applyContext(m.params);
  });
  function applyContext(ctx) {
    if (ctx && (ctx.theme === 'dark' || ctx.theme === 'light')) document.documentElement.setAttribute('data-theme', ctx.theme);
    if (ctx && known(ctx.locale)) hostLang = known(ctx.locale);
    applyLang();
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
  var photos = new Map(${JSON.stringify(previews)});
  function viewData(result) {
    var d = result && result.structuredContent;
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

  function setNotice(text, kind, working) {
    if (!noticeEl) return;
    noticeEl.className = 'note ' + (kind || 'muted');
    noticeEl.textContent = text;
    // While the shop is working, three dots say the request was received and an answer is coming, as the web agent does.
    if (working) {
      var dots = el('span', 'working');
      dots.setAttribute('aria-hidden', 'true');
      add(dots, el('i'), el('i'), el('i'));
      noticeEl.appendChild(dots);
    }
  }
  function done() { S.busy = false; app.classList.remove('busy'); }
  // Runs one action. fn is null when it cannot run directly; fallbackText is the request typed on the shopper's behalf.
  function act(label, fn, fallbackText, mutating) {
    if (S.busy) return;
    if (!fn || host.tools === 'no') { ask(fallbackText); return; }
    S.busy = true; S.note = null; app.classList.add('busy'); setNotice(label, 'muted', true); schedule();
    fn().then(function (data) {
      // S.note: what a multi-step action (Buy now) wants said on its result screen, such as a rejected discount code.
      var note = S.note; S.note = null;
      done(); host.tools = 'yes';
      if (mutating && data.kind === 'status' && data.error === 'revision_conflict' && S.session) { reload(); return; }
      applyState(data); render(data, note); shareContext(data);
    }).catch(function (e) {
      done(); S.note = null;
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
      done(); applyState(d); render(d, { text: t('The cart just changed, so it was reloaded. Try the action again.'), kind: 'muted' }); shareContext(d);
    }).catch(function () { done(); render({ v: 1, kind: 'status', state: 'failed_confirmed', error: 'revision_conflict' }); });
  }
  // Last resort for hosts that cannot proxy tool calls: a message typed for the shopper, else text to copy.
  function ask(text) {
    setNotice(t('Sending the request to Claude...'), 'muted');
    if (lang() === 'vi') text += ' Reply in Vietnamese.';
    events.prompt(text).then(function () {
      setNotice(t('This host does not let the view act directly, so Claude was asked to do it. The result will appear in the chat.'), 'muted');
      schedule();
    }).catch(function () {
      setNotice(t('This view could not send the request to Claude. Copy the text below and send it in the chat.'), 'muted');
      var area = el('textarea'); area.readOnly = true; area.rows = 3; area.value = text;
      area.addEventListener('focus', function () { area.select(); });
      if (noticeEl) add(noticeEl, area);
      schedule();
    });
  }
  function applyState(data) {
    if (data.kind === 'cart') { S.cart = data.cart && data.cart.status === 'active' ? data.cart : null; if (S.cart) S.lastCart = S.cart; S.op = null; }
    // The checked-out lines moved on to checkout (lines of other sellers, if any, stay in the open cart: "Back to cart" reads it).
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
    var parts = ['The ShowMeOut view just acted directly with the retailer, without a chat message.'];
    if (S.own && S.session) parts.push('shoppingSession (the shopping session; keep it private and pass it to every shopping tool): ' + S.session + '.');
    if (data.kind === 'cart' && data.cart) {
      var c = data.cart;
      parts.push('Cart ' + c.id + ' (' + (CART_STATUS[c.status] || c.status) + ', revision ' + c.revision + '), total ' + vnd(c.total) + ': ' +
        (c.items.length ? c.items.map(function (l) { return l.quantity + ' × ' + l.title; }).join('; ') : 'empty') + '.');
    } else if (data.kind === 'checkout' && data.checkout) {
      parts.push('Checkout ' + data.checkout.id + ' (' + (stageOf(data) ? stageOf(data).about[0] : CHECKOUT_STATUS[data.checkout.status] || data.checkout.status) + ').');
    } else return;
    request('ui/update-model-context', { content: [{ type: 'text', text: parts.join(' ') }] }).catch(function () {});
  }

  function loading(args) {
    var list = args && Array.isArray(args.queries) ? args.queries : [args && args.query];
    var query = list.filter(function (q) { return typeof q === 'string' && q.trim(); }).slice(0, 5)
      .map(function (q) { return q.trim(); }).join('", "').slice(0, 200);
    S.query = query.split('", "').join(', ');
    // A new search starts without the filter of the one before it.
    S.categories = (args && Array.isArray(args.categories) ? args.categories : []).filter(function (c) { return CATEGORY_NAMES.indexOf(c) >= 0; }).slice(0, 6);
    // Claude is running the search: say so with the same three dots the shopper sees when this view searches.
    working(query ? t('Searching for "{q}"', { q: query }) : t('Loading results'));
  }
  function failure(result) {
    stopWatching(); clear(app);
    add(app, el('h1', '', t('Could not complete this')));
    add(app, el('p', 'bad', describeError(firstText(result))));
    add(app, el('p', 'muted', t('Claude received the same error code and can explain the next step.')));
    add(app, shopLink(false));
    schedule();
  }

  function show(result) {
    if (result && result.isError) { failure(result); return; }
    var data = result && result.structuredContent;
    if (!data || data.v !== 1) { message(t('This result has no view yet. See the text above.')); return; }
    // A cached connector can open the shop with a combined session and search result.
    if (data.kind === 'products' && !S.session && firstText(result).startsWith('{')) {
      try { adopt(JSON.parse(firstText(result))); } catch { /* Structured results still render on their own. */ }
    }
    applyState(data);
    render(data);
  }
  function render(data, note) {
    stopWatching(); clear(app);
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
    else add(app, el('p', 'muted', t('This result has no view yet. See the text above.')));
    add(app, noticeEl);
    if (note) setNotice(note.text, note.kind);
    if (data.kind === 'checkout' || data.kind === 'checkouts') watchCheckouts(data);
    schedule();
  }

  // --- screens: one view instance shows one screen at a time (list, product detail, cart, checkout) ---
  function screen(draw) {
    stopWatching(); clear(app); noticeEl = el('div', 'note muted');
    draw();
    add(app, noticeEl); schedule();
  }
  function header(title, opts) {
    var hd = el('div', 'hd');
    if (opts && opts.back) add(hd, button('←', 'icon', opts.back, t('Back')));
    else add(hd, el('span', 'mark', 'SMO'));
    add(hd, el('h1', '', title));
    if (!(opts && opts.nobag)) {
      var n = S.cart && Array.isArray(S.cart.items) ? S.cart.items.reduce(function (sum, l) { return sum + (l.quantity || 0); }, 0) : 0;
      var bag = el('button', 'bag'); bag.setAttribute('aria-label', t('Open cart'));
      var icon = svgNode('svg', { viewBox: '0 0 24 24', width: '20', height: '20', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'aria-hidden': 'true' });
      add(icon, svgNode('path', { d: 'M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z M9 10V7a3 3 0 0 1 6 0v3' }));
      add(bag, icon, n ? el('span', 'count', n) : null);
      bag.addEventListener('click', openCart);
      add(hd, bag);
    }
    add(app, hd);
  }
  // The bag always reads the session's open cart from the retailer, so an older view in the chat never shows a stale cart.
  function openCart() {
    if (S.session) { act(t('Loading cart'), activeCart, 'Show me my current cart. Use the current shopping session.'); return; }
    if (S.cart) render({ v: 1, kind: 'cart', cart: S.cart }); else screen(noCart);
  }
  function backToProducts() { render({ v: 1, kind: 'products', items: S.products, groups: S.groups }); }

  // --- the shop: one search box and the shop's categories, all inside this one view ---
  // The view searches through the same search_products tool Claude uses (a tool_call), so a new search replaces what this view
  // shows instead of adding another card to the chat. "Back to shop" on every screen leads here or to the last results.
  // The shop's own categories. Spelled out because this page is one static string; a test keeps them equal to shopCategoryNames.
  var PLATFORM_POLICY = {"title":"ShowMeOut terms","lead":"What ShowMeOut is responsible for, and what each shop is responsible for.","version":"2026-12-25","sections":[{"title":"What ShowMeOut does","lines":["ShowMeOut is a shopping assistant over the catalogues of shops that join the platform. We show products, keep your basket and hand you to the shop to confirm the order.","We never sell anything ourselves. The sales contract is between you and the shop you buy from."]},{"title":"Orders and payment","lines":["Adding to the basket reserves nothing. You order on ShowMeOut’s order page, which shows the full amount with delivery, after confirming your email with a one-time code.","The shop then confirms or refuses. It can only lower the amount, and has to ask you when it cannot send everything. Until the parcel is sent you can cancel through the link in your email.","You pay the shop in cash on delivery. ShowMeOut takes no payment and never holds your money.","A shop with its own website takes the order there, under its own terms."]},{"title":"Prices and availability","lines":["Prices and stock are snapshots from the shop, refreshed regularly. The shop checks both again before it accepts an order, so the price on its page is the one that counts.","We hide a price once its snapshot is too old: fifteen minutes for a connected shop, seven days for a shop that imports a file."]},{"title":"Delivery, returns and exchanges","lines":["Each shop sets its own delivery fee, delivery time and return window. You see that shop’s terms on its checkout page, and the exact fee before you order.","Ask for a return or an exchange through your order link, or contact the shop that sold the item."]},{"title":"Your data","lines":["Shopping as a guest needs no account. Your conversation and basket live in your browser session and are deleted when it ends.","Recipient details are typed on the checkout page and go to that shop. The assistant never asks for card numbers, passwords or one-time codes.","Your order link opens the order without a password, so do not pass it on. It stops working 30 days after the order ends."]},{"title":"The assistant","lines":["The assistant answers from what the catalogue states. It can be wrong about anything the catalogue does not say, so treat its words as help, not as a promise.","It never buys for you: every change to the basket and every order is a button you press yourself."]},{"title":"Complaints","lines":["About a product or a delivery: send a complaint through your order link. The shop and ShowMeOut both get it. The shop has 48 hours to answer, then ShowMeOut steps in.","About ShowMeOut itself: support@showmeout.example."]}]};
  var PLATFORM_POLICY_VI = ${JSON.stringify(policyVi)};
  var CATEGORY_NAMES = ['tops', 'bottoms', 'dresses', 'socks', 'shoes', 'accessories'];
  var CATEGORY_LABELS = { tops: 'Tops', bottoms: 'Bottoms', dresses: 'Dresses & skirts', socks: 'Socks', shoes: 'Shoes', accessories: 'Accessories' };
  // Words the shopper types are a new search over the whole shop: the category filter of the last search is dropped for them.
  function searchWords(text) {
    if (S.busy) return;
    hear(text, true);
    if (String(text || '').trim()) S.categories = [];
    runSearch(text);
  }
  function runSearch(text) {
    var parts = String(text || '').split(',').map(function (t) { return t.trim().slice(0, 120); }).filter(Boolean).slice(0, 5);
    // With categories chosen, no words are needed: the search browses those categories.
    if (!parts.length && !S.categories.length) { setNotice(t('Type the kind of product you want, for example "tee", or choose a category.'), 'muted'); schedule(); return; }
    S.query = parts.join(', ');
    var chosen = S.categories.slice();
    var inWords = chosen.length ? ' in ' + chosen.map(function (name) { return CATEGORY_LABELS[name] || name; }).join(' and ') : '';
    act(t('Searching'), function () {
      return ensureSession().then(function (session) {
        var args = parts.length > 1 ? { queries: parts } : parts.length ? { query: parts[0] } : {};
        if (chosen.length) args.categories = chosen;
        args.shoppingSession = session;
        return callTool('search_products', args).then(checked).then(viewData);
      });
    }, 'Search the shop for ' + (parts.length ? parts.join(' and ') : 'everything') + inWords + '. Use the current shopping session.');
  }
  function categoryLabel(name) { return t(CATEGORY_LABELS[name] || name); }
  // The one list of categories, the same on every shop screen: under the search box, always open, in cells of one size. Tapping
  // one turns that kind on or off and searches again at once. The filter holds until it is turned off or new words are searched.
  function refilter() { if (S.query || S.categories.length) runSearch(S.query); else shopHome(); }
  function categoryRow() {
    var box = el('div', 'category-box'); var head = el('div', 'category-head');
    add(head, el('span', 'category-title', t('Categories')));
    if (S.categories.length) add(head, button(t('Clear'), 'category-clear', function () { if (S.busy) return; S.categories = []; refilter(); }, t('Clear the category filter')));
    var grid = el('div', 'categories');
    CATEGORY_NAMES.forEach(function (name) {
      var on = S.categories.indexOf(name) >= 0;
      var chip = button(categoryLabel(name), on ? 'chip on' : 'chip', function () {
        if (S.busy) return;
        var at = S.categories.indexOf(name);
        if (at >= 0) S.categories.splice(at, 1); else S.categories.push(name);
        refilter();
      }, on ? t('Stop showing only {c}', { c: categoryLabel(name) }) : t('Show only {c}', { c: categoryLabel(name) }));
      chip.setAttribute('aria-pressed', on ? 'true' : 'false');
      add(grid, chip);
    });
    return add(box, head, grid);
  }
  function searchBox(value) {
    var form = el('div', 'form search');
    var input = el('input'); input.type = 'text'; input.maxLength = 200; input.placeholder = t('Search products, for example tee');
    input.setAttribute('aria-label', t('Search products'));
    if (value) input.value = value;
    input.addEventListener('keydown', function (e) { if (e && e.key === 'Enter') searchWords(input.value); });
    add(form, input, button(t('Search'), '', function () { searchWords(input.value); }));
    return form;
  }
  function shopHome() {
    screen(function () {
      header(t('Shop'));
      add(app, searchBox(''));
      add(app, categoryRow());
      add(app, el('p', 'muted note', t('Search by kind of product. Search several kinds at once with commas, for example "tee, jeans".')));
      add(app, policyLink());
    });
  }
  // ShowMeOut's own terms: part of this page, so opening them reads nothing and cannot fail. A shop's delivery, returns and
  // contact terms are that shop's own and appear on its checkout page, next to the order they cover.
  function policy() { return lang() === 'vi' ? PLATFORM_POLICY_VI : PLATFORM_POLICY; }
  function policyLink() { return button(policy().title, 'ghost policy-link', policyScreen, t('Read the ShowMeOut terms')); }
  function policyScreen() {
    screen(function () {
      header(policy().title, { back: backToShop, nobag: true });
      add(app, el('p', 'muted', policy().lead));
      policy().sections.forEach(function (section) {
        var block = el('div', 'policy-block');
        add(block, el('h2', '', section.title));
        section.lines.forEach(function (line) { add(block, el('p', 'policy-text', line)); });
        add(app, block);
      });
      add(app, el('p', 'muted note', t('ShowMeOut terms of {v}. Each shop sets its own delivery, returns and contact terms; they are on that shop’s checkout page.', { v: PLATFORM_POLICY.version })));
      add(app, shopLink(false));
    });
  }
  // Back to the products this view last showed, else to the shop page; never a request to Claude.
  function backToShop() {
    if (S.products && S.products.length) { backToProducts(); return; }
    shopHome();
  }
  function shopLink(primary) { return button(t('Back to shop'), primary ? 'cta' : 'ghost back', backToShop); }

  // --- pictures: shared catalog JPEG, retailer image, then an illustration drawn from category and colour ---
  var PALETTE = { 'blue': '#2f6fd6', 'navy': '#1f2f5c', 'olive': '#55703a', 'denim blue': '#3d5a80', 'white': '#f4f4f2', 'black': '#26272b',
    'red': '#d23a3a', 'yellow': '#f0c23b', 'grey': '#8a8f98', 'brown': '#8b5a2b', 'beige': '#d8c3a5', 'floral': '#e889b5',
    'cream': '#efe4cc', 'khaki': '#b5a679', 'pink': '#f0a6c1', 'green': '#3f8f5a', 'burgundy': '#7d2338', 'tan': '#c49a6c', 'silver': '#c3c7cc' };
  var SHAPES = {
    tops: 'M70 52 L100 40 Q120 56 140 40 L170 52 L196 92 L170 106 L164 96 L164 200 L76 200 L76 96 L70 106 L44 92 Z',
    bottoms: 'M78 40 L162 40 L170 204 L132 204 L120 100 L108 204 L70 204 Z',
    dresses: 'M92 44 L148 44 L156 84 L190 200 L50 200 L84 84 Z',
    socks: 'M96 36 L136 36 L136 140 Q136 156 152 166 L176 180 Q192 196 172 206 L104 206 Q92 206 92 192 L96 140 Z',
    shoes: 'M36 156 Q40 120 72 114 L108 96 Q126 90 134 106 L148 128 Q188 132 204 152 L206 180 L36 180 Z',
    accessories: 'M64 92 L176 92 L184 204 L56 204 Z M92 92 Q92 52 120 52 Q148 52 148 92 L138 92 Q138 64 120 64 Q102 64 102 92 Z'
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
  function loadPhoto(wrap, it) {
    var img = el('img'); img.alt = '';
    function retailerImage() {
      if (typeof it.imageUrl !== 'string' || !/^https:\/\//.test(it.imageUrl)) return;
      img.addEventListener('error', function () { if (img.parentNode) img.parentNode.removeChild(img); }, { once: true });
      img.src = it.imageUrl;
      add(wrap, img);
    }
    var preview = photos.get(it.photo);
    if (!preview) return retailerImage();
    img.addEventListener('error', function () {
      if (img.parentNode) img.parentNode.removeChild(img);
      retailerImage();
    }, { once: true });
    img.src = 'data:image/webp;base64,' + preview;
    add(wrap, img);
  }
  function art(it, cls) {
    var wrap = el('span', 'pic ' + (cls || ''));
    var color = opt(it, 'color');
    var fill = (color && PALETTE[color.toLowerCase()]) || '#9aa4af';
    var shape = Object.prototype.hasOwnProperty.call(SHAPES, it.category) ? SHAPES[it.category] : SHAPES.accessories;
    var svg = svgNode('svg', { viewBox: '24 24 192 192', 'aria-hidden': 'true', focusable: 'false' });
    add(svg, svgNode('rect', { x: '0', y: '0', width: '240', height: '260' }),
      svgNode('path', { d: shape, fill: fill, stroke: '#4b5563', 'stroke-width': '3', 'stroke-linejoin': 'round' }));
    add(wrap, svg);
    loadPhoto(wrap, it);
    return wrap;
  }

  // --- adding to the retailer cart right from the product screens ---
  function addToCart(chosen) {
    var fallback = 'Add to my existing cart (do not create a new cart if one exists): ' +
      chosen.map(function (c) { return c.qty + ' × ' + c.title + ' (variantId: ' + c.id + ')'; }).join('; ') + '. Use the current shopping session.';
    act(t('Adding to cart'), function () { return addLines(chosen, 2); }, fallback, true);
  }
  // "Buy now": add, apply the typed discount code (if any) with set_vouchers as the cart screen does, then create the checkout of the
  // chosen offer's seller (the bill is split per seller; other sellers' lines stay in the cart). Each step uses the revision the
  // previous one returned. A code the retailer rejects stops before checkout: the cart shows the feedback and the shopper decides.
  function buyNow(chosen, typed) {
    var fallback = 'Add to my existing cart: ' +
      chosen.map(function (c) { return c.qty + ' × ' + c.title + ' (variantId: ' + c.id + ')'; }).join('; ') +
      (typed ? ', apply discount code ' + typed + ' to the cart (set_vouchers, keeping codes already applied); if the retailer rejects it, show me the cart and stop' : '') +
      ', then create a separate checkout for that item\'s seller. Use the current shopping session.';
    var prior = [];
    act(t('Preparing checkout'), function () {
      return addLines(chosen, 2, function (open) {
        prior = (open && Array.isArray(open.vouchers) ? open.vouchers : []).filter(function (v) { return v.status === 'accepted'; }).map(function (v) { return v.code; });
      }).then(function (d) {
        if (d.kind !== 'cart' || !d.cart) return d;
        applyState(d);
        if (!typed && !prior.length) return d;
        // Accepted codes the cart had before the add, plus the typed one: never just the typed one, which would drop the others.
        var codes = prior.slice();
        if (typed && codes.map(upper).indexOf(upper(typed)) < 0) codes.push(typed);
        return mutate({ type: 'set_vouchers', cartId: d.cart.id, expectedRevision: d.cart.revision, codes: codes.slice(0, 10) }).then(function (v) {
          if (v.kind !== 'cart' || !v.cart) return v;
          applyState(v);
          var mine = typed ? (v.cart.vouchers || []).filter(function (x) { return upper(x.code) === upper(typed); })[0] : null;
          if (typed && (!mine || mine.status !== 'accepted'))
            S.note = { text: t('The shop did not accept the code {code}, so no checkout was made. Your item is in the cart: try another code or check out.', { code: typed }), kind: 'bad' };
          return v;
        });
      }).then(function (d) {
        if (d.kind !== 'cart' || !d.cart || S.note) return d;
        var intent = { type: 'create_checkout', cartId: d.cart.id, expectedRevision: d.cart.revision };
        var shops = groupBySeller(d.cart.items || []);
        var line = (d.cart.items || []).filter(function (l) { return l.catalogId === chosen[0].id; })[0];
        if (shops.length > 1 && line && line.seller && typeof line.seller.id === 'string') intent.sellerId = line.seller.id;
        return mutate(intent);
      });
    }, fallback, true);
  }
  function upper(code) { return String(code).toUpperCase(); }
  // Retailer answers that mean the open cart changed between reading it and adding: read it again and add once more.
  var RETRY = { revision_conflict: true, active_cart_exists: true };
  // One session, one cart: read the open cart first, merge into it with replace_cart, or create_cart when there is none.
  // A retried add is a new operation, but only after the retailer confirmed the previous one failed, so nothing is sent twice.
  // seen (optional) gets the open cart as it was before the add, e.g. so Buy now can keep its accepted codes.
  function addLines(chosen, retries, seen) {
    return ensureSession().then(activeCart).then(function (d) {
      var open = d.kind === 'cart' && d.cart && d.cart.status === 'active' ? d.cart : null;
      if (seen) seen(open);
      var intent;
      if (open) {
        var merged = mergeLines(open.items, chosen);
        if (!merged) { var e = new Error('needs_chat'); e.chat = true; throw e; }
        intent = { type: 'replace_cart', cartId: open.id, expectedRevision: open.revision, items: merged };
      } else {
        intent = { type: 'create_cart', items: chosen.map(function (c) { return { variantId: c.id, quantity: c.qty }; }) };
      }
      return mutate(intent).then(function (data) {
        return retries > 0 && data.kind === 'status' && RETRY[data.error] === true ? addLines(chosen, retries - 1, seen) : data;
      }, function (e) {
        if (retries > 0 && e && e.tool && RETRY[e.code] === true) return addLines(chosen, retries - 1, seen);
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
  function canSell(it) { return !!it && !it.saleBlocked && it.availability === 'in_stock' && it.snapshotFresh === true && typeof it.priceMinor === 'number'; }
  // A price that is not current is never shown. The shopper reads it on the shop's own page instead.
  function atShop() { return t('See the price at the shop'); }
  function shopUrl(it) { var url = it && (it.buyAtShop === true ? it.shopPage : it.retailerUrl); return typeof url === 'string' && /^https:\/\//.test(url) ? url : null; }
  function priceAtShop(it) { return !!it && it.snapshotFresh === false && !!shopUrl(it); }
  function shopPriceButton(it, cls, name) {
    var b = button(atShop(), cls, function () { openLink(shopUrl(it)); }, atShop() + ': ' + name);
    b.addEventListener('keydown', function (e) { if (e && e.stopPropagation) e.stopPropagation(); });
    b.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); });
    return b;
  }
  // A shop that sells on its own website: its offers never go in the cart, and the link leads to that exact product there.
  function productName(it) { return typeof it.productTitle === 'string' ? it.productTitle : typeof it.title === 'string' ? it.title : ''; }
  function shortDate(days) { return new Date(Date.now() + days * 86400000).toLocaleDateString(region(), { day: 'numeric', month: 'short' }); }
  function window_(minDays, maxDays) { return minDays === maxDays ? shortDate(minDays) : shortDate(minDays) + ' – ' + shortDate(maxDays); }
  function delivery(d) {
    if (!d || typeof d.minDays !== 'number' || typeof d.maxDays !== 'number') return '';
    var fee = typeof d.feeMinor !== 'number' ? t('Delivery fee not confirmed') : d.feeMinor === 0 ? t('Free delivery') : t('Delivery {fee}', { fee: vnd(d.feeMinor) });
    return t('{fee} · estimated {days}', { fee: fee, days: window_(d.minDays, d.maxDays) });
  }
  function sellerLine(rows) {
    var names = [];
    rows.forEach(function (r) { if (r.seller && typeof r.seller.name === 'string' && names.indexOf(r.seller.name) < 0) names.push(r.seller.name); });
    if (!names.length) return '';
    return names.length > 1 ? t('{name} + {n} other sellers', { name: names[0], n: names.length - 1 }) : names[0];
  }
  function initial(text) { return String(text || '?').trim().charAt(0).toUpperCase() || '?'; }
  function optionText(l) {
    var parts = [];
    var color = opt(l, 'color'); var size = opt(l, 'size');
    if (color) parts.push(colorName(color));
    if (size) parts.push(t('Size {s}', { s: size }));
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
    header(single ? t('Product details') : total ? t('Search results ({n})', { n: total }) : t('Shop'));
    add(app, searchBox(S.query));
    add(app, categoryRow());
    if (!items.length) {
      // A category filter left on from an earlier search is the usual reason a real product seems to be missing, so the empty
      // page says which kinds it was limited to and offers to look through the whole shop.
      var limited = S.categories.length ? t(' in {c}', { c: S.categories.map(categoryLabel).join(t(' and ')) }) : '';
      add(app, el('p', 'note', t('No matching products') + (S.query ? t(' for "{q}"', { q: S.query }) : '') + limited + '.'));
      if (limited) {
        add(app, el('p', 'muted', t('The search was limited to those categories. The shop may still carry it under another kind.')));
        add(app, button(t('Search all categories'), 'cta', function () { S.categories = []; runSearch(S.query); }, t('Search every category')));
      } else {
        // These words match nothing in the whole shop, so a category tapped next is browsed without them.
        S.query = '';
        add(app, el('p', 'muted', t('The shop does not carry this. Try another kind, or choose a category above.')));
      }
      add(app, policyLink());
      return;
    }
    sections.forEach(function (section) {
      if (section.title !== null) add(app, el('h2', '', t('Results for "{q}" ({n})', { q: section.title, n: section.cards.length })));
      if (!section.cards.length) { add(app, el('p', 'muted', t('No matching products.'))); return; }
      var rail = el('div', 'product-rail');
      rail.setAttribute('role', 'region'); rail.setAttribute('aria-label', section.title || t('Products')); rail.setAttribute('tabindex', '0');
      section.cards.forEach(function (group) { add(rail, listCard(group)); });
      add(app, rail);
    });
    add(app, el('p', 'muted note', t('Prices, stock and delivery are a snapshot with an expiry; sellers and delivery fees are synthetic data. The retailer checks again when you add to the cart and when you confirm.')));
    add(app, policyLink());
  }
  function ratingLabel(offer) {
    var rating = offer.rating;
    if (!rating || typeof rating.score !== 'number' || !Number.isInteger(rating.count)) return null;
    return el('small', 'card-rating', '★ ' + rating.score.toFixed(1) + ' · ' + t('{n} reviews', { n: rating.count.toLocaleString(region()) }));
  }
  // Prefer the first available offer at the lowest current price, keeping all its display facts together.
  function featuredOffer(rows) {
    var best = null;
    rows.forEach(function (r) { if (canSell(r) && (!best || r.priceMinor < best.priceMinor)) best = r; });
    return best || rows.find(priceAtShop) || rows[0];
  }
  function listCard(group) {
    var rows = group.rows;
    var offer = featuredOffer(rows);
    var ready = canSell(offer);
    var name = productName(offer);
    var node = button('', 'product-card', function () { screen(function () { detail(group, true); }); });
    var meta = el('span', 'card-copy');
    add(node, art(offer, offer.studio ? 'card-photo studio' : 'card-photo'), meta);
    var subtitle = el('small');
    var color = opt(offer, 'color');
    if (!ready) subtitle.textContent = t('Not confirmed');
    else if (color) {
      var count = distinct(rows, 'color').length;
      add(subtitle, swatch(color), el('span', '', colorName(color) + (count > 1 ? ' +' + (count - 1) : '')));
    }
    var from = rows.some(function (r) { return canSell(r) && r.priceMinor !== offer.priceMinor; }) ? t('From ') : '';
    var price = ready ? from + vnd(offer.priceMinor) : priceAtShop(offer) ? atShop() : t('No price yet');
    var seller = sellerLine([offer].concat(rows));
    add(meta, el('strong', '', name), subtitle, el('span', 'card-price', price),
      seller ? el('small', '', seller) : null, ratingLabel(offer));
    return node;
  }

  // --- picture viewer: the same picture, large, inside this iframe (no new window, no network); Esc, the scrim or Close closes it ---
  function lightbox(it, name) {
    var box = el('div', 'lightbox'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', t('Product picture - {name}', { name: name }));
    var shut = button(t('Close'), 'ghost close', function () { events.notification('zoom', { open: false }); }, t('Close picture'));
    add(box, art(it, 'zoom'), el('div', 'cap', name + (opt(it, 'color') ? ' - ' + colorName(opt(it, 'color')) : '')), shut);
    box.addEventListener('click', function (e) { if (e && e.target === box) events.notification('zoom', { open: false }); });
    box.addEventListener('keydown', function (e) {
      if (!e) return;
      if (e.key === 'Escape') events.notification('zoom', { open: false });
      else if (e.key === 'Tab') { if (e.preventDefault) e.preventDefault(); if (shut.focus) shut.focus(); }
    });
    if (shut.focus) setTimeout(function () { shut.focus(); }, 0);
    return box;
  }

  // --- product detail, in two steps like a marketplace: first the shops that sell the product, then the chosen shop's own colours and sizes ---
  // Every shop is listed, a few per page with page buttons; none is dropped or hidden behind another. A product with one shop (or offers that name no seller) starts at the options.
  var SHOPS_PER_PAGE = 5;
  function shopsOf(rows) {
    var shops = []; var keys = [];
    for (var i = 0; i < rows.length; i++) {
      var s = rows[i].seller;
      if (!s || typeof s.id !== 'string') return [];
      var at = keys.indexOf(s.id);
      if (at < 0) { at = keys.length; keys.push(s.id); shops.push({ key: s.id, name: typeof s.name === 'string' && s.name ? s.name : s.id, rows: [] }); }
      shops[at].rows.push(rows[i]);
    }
    return shops;
  }
  // Page buttons for a long list: the first, the last and the neighbours of the current page, with a gap marker between.
  function pageButtons(pages, page) {
    var out = []; var last = -1;
    for (var p = 0; p < pages; p++) {
      if (pages > 7 && p !== 0 && p !== pages - 1 && Math.abs(p - page) > 1) continue;
      if (last >= 0 && p - last > 1) out.push(null);
      out.push(p); last = p;
    }
    return out;
  }
  function plural(n, word) { return t('{n} ' + word + (n === 1 ? '' : 's'), { n: n }); }
  function shopOptions(rows) {
    var parts = [];
    var colors = distinct(rows, 'color'); var sizes = distinct(rows, 'size');
    if (colors.length) parts.push(plural(colors.length, 'colour'));
    if (sizes.length) parts.push(plural(sizes.length, 'size'));
    return parts.join(' · ');
  }
  function detail(group, canGoBack) {
    var all = group.rows; var first = featuredOffer(all); var name = productName(first);
    var shops = shopsOf(all); var multi = shops.length > 1;
    var state = { shop: null, page: 0, size: null, color: null, offer: null, qty: 1, zoom: false, refocus: false, code: '' };
    var hasBack = !!(canGoBack || (S.products && S.products.length > 1));
    function pool() { return state.shop === null ? all : all.filter(function (r) { return r.seller && r.seller.id === state.shop; }); }
    function startOn(row) { state.size = opt(row, 'size'); state.color = opt(row, 'color'); state.offer = row; }
    function chooseShop(key) { state.shop = key; state.qty = 1; startOn(featuredOffer(pool())); }
    if (shops.length === 1) chooseShop(shops[0].key);
    else startOn(first);
    function back() {
      if (multi && state.shop !== null) { events.notification('shops', {}); return; }
      if (hasBack) backToProducts(); else backToShop();
    }
    header(name, { back: hasBack || multi ? back : null });
    var body = el('div', 'detail'); add(app, body);
    function matching() {
      return pool().filter(function (r) { return (!state.size || opt(r, 'size') === state.size) && (!state.color || opt(r, 'color') === state.color); });
    }
    local.pick = function (d) { pick(d.key, d.value); };
    local.offer = function (d) { state.offer = d.offer; draw(); };
    local.quantity = function (d) { state.qty = Math.max(1, Math.min(20, state.qty + d.by)); draw(); };
    local.zoom = function (d) { state.zoom = !!d.open; draw(); if (!state.zoom && opener && opener.focus) opener.focus(); };
    local.shop = function (d) {
      var shop = shops.filter(function (x) { return x.key === d.key; })[0];
      if (!shop || !shop.rows.some(canSell)) return;
      chooseShop(shop.key); state.zoom = false; state.refocus = true; draw();
    };
    local.shops = function () { if (!multi) return; state.shop = null; state.offer = null; state.zoom = false; state.refocus = true; draw(); };
    local.page = function (d) {
      var pages = Math.max(1, Math.ceil(shops.length / SHOPS_PER_PAGE));
      var to = Math.floor(Number(d.page));
      if (!(to >= 0 && to < pages)) return;
      state.page = to; state.refocus = true; draw();
    };
    function pick(key, value) {
      state[key] = value; state.offer = null;
      if (!matching().length) {
        var r = pool().filter(function (x) { return opt(x, key) === value; })[0];
        if (r) { state.size = opt(r, 'size'); state.color = opt(r, 'color'); }
      }
      draw();
    }
    var opener = null; var focusTarget = null;
    function collapse() {
      collapsePicker = null;
      state.zoom = false;
      clear(body);
      add(body, button(t('Resume selection'), 'ghost back', function () {
        state.refocus = true;
        draw();
      }));
      schedule();
    }
    function draw() {
      collapsePicker = collapse;
      clear(body); focusTarget = null;
      if (multi && state.shop === null) drawShops(); else drawOptions();
      if (state.refocus && focusTarget && focusTarget.focus) focusTarget.focus();
      state.refocus = false;
      schedule();
    }

    // Step 1: the shops that sell this product.
    function drawShops() {
      var pages = Math.max(1, Math.ceil(shops.length / SHOPS_PER_PAGE));
      if (state.page > pages - 1) state.page = pages - 1;
      var from = state.page * SHOPS_PER_PAGE; var shown = shops.slice(from, from + SHOPS_PER_PAGE);
      var head = el('div', 'shophead'); var mid = el('div', 'shop-info');
      add(mid, el('div', 'title', t('Choose a shop')), el('div', 'muted', t('{shops} sell this', { shops: plural(shops.length, 'shop') }) + (canSell(first) ? t(' · from {price}', { price: vnd(first.priceMinor) }) : '')));
      add(head, art(first, 'thumb'), mid); add(body, head);
      var list = el('div', 'sellers'); list.setAttribute('role', 'list'); list.setAttribute('aria-label', t('Shops selling {name}', { name: name }));
      shown.forEach(function (shop) {
        var cheapest = featuredOffer(shop.rows);
        var ok = canSell(cheapest);
        var ranged = shop.rows.some(function (r) { return canSell(r) && r.priceMinor !== cheapest.priceMinor; });
        var options = shopOptions(shop.rows);
        var elsewhere = priceAtShop(cheapest) ? cheapest : null;
        var price = ok ? (ranged ? t('From ') : '') + vnd(cheapest.priceMinor) : elsewhere ? '' : t('Not available');
        var line = el('div', 'seller shop shop-row' + (ok || elsewhere ? '' : ' off'));
        line.setAttribute('role', 'listitem');
        var act_ = el('div', 'shop-info');
        add(act_, el('div', 'shopname', shop.name), ratingLabel(cheapest), el('div', 'muted', delivery(cheapest.delivery) || (ok || elsewhere ? '' : t('Not available'))));
        if (options) add(act_, el('div', 'muted', options));
        add(line, el('div', 'shop-avatar', initial(shop.name)), act_, elsewhere ? shopPriceButton(elsewhere, 'ghost mini', shop.name) : el('div', 'shop-price', price));
        var text = shop.name + ', ' + (elsewhere ? atShop() : price) + (cheapest.delivery ? ', ' + delivery(cheapest.delivery) : '') + (options ? ', ' + options : '');
        if (ok) {
          // The whole row opens the shop; a real button inside it keeps the keyboard and screen reader path simple.
          var open = el('button', 'ghost mini'); open.textContent = t('Choose'); open.setAttribute('aria-label', t('Choose shop {name}', { name: shop.name }) + ' - ' + text);
          open.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); events.notification('shop', { key: shop.key }); });
          add(line, open);
          line.addEventListener('click', function () { events.notification('shop', { key: shop.key }); });
        } else {
          line.setAttribute('aria-label', text);
          if (!elsewhere) line.setAttribute('aria-disabled', 'true');
        }
        add(list, line);
      });
      add(body, list);
      if (shops.length > SHOPS_PER_PAGE) {
        add(body, el('p', 'muted range', t('Shops {a}–{b} of {n}', { a: from + 1, b: from + shown.length, n: shops.length })));
        var nav = el('nav', 'pager'); nav.setAttribute('aria-label', t('Shop pages'));
        var prev = button('‹', 'ghost mini', function () { events.notification('page', { page: state.page - 1 }); }, t('Previous page'));
        prev.disabled = state.page <= 0; add(nav, prev);
        pageButtons(pages, state.page).forEach(function (p) {
          if (p === null) { add(nav, el('span', 'gap', '…')); return; }
          var current = p === state.page;
          var b = button(String(p + 1), 'ghost mini num' + (current ? ' on' : ''), function () { events.notification('page', { page: p }); }, t('Page {p} of {n}', { p: p + 1, n: pages }));
          if (current) { b.setAttribute('aria-current', 'page'); focusTarget = b; }
          add(nav, b);
        });
        var next = button('›', 'ghost mini', function () { events.notification('page', { page: state.page + 1 }); }, t('Next page'));
        next.disabled = state.page >= pages - 1; add(nav, next);
        add(body, nav);
      }
      add(body, el('p', 'muted note', t('All shops that carry this product are listed. Pick a shop to choose its colour and size.')));
      add(body, shopLink(false));
    }

    // Step 2 (or the only step): the colours, sizes and offers of the chosen shop.
    function drawOptions() {
      var rows = pool(); var sizes = distinct(rows, 'size'); var colors = distinct(rows, 'color');
      var list = matching();
      if (!state.offer || list.indexOf(state.offer) < 0) state.offer = featuredOffer(list) || null;
      var it = state.offer || rows[0] || first;
      var ready = canSell(state.offer);
      var zoomBtn = opener = el('button', 'zoombtn'); zoomBtn.setAttribute('aria-label', t('View large picture - {name}', { name: name }));
      add(zoomBtn, art(it, 'hero'), el('span', 'zoomhint', t('Zoom')));
      zoomBtn.addEventListener('click', function () { events.notification('zoom', { open: true }); });
      var options = el('div', 'detail-options');
      add(body, add(el('div', 'detail-layout'), zoomBtn, options));
      if (state.shop === null) {
        var who = sellerLine(all);
        if (who) add(options, el('div', 'muted', who));
      }
      add(options, priceAtShop(it) ? shopPriceButton(it, 'ghost', name) : el('div', 'big-price', it && canSell(it) ? vnd(it.priceMinor) : t('No price yet')));
      add(options, el('div', 'muted', ready ? t('In stock') : t('Availability not confirmed')));
      if (sizes.length) {
        add(options, el('div', 'label', t('Size')));
        var sz = el('div', 'sizes');
        sizes.forEach(function (s) {
          var chip = button(s, 'chip' + (state.size === s ? ' on' : ''), function () { events.notification('pick', { key: 'size', value: s }); }, t('Size {s}', { s: s }) + ' - ' + name);
          chip.setAttribute('aria-pressed', state.size === s ? 'true' : 'false');
          add(sz, chip);
        });
        add(options, sz);
      }
      if (colors.length) {
        var thumbs = el('div', 'thumbs');
        colors.forEach(function (c) {
          var sample = rows.filter(function (r) { return opt(r, 'color') === c; })[0];
          var tb = el('button', 'thumbbtn' + (state.color === c ? ' on' : ''));
          tb.setAttribute('aria-label', t('Colour {c}', { c: colorName(c) })); tb.setAttribute('aria-pressed', state.color === c ? 'true' : 'false');
          add(tb, art(sample, 'thumb'), el('span', '', colorName(c)));
          tb.addEventListener('click', function () { events.notification('pick', { key: 'color', value: c }); });
          add(thumbs, tb);
        });
        add(options, el('div', 'label', t('Colour')), thumbs);
      }
      if (state.shop !== null) {
        var shop = shops.filter(function (x) { return x.key === state.shop; })[0];
        var bar = el('div', 'shopbar shop-row on'); var barMid = el('div', 'shop-info');
        var title = el('div', 'title', shop.name); title.setAttribute('tabindex', '-1'); focusTarget = title;
        add(barMid, title, ratingLabel(it), el('div', 'muted', delivery(it && it.delivery) || ''));
        add(bar, el('div', 'shop-avatar', initial(shop.name)), barMid);
        if (multi) add(bar, button(t('Change shop'), 'ghost mini', function () { events.notification('shops', {}); }, t('Change shop') + ' - ' + name));
        add(options, bar);
      }
      if (state.shop === null && list.length) {
        add(options, el('div', 'label', list.some(function (o) { return o.seller; }) ? t('Seller (synthetic)') : t('Version')));
        var sellers = el('div', 'sellers');
        list.forEach(function (o) {
          var ok = canSell(o);
          var text = (o.seller ? o.seller.name : String(o.title || '')) + ', ' + (priceAtShop(o) ? atShop() : vnd(o.priceMinor)) + (o.delivery ? ', ' + delivery(o.delivery) : '') + (ok ? '' : ', ' + t('not available'));
          var line = el('div', 'seller shop-row' + (o === it ? ' on' : '') + (ok ? '' : ' off'));
          line.setAttribute('role', 'radio'); line.setAttribute('aria-checked', o === it ? 'true' : 'false'); line.setAttribute('aria-label', text);
          line.setAttribute('tabindex', ok ? '0' : '-1');
          var mid = el('div', 'shop-info'); add(mid, el('div', 'shopname', o.seller ? o.seller.name : String(o.title || '')), ratingLabel(o), el('div', 'muted', delivery(o.delivery) || (ok ? '' : t('Not available'))));
          add(line, el('div', 'shop-avatar', initial(o.seller ? o.seller.name : o.title)), mid, el('div', 'shop-price', priceAtShop(o) ? atShop() : vnd(o.priceMinor)));
          function choose() { if (ok) events.notification('offer', { offer: o }); }
          line.addEventListener('click', choose);
          line.addEventListener('keydown', function (e) { if (e && (e.key === 'Enter' || e.key === ' ')) choose(); });
          add(sellers, line);
        });
        add(options, sellers);
      } else if (state.shop !== null && it && !canSell(it)) {
        add(options, el('p', 'muted note', it.saleBlocked === 'checkout_not_ready' ? t('This shop takes no orders at the moment.') : priceAtShop(it) ? t('ShowMeOut has no current price or stock for this from {shop}. The shop\'s page shows them.', { shop: shop.name }) :
          t('This colour and size is not available from {shop} right now. Try another one.', { shop: shop.name })));
      }
      if (it && it.buyAtShop === true) {
        var shopName = it.seller && it.seller.name ? it.seller.name : t('the retailer');
        var picked = optionText(it);
        if (shopUrl(it)) {
          add(body, add(el('div', 'detail-actions'), button(t('Go to the shop\'s page'), 'add-button', function () { openLink(shopUrl(it)); }, t('Go to the shop\'s page') + ' - ' + name)));
          add(body, el('p', 'muted note', t('You order on the page of {shop}.', { shop: shopName }) + (picked ? ' ' + t('Check {options} there before you order.', { options: picked }) : '')));
        } else add(body, el('p', 'muted note', t(it.saleBlocked === 'website_unverified' ? 'This item is sold on the website of {shop}, which ShowMeOut has not verified yet.' : 'This item is sold on the website of {shop}, but the shop gave no valid link to it.', { shop: shopName })));
        add(body, shopLink(false));
        if (state.zoom) add(body, lightbox(it, name));
        return;
      }
      var dock = el('div', 'detail-actions');
      var less = button('−', 'ghost mini', function () { events.notification('quantity', { by: -1 }); }, t('One less'));
      var more = button('+', 'ghost mini', function () { events.notification('quantity', { by: 1 }); }, t('One more'));
      less.disabled = !ready || state.qty <= 1; more.disabled = !ready || state.qty >= 20;
      add(dock, add(el('div', 'stepper'), less, el('span', 'qty', state.qty), more));
      var chosen = function () { return [{ id: state.offer.id, title: state.offer.title, qty: state.qty }]; };
      var addBtn = button(t('Add to cart'), 'add-button', function () { if (ready) addToCart(chosen()); });
      addBtn.disabled = !ready; add(dock, addBtn);
      add(body, dock);
      // Buy now skips the cart screen, so its discount code is typed here; the value lives in state because draw() runs again on every pick.
      var code = el('input'); code.type = 'text'; code.maxLength = 40; code.value = state.code;
      code.setAttribute('aria-label', t('Discount code for Buy now')); code.placeholder = t('Discount code (optional)');
      code.addEventListener('input', function () { state.code = String(code.value || ''); });
      add(body, add(el('div', 'form'), code));
      var buy = button(t('Buy now'), 'cta ghost', function () { if (ready) buyNow(chosen(), String(code.value || '').trim().slice(0, 40)); });
      buy.disabled = !ready; add(body, buy);
      add(body, el('p', 'muted note', t('Buy now adds this offer to your cart, applies your discount code if you typed one, and checks out its seller, together with that seller\'s items already in the cart. Other sellers stay in the cart. If the shop does not accept the code, you see the cart first and no checkout is made.')));
      add(body, shopLink(false));
      if (state.zoom) add(body, lightbox(it, name));
    }
    draw();
  }
  function noCart() {
    header(t('Cart'), { nobag: true, back: S.products && S.products.length ? backToProducts : null });
    add(app, el('p', '', t('This shopping session has no open cart yet.')));
    pendingCheckouts();
    add(app, shopLink(false));
  }
  // Checkouts of the split bill still waiting for the shopper: each one opens its own seller's retailer page.
  function openLink(url) {
    request('ui/open-link', { url: url }).catch(function () {
      setNotice(t('Claude could not open the link. Copy the address below into your browser.'), 'muted');
      var input = el('input'); input.readOnly = true; input.value = url;
      input.addEventListener('focus', function () { input.select(); });
      if (noticeEl) add(noticeEl, input);
      schedule();
    });
  }
  // A checkout the buyer has not confirmed yet is read again from the retailer every few seconds while its screen is shown, so the
  // screen turns into "Order placed" by itself once the buyer has confirmed on the retailer page; no button needs pressing. It stops
  // when another screen is drawn and after WATCH_LIMIT reads (the check button stays); a tick while the page is hidden or busy reads nothing.
  var WATCH_MS = 4000, WATCH_LIMIT = 225;
  var watching = null;
  function stopWatching() { if (watching) { clearTimeout(watching.timer); watching = null; } }
  function readCheckouts(ids) {
    return Promise.all(ids.map(function (id) {
      return read('get_checkout', id)().then(function (d) { return d.kind === 'checkout' && d.checkout ? d : null; }, function () { return null; });
    }));
  }
  function watchCheckouts(data) {
    if (!S.session || host.tools === 'no') return;
    var split = Array.isArray(data.checkouts) && data.checkouts.length > 1;
    var shown = split ? data.checkouts : data.checkout ? [data] : [];
    var waiting = shown.filter(function (d) { return d.checkout && d.checkout.status === 'requires_buyer'; });
    if (!waiting.length) return;
    var me = watching = { reads: 0, timer: 0 };
    function later() { me.timer = setTimeout(poll, WATCH_MS); }
    function poll() {
      if (watching !== me) return;
      if (S.busy || document.hidden) { later(); return; }
      if (++me.reads > WATCH_LIMIT) { stopWatching(); return; }
      readCheckouts(waiting.map(function (d) { return d.checkout.id; })).then(function (results) {
        if (watching !== me) return;
        var placed = {}; var changed = false;
        results.forEach(function (r) { if (r && r.checkout.status !== 'requires_buyer') { placed[r.checkout.id] = r; changed = true; } });
        if (!changed) { later(); return; }
        var next = split
          ? { v: 1, kind: 'checkouts', checkouts: data.checkouts.map(function (d) {
              var r = placed[d.checkout.id];
              return r ? { checkout: r.checkout, cart: r.cart || d.cart, order: r.order } : d;
            }), error: data.error }
          : placed[data.checkout.id];
        applyState(next); render(next); shareContext(next);
      });
    }
    later();
  }
  function awaitingCheckouts() {
    return Object.keys(S.checkouts).map(function (id) { return S.checkouts[id]; }).filter(function (c) {
      return c.status === 'requires_buyer' && typeof c.continueUrl === 'string' && /^https:\/\//.test(c.continueUrl) &&
        !(c.expiresAt && new Date(c.expiresAt).getTime() <= Date.now());
    });
  }
  // The statuses this view remembers can be old: an order confirmed on the retailer page since then is read again first, so
  // a placed order is never offered for confirmation again (its link is used up).
  function pendingCheckouts() {
    var list = awaitingCheckouts();
    if (!list.length) return;
    var box = el('div', ''); add(app, box);
    function fill() {
      clear(box); var now = awaitingCheckouts();
      if (now.length) {
        box.className = 'grp';
        add(box, el('div', 'ttl', t('Orders waiting for your confirmation')));
        now.forEach(function (c) {
          var name = c.seller && c.seller.name ? c.seller.name : t('the retailer');
          add(box, button(t('Open the confirmation page of {name}', { name: name }) + ' · ' + vnd(c.total), 'ghost', function () { openLink(c.continueUrl); }));
        });
      }
      schedule();
    }
    if (!S.session || host.tools === 'no') { fill(); return; }
    var ids = list.map(function (c) { return c.id; });
    function refresh() {
      return readCheckouts(ids).then(function (results) { results.forEach(function (d) { if (d) S.checkouts[d.checkout.id] = d.checkout; }); });
    }
    // The orders shown here are watched like a checkout screen: one confirmed on its retailer page drops off the list by itself.
    var me = watching = { reads: 0, timer: 0 };
    function later() { me.timer = setTimeout(poll, WATCH_MS); }
    function poll() {
      if (watching !== me) return;
      if (S.busy || document.hidden) { later(); return; }
      if (++me.reads > WATCH_LIMIT || !awaitingCheckouts().length) { stopWatching(); return; }
      var before = awaitingCheckouts().length;
      refresh().then(function () { if (watching !== me) return; if (awaitingCheckouts().length !== before) fill(); later(); });
    }
    refresh().then(function () { if (watching !== me) return; fill(); if (awaitingCheckouts().length) later(); });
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
    if (controls) add(info, el('div', 'muted', t('{price} each', { price: vnd(l.unitPrice) })));
    else add(info, el('div', 'muted', t('Quantity: {n}', { n: l.quantity })));
    var price = el('div', 'amt', vnd(l.quantity * l.unitPrice));
    add(node, info, price, controls);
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
    var mid = el('div', ''); add(mid, el('div', 'ttl', g.name || t('Products')), el('div', 'muted', plural(g.lines.length, 'item')));
    add(hd, el('div', 'shop-avatar', initial(g.name || 'S')), mid);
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
    var where = 'cart ' + c.id + ' (revision ' + c.revision + ')';
    function change(label, next, fallback) {
      var list = next.map(function (l) { return { variantId: l.catalogId, quantity: l.quantity }; });
      var intent = list.length ? { type: 'replace_cart', cartId: c.id, expectedRevision: c.revision, items: list } :
        { type: 'cancel_cart', cartId: c.id, expectedRevision: c.revision };
      act(label, function () { return mutate(intent); }, fallback, true);
    }
    function withQty(line, qty) {
      return items.map(function (l) { return l === line ? { catalogId: l.catalogId, title: l.title, quantity: qty } : l; });
    }
    header(t('Cart'), { nobag: true, back: S.products && S.products.length ? backToProducts : null });
    add(app, el('p', 'muted', t(CART_STATUS[c.status] || String(c.status || '')) + (c.revision ? t(' · revision {n}', { n: c.revision }) : '')));
    if (!items.length) add(app, add(el('div', 'rows'), row(t('The cart is empty'), '')));
    var shops = groupBySeller(items);
    if (shops.length > 1) add(app, el('p', 'note muted', t('The cart has items from {n} shops. Check out one shop on its own (the other shops stay in the cart), or all shops at once with one confirmation page per shop.', { n: shops.length })));
    shops.forEach(function (g) {
      var box = groupBox(g, function (l) {
        if (!editable) return lineRow(l, null);
        var ctl = el('div', 'ctl');
        var less = button('−', 'ghost mini', function () { change(t('Updating'), withQty(l, l.quantity - 1), 'Reduce the quantity of "' + l.title + '" to ' + (l.quantity - 1) + ' in ' + where + '. Use the current shopping session.'); }, t('Reduce quantity of {name}', { name: l.title }));
        var more = button('+', 'ghost mini', function () { change(t('Updating'), withQty(l, l.quantity + 1), 'Increase the quantity of "' + l.title + '" to ' + (l.quantity + 1) + ' in ' + where + '. Use the current shopping session.'); }, t('Increase quantity of {name}', { name: l.title }));
        var drop = button(t('Remove'), 'ghost mini', function () { change(t('Removing'), items.filter(function (x) { return x !== l; }), 'Remove "' + l.title + '" from ' + where + '. Use the current shopping session.'); }, t('Remove {name}', { name: l.title }));
        less.disabled = l.quantity <= 1; more.disabled = l.quantity >= 20;
        add(ctl, add(el('div', 'stepper'), less, el('span', 'qty', l.quantity), more), drop);
        return lineRow(l, ctl);
      });
      // One checkout per seller: each group pays separately and opens that seller's own retailer page.
      if (editable && shops.length > 1 && g.id) {
        var sub = g.lines.reduce(function (sum, l) { return sum + l.quantity * l.unitPrice; }, 0);
        var payShop = el('button', 'cta split'); payShop.setAttribute('aria-label', t('Check out only {name}', { name: g.name || t('this shop') }));
        add(payShop, el('span', '', t('Check out only {name}', { name: g.name || t('this shop') })), el('span', '', vnd(sub)));
        payShop.addEventListener('click', function () {
          act(t('Creating checkout'), function () { return mutate({ type: 'create_checkout', cartId: c.id, expectedRevision: c.revision, sellerId: g.id }); },
            'Create a separate checkout for seller ' + (g.name || g.id) + ' (sellerId: ' + g.id + ') in ' + where + '. Use the current shopping session.', true);
        });
        add(box, payShop);
      }
      add(app, box);
    });
    // Discounts the retailer applied: automatic bundle promotions with their amounts, then voucher codes.
    var promotions = Array.isArray(c.promotions) ? c.promotions : [];
    if (vouchers.length || promotions.length) {
      var vr = el('div', 'rows');
      promotions.forEach(function (p) { add(vr, row(t('Promotion {code}: {title}', { code: p.code, title: p.title }), '-' + vnd(p.amount), 'ok')); });
      vouchers.forEach(function (v) { add(vr, row(t('Code {code}', { code: v.code }), v.status === 'accepted' ? t('Applied') : t('Rejected'), v.status === 'accepted' ? 'ok' : 'bad')); });
      add(app, vr);
    }
    var totals = el('div', 'rows');
    add(totals, row(t('Subtotal'), vnd(c.subtotal)));
    if (c.discount > 0) add(totals, row(t('Discount'), '-' + vnd(c.discount), 'ok'));
    add(totals, row(t('Total'), vnd(c.total), 'tot'));
    add(app, totals);
    if (editable) {
      var code = el('input'); code.type = 'text'; code.maxLength = 40; code.setAttribute('aria-label', t('Discount code')); code.placeholder = t('Add a discount code');
      var apply = button(t('Apply code'), 'ghost', function () {
        var typed = String(code.value || '').trim().slice(0, 40);
        if (!typed) return;
        var codes = vouchers.filter(function (v) { return v.status === 'accepted'; }).map(function (v) { return v.code; });
        if (codes.indexOf(typed) < 0) codes.push(typed);
        act(t('Applying code'), function () { return mutate({ type: 'set_vouchers', cartId: c.id, expectedRevision: c.revision, codes: codes.slice(0, 10) }); },
          'Apply discount code ' + typed + ' to ' + where + '. Use the current shopping session.', true);
      });
      add(app, add(el('div', 'form'), code, apply));
    }
    var acts = el('div', 'acts');
    if (direct) add(acts, button(t('Refresh cart'), 'ghost', function () { act(t('Loading cart'), read('get_cart', c.id), 'Show me ' + where + '. Use the current shopping session.'); }));
    if (acts.firstChild) add(app, acts);
    if (editable && items.length && shops.length > 1 && shops.every(function (g) { return g.id; })) {
      var payAll = el('button', 'cta split'); payAll.setAttribute('aria-label', t('Check out all {n} shops', { n: shops.length }));
      add(payAll, el('span', '', t('Check out all {n} shops', { n: shops.length })), el('span', '', vnd(c.total)));
      payAll.addEventListener('click', function () {
        act(t('Creating a checkout for each seller'), function () { return checkoutEach(c, shops); },
          'Create a separate checkout for each seller in ' + where + ' (create_checkout with sellerId: ' + shops.map(function (g) { return g.id; }).join(', ') + '). Use the current shopping session.', true);
      });
      add(app, payAll);
    }
    if (editable && items.length && shops.length <= 1) {
      var pay = el('button', 'cta split'); pay.setAttribute('aria-label', t('Create checkout'));
      add(pay, el('span', '', t('Check out')), el('span', '', vnd(c.total)));
      pay.addEventListener('click', function () {
        act(t('Creating checkout'), function () { return mutate({ type: 'create_checkout', cartId: c.id, expectedRevision: c.revision }); },
          'Create a checkout for ' + where + '. Use the current shopping session.', true);
      });
      add(app, pay);
    }
    pendingCheckouts();
    add(app, shopLink(false));
    add(app, el('p', 'note muted', (editable ? t('The retailer calculates the total; prices and stock are checked again every time you make a change.') :
      t('The retailer calculates the total. To change quantities or apply a code, message Claude.')) + ' ' + t('The total does not include the sellers\' delivery fees (synthetic).')));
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
        // The last shop's checkout takes the cart itself, and the answer then leaves the items out.
        made.push(d.cart ? d : Object.assign({}, d, { cart: { items: shops[i].lines } }));
        return next(i + 1, revision + 1);
      });
    }
    return next(0, c.revision);
  }
  // The bill split per seller: every checkout with its own lines, total and button to that seller's retailer page.
  function splitCheckouts(d) {
    header(t('Checkout of every shop'), { nobag: true });
    // Orders paid on delivery share one page: the buyer fills in the address once, and each shop gets its own order.
    var waiting = d.checkouts.filter(function (one) { return one.checkout.status === 'requires_buyer'; });
    var together = waiting.length > 1 && waiting.every(function (one) { return one.checkout.payOnDelivery; });
    // What the buyer pays: once ordered, the order's own amount with its delivery fee, and nothing for an order that is off.
    var placed = function (one) { return one.checkout.payOnDelivery && one.order && one.order.stage ? one.order : null; };
    var due = function (one) { var o = placed(one); return !o ? one.checkout.total : LOST.indexOf(o.stage) >= 0 ? 0 : (typeof o.total === 'number' ? o.total : one.checkout.total) + (o.shippingFee || 0); };
    var allPlaced = d.checkouts.every(placed);
    add(app, el('p', '', t(allPlaced ? 'Each shop answers by email. You pay each shop when its parcel arrives.' : together ? 'Each shop gets its own order, with its own delivery fee. You fill in your address once, on one page.' :
      'Your order is split into {n} parts, one per shop, each with its own items and confirmation page. Confirm each page in turn.', { n: d.checkouts.length })));
    if (d.error) add(app, el('p', 'bad', t('Not every checkout was created: {why} The rest is still in the cart.', { why: describeError(d.error) })));
    var grand = 0;
    d.checkouts.forEach(function (one) {
      var c = one.checkout; var o = placed(one); grand += due(one);
      var name = c.seller && c.seller.name ? c.seller.name : t('Retailer');
      var box = el('div', 'grp');
      var hd = el('div', 'grp-hd'); var mid = el('div', '');
      add(mid, el('div', 'ttl', name), el('div', 'muted', checkoutStatus(one)));
      add(hd, el('div', 'shop-avatar', initial(name)), mid); add(box, hd);
      ((one.cart && one.cart.items) || []).forEach(function (l) { add(box, lineRow(l, null)); });
      var sums = el('div', 'rows');
      if (o && o.code) add(sums, row(t('Order number'), o.code));
      if (o && typeof o.shippingFee === 'number') add(sums, row(t('Delivery fee'), o.shippingFee ? vnd(o.shippingFee) : t('Free')));
      add(box, add(sums, row(t('Total {name}', { name: name }), vnd(due(one)), 'tot')));
      if (!together && c.status === 'requires_buyer' && typeof c.continueUrl === 'string' && /^https:\/\//.test(c.continueUrl)) {
        add(box, button(t('Open the confirmation page of {name}', { name: name }), 'cta', function () { openLink(c.continueUrl); }));
      }
      if (S.session && host.tools !== 'no') add(box, button(t('Check order status {name}', { name: name }), 'ghost', function () {
        act(t('Checking'), read('get_checkout', c.id), 'Check the status of checkout ' + c.id + '. Use the current shopping session.');
      }));
      add(app, box);
    });
    add(app, add(el('div', 'rows'), row(t('Grand total'), vnd(grand), 'tot')));
    var page = together && waiting[0].checkout.continueUrl;
    if (typeof page === 'string' && /^https:\/\//.test(page)) add(app, button(t('Open the order page'), 'cta', function () { openLink(page); }));
    // Only when a shop could not be checked out: its items are still in the cart.
    if (d.error && S.session && host.tools !== 'no') add(app, add(el('div', 'acts'), button(t('Back to cart'), 'ghost', function () {
      act(t('Loading cart'), activeCart, 'Show me my open cart. Use the current shopping session.');
    })));
    add(app, shopLink(false));
    if (!allPlaced) add(app, el('p', 'note muted', d.checkouts.some(function (one) { return one.checkout.payOnDelivery; }) ? say(COD_REVIEW) :
      t('You give the final confirmation on each seller\'s page. Completing means placing a synthetic order; no payment is collected.')));
  }
  function checkout(d) {
    var c = d.checkout; var snap = d.cart || S.lastCart;
    if (c.status === 'completed') { complete(d, snap); return; }
    header(t('Checkout'), { nobag: true });
    add(app, el('p', '', checkoutStatus(d)));
    var sum = summary(snap); if (sum) add(app, sum);
    var rows = el('div', 'rows');
    if (c.seller && c.seller.name) add(rows, row(t('Seller'), c.seller.name));
    add(rows, row(t('Total'), vnd(c.total), 'tot'));
    if (c.status === 'requires_buyer' && c.expiresAt) add(rows, row(t('Link expires at'), when(c.expiresAt)));
    if (d.order) add(rows, row(t('Order number'), String(d.order.id)));
    add(app, rows);
    // This screen is about this one shop only: open its page, or go back (other shops, if any, are still in the cart).
    if (c.status === 'requires_buyer' && typeof c.continueUrl === 'string' && /^https:\/\//.test(c.continueUrl)) {
      add(app, button(c.payOnDelivery ? t('Open the order page') : t('Open the confirmation page of {name}', { name: c.seller && c.seller.name ? c.seller.name : t('the retailer') }), 'cta', function () { openLink(c.continueUrl); }));
    }
    var acts = el('div', 'acts');
    if (S.session && host.tools !== 'no') add(acts, button(t('Back to cart'), 'ghost', function () {
      act(t('Loading cart'), activeCart, 'Show me my open cart. Use the current shopping session.');
    }));
    add(acts, shopLink(false));
    add(app, acts);
    if (c.status === 'requires_buyer' && S.session && host.tools !== 'no') add(app, button(t('Already confirmed? Check order status'), 'ghost mini', function () {
      act(t('Checking'), read('get_checkout', c.id), 'Check the status of checkout ' + c.id + '. Use the current shopping session.');
    }));
    add(app, el('p', 'note muted', c.payOnDelivery ? say(COD_REVIEW) :
      t('You give the final confirmation on the retailer page. Completing means placing a synthetic order; no payment is collected.')));
  }
  // An order paid on delivery: where it stands now, and what the buyer pays. The shop may have lowered the order since the checkout.
  function ordered(d, snap, stage) {
    var c = d.checkout; var o = d.order; var lost = LOST.indexOf(o.stage) >= 0; var fee = typeof o.shippingFee === 'number' ? o.shippingFee : null; var goods = typeof o.total === 'number' ? o.total : c.total;
    header(t('Your order'), { nobag: true });
    if (lost) add(app, el('p', 'bad', say(stage.label)));
    else add(app, add(el('div', 'done'), el('span', 'tick', '✓'), el('span', '', say(stage.label))));
    add(app, el('p', '', say(stage.about)));
    var sum = summary(snap); if (sum) add(app, sum);
    var rows = el('div', 'rows'); var who = c.seller && c.seller.name || sellersOf(snap);
    if (who) add(rows, row(t('Sold by'), who));
    if (o.code) add(rows, row(t('Order number'), o.code));
    add(rows, row(t('Items'), vnd(goods)));
    if (fee !== null) add(rows, row(t('Delivery fee'), vnd(fee)));
    if (!lost && fee !== null) add(rows, row(t('Pay on delivery'), vnd(goods + fee), 'tot'));
    add(app, rows);
    var acts = el('div', 'acts');
    if (S.session && host.tools !== 'no') add(acts, button(t('Check order status'), 'ghost', function () {
      act(t('Checking'), read('get_checkout', c.id), 'Check the status of checkout ' + c.id + '. Use the current shopping session.');
    }), button(t('Back to cart'), 'ghost', function () {
      act(t('Loading cart'), activeCart, 'Show me my open cart. Use the current shopping session.');
    }));
    add(app, acts, shopLink(true));
  }
  function complete(d, snap) {
    var c = d.checkout; var stage = stageOf(d);
    if (stage) { ordered(d, snap, stage); return; }
    header(t('Order placed'), { nobag: true });
    var ok = el('div', 'done'); add(ok, el('span', 'tick', '✓'), el('span', '', t('The synthetic order has been placed'))); add(app, ok);
    var sum = summary(snap); if (sum) add(app, sum);
    var rows = el('div', 'rows');
    var eta = estimate(snap); if (eta) add(rows, row(t('Estimated delivery'), t('{days} (synthetic)', { days: eta })));
    var who = sellersOf(snap); if (who) add(rows, row(t('Sold by'), who));
    add(rows, row(t('Order total'), vnd(c.total), 'tot'));
    if (d.order) add(rows, row(t('Order number'), String(d.order.id)));
    add(app, rows);
    add(app, el('p', 'note muted', t('No payment collected: this is a synthetic order from a test retailer.')));
    // Other shops of the split bill may still be in the open cart.
    if (S.session && host.tools !== 'no') add(app, add(el('div', 'acts'), button(t('Back to cart'), 'ghost', function () {
      act(t('Loading cart'), activeCart, 'Show me my open cart. Use the current shopping session.');
    })));
    add(app, shopLink(true));
  }

  function status(d) {
    header(t('Operation result'), { nobag: true });
    var text = d.state === 'unknown_outcome' ? t('The outcome is not known yet. The view will look up the original operation instead of sending a new request.') :
      d.error ? t('Could not complete this: {why}', { why: describeError(d.error) }) : t('Status: {state}', { state: d.state || 'unknown' });
    add(app, el('p', d.error ? 'bad' : '', text));
    if (d.state === 'unknown_outcome' && S.session && S.op && host.tools !== 'no') {
      var id = S.op.id;
      add(app, button(t('Check again'), '', function () {
        act(t('Checking again'), function () { return callTool('recover_mutation', { shoppingSession: S.session, id: id }).then(checked).then(viewData); },
          'Look up operation ' + id + ' with recover_mutation. Use the current shopping session.');
      }));
    }
    add(app, shopLink(false));
  }

  applyContext({});
  if (window.parent === window) { message(t('Open this view in Claude.')); return; }
  if (window.ResizeObserver) new ResizeObserver(schedule).observe(document.body);
  message(t('Connecting to Claude...'));
  request('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'showmeout-shop', version: '0.4.0' }, appCapabilities: {} })
    .then(function (res) {
      var caps = res && res.hostCapabilities;
      if (caps && caps.serverTools) host.tools = 'yes';
      if (caps && caps.updateModelContext) host.context = true;
      if (res && res.hostContext) applyContext(res.hostContext);
      notify('ui/notifications/initialized', {});
      schedule();
    })
    .catch(function () { message(t('Could not connect to Claude. See the text above.')); });
})();
</script>
</body>
</html>`;
