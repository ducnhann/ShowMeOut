import { z } from 'zod';
import type { AgentTurnResult } from './chat.ts';
import type { ChatMessage } from './journal.ts';
import { randomUUID } from 'node:crypto';
import { responseRevision } from './commerce.ts';
import { guestIdleMinutes } from '../../packages/contracts/guest-session.ts';
import { checkoutsOf, type ShoppingState } from './shopping-controller.ts';

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const price = z.object({ amount: z.number().int().nonnegative(), currency: z.string() });
const option = z.object({ name: z.string(), label: z.string() });
const variantSchema = z.object({ id: z.string(), title: z.string(), price: price.optional(), options: z.array(option).optional(),
  seller: z.object({ name: z.string().optional() }).optional(), availability: z.object({ available: z.boolean().optional(), status: z.string().optional() }).optional(),
  metadata: z.record(z.string(), z.unknown()).optional() });
const productSchema = z.object({ id: z.string(), title: z.string(), variants: z.array(variantSchema).optional() });
const extensionSchema = z.object({ category: z.enum(['ao','quan','vay','vo','phu_kien']).optional(), snapshotFresh: z.boolean().optional(),
  observedAt: z.string().optional(), commercialExpiresAt: z.string().optional(),
  delivery: z.object({ feeMinor: z.number().int().nonnegative().nullable(), minDays: z.number().int().nonnegative(), maxDays: z.number().int().nonnegative() })
    .refine(value => value.maxDays >= value.minDays).optional() });

export function catalogGroups(results: AgentTurnResult['results']) {
  return results.map(row => {
    const response = row.response && typeof row.response === 'object' ? row.response as Record<string, unknown> : {};
    const values = Array.isArray(response.products) ? response.products : response.product ? [response.product] : [];
    return { query: row.query, products: values.flatMap(value => {
      const parsed = productSchema.safeParse(value);
      if (!parsed.success) return [];
      const product = parsed.data;
      return [{ id: product.id, title: product.title, variants: (product.variants ?? []).map(variant => {
        const metadata = extensionSchema.safeParse(variant.metadata?.showmeout);
        const facts = metadata.success ? metadata.data : {};
        const options = variant.options ?? [];
        const color = options.find(option => /^(color|colour|màu)$/i.test(option.name))?.label;
        return { id: variant.id, title: variant.title, price: variant.price, options, seller: variant.seller?.name,
          availability: variant.availability?.status, snapshotFresh: facts.snapshotFresh, delivery: facts.delivery,
          selectable: variant.availability?.available === true && Boolean(variant.price) && facts.snapshotFresh !== false,
          image: facts.category ? '/assets/product-art.svg?category=' + facts.category + '&color=' + encodeURIComponent(color ?? '') : '/assets/product-placeholder.svg' };
      }) }];
    }) };
  });
}

function catalogActivity(results: NonNullable<ChatMessage['results']>) {
  if (!results.length) return '';
  const groups = catalogGroups(results);
  const rows = results.map((read, index) => {
    const detail = read.response && typeof read.response === 'object' && 'product' in read.response;
    const products = groups[index]!.products;
    return '<li class="activity-row"><span class="activity-kind">' + (detail ? 'Product lookup' : 'Search') +
      '</span><span class="activity-label">' + escape(detail ? products[0]?.title ?? 'Product unavailable' : read.query) +
      '</span><span class="activity-result">' + products.length + (products.length === 1 ? ' product' : ' products') + '</span></li>';
  }).join('');
  return '<details class="catalog-activity"><summary>Catalog activity <span class="activity-count">' + results.length +
    (results.length === 1 ? ' read' : ' reads') + '</span></summary><ul tabindex="0" aria-label="Catalog reads">' + rows + '</ul></details>';
}

const money = (value?: z.infer<typeof price>) => value ? value.amount.toLocaleString('vi-VN') + ' ' + value.currency : 'Price unavailable';
const failureSteps = { profile: 'UCP profile', shopping_session: 'Shopping session', active_cart: 'Active cart', checkout: 'Checkout state', shopping_state: 'Shopping state' } as const;
const failureCategories = { http_error: 'returned an HTTP error', invalid_response: 'returned an invalid response', invalid_profile: 'could not be negotiated', request_failed: 'request failed' } as const;
export type ConversationList = { conversations: { id: string; title: string }[]; selected?: string };
const onboarding = '<section class="onboarding" aria-label="Welcome"><span class="speaker">SMO</span><div class="message-body"><p><strong>Welcome to ShowMeOut.</strong> I am your synthetic shopping assistant. Ask for a product or category, for example “a blue shirt”, “running shoes under 500.000 VND”, or “a gift for my mother”, and I will search the catalog and show product cards you can open.</p>' +
  '<ul><li>Nothing is bought or paid here: selecting a product is separate from adding it to the retailer cart.</li><li>As a guest, your conversations and cart last until you close the browser or stay inactive for ' + guestIdleMinutes() + ' minutes. Use New chat to start another one.</li></ul></div></section>';
export function renderShoppingPage(messages: ChatMessage[], csrf: string | undefined, pending: boolean, available: boolean, state?: ShoppingState, history?: ConversationList) {
  const sidebar = '<aside id="sidebar" class="sidebar"><details id="sidebar-box" open><summary>Conversations</summary>' +
    (csrf ? '<form class="new-chat" method="post" action="/conversations"><input type="hidden" name="csrf" value="' + escape(csrf) + '"><button type="submit">+ New chat</button></form>' : '') +
    '<nav aria-label="Saved conversations">' + (history?.conversations.length ? '<ul>' + history.conversations.map(item => '<li><a href="/?c=' + escape(item.id) + '"' + (item.id === history.selected ? ' aria-current="page"' : '') + '>' + escape(item.title || 'New chat') + '</a></li>').join('') + '</ul>' : '<p class="muted">No saved conversations yet.</p>') +
    '</nav></details></aside>';
  const disabled = pending || state?.unavailable || !csrf;
  const revision = responseRevision(state?.cart ?? {});
  const failureInfo = state?.failure;
  const stepLabel = failureInfo && Object.hasOwn(failureSteps, failureInfo.step) ? failureSteps[failureInfo.step] : 'Shopping state';
  const categoryLabel = failureInfo && Object.hasOwn(failureCategories, failureInfo.category) ? failureCategories[failureInfo.category] : 'request failed';
  const failure = failureInfo ? stepLabel + (failureInfo.step === 'active_cart' ? ' read ' : ' ') + categoryLabel : '';
  const status = failureInfo?.httpStatus;
  const failureStatus = Number.isInteger(status) && status! >= 100 && status! <= 599 ? ' (HTTP ' + status + ')' : '';
  const commerce = '<section id="shopping-state" data-csrf="' + escape(csrf) + '" data-revision="' + escape(revision) + '"><div class="shop-heading"><h2>Your retailer cart</h2><a href="/">Refresh status / Back to shop</a></div>' +
    (state?.summary ? '<p role="status">' + escape(state.summary) + '</p>' : '') +
    (state?.unavailable && failureInfo?.step === 'shopping_session' && status === 401 ? '<p role="alert">Your guest shopping session ended after ' +
      guestIdleMinutes() + ' minutes without activity, so its cart was cleared. Refresh the page to start a new session.</p>' :
      state?.unavailable ? '<p role="alert">Current shopping state is unavailable. Changes are disabled. Refresh to review confirmed state.' +
      (failure ? ' ' + escape(failure + failureStatus) + '.' : '') + '</p>' : '') +
    (state?.cart ? shoppingResource(state.cart, 'cart', disabled) : '<p>Your active cart is empty. Select an offer, then add it.</p>') +
    (checkoutsOf(state ?? {}).length > 1 ? '<h3 class="split-note">Your bill is split per shop: confirm each checkout on the retailer page of that shop.</h3>' : '') +
    [...checkoutsOf(state ?? {})].reverse().map(checkout => shoppingResource(checkout, 'checkout', disabled)).join('') +
    '<p id="commerce-status" role="status" aria-live="polite">' + (pending ? 'Outcome pending. Recover the original request before another change.' : '') + '</p>' +
    '<button id="recover-shopping" data-key="' + escape(state?.pending?.key) + '"' + (pending ? '' : ' hidden') + '>Recover original request</button></section>';
  const latest = [...messages].reverse().find(message => message.results?.length)?.results ?? [];
  const groups = catalogGroups(latest);
  const products = [...new Map(groups.flatMap(group => group.products).map(product => [product.id, product])).values()];
  const cards = groups.map(group => '<section class="query-group"><h3>' + escape(group.query) + '</h3><div class="product-rail" tabindex="0" role="region" aria-label="Products for ' + escape(group.query) + '">' +
    (group.products.map(product => { const first = product.variants[0]; return '<article class="product-card"><img src="' + escape(first?.image ?? '/assets/product-placeholder.svg') +
      '" alt="Synthetic illustration of ' + escape(product.title) + '"><div><h4>' + escape(product.title) + '</h4><p class="muted">' + escape(money(first?.price)) +
      '</p><button class="detail-button" data-open="detail-' + escape(product.id) + '">View options <span aria-hidden="true">↗</span></button></div></article>'; }).join('') || '<p class="empty">No products returned. Send a new message to search again.</p>') + '</div></section>').join('');
  const details = products.map(product => '<section class="product-detail" id="detail-' + escape(product.id) + '" hidden><button class="back" data-back>← Back to shop</button><div class="detail-layout"><img class="detail-image" src="' +
    escape(product.variants[0]?.image ?? '/assets/product-placeholder.svg') + '" alt="Synthetic illustration"><div><p class="eyebrow">SYNTHETIC CATALOG</p><h2>' + escape(product.title) +
    '</h2><p>Choose a known offer. Selection does not add to a cart.</p><fieldset class="offers"><legend>Size, colour and seller</legend>' + product.variants.map(variant =>
      '<label class="offer"><input type="radio" name="variant-' + escape(product.id) + '" value="' + escape(variant.id) + '" data-title="' + escape(variant.title) + '"' + (variant.selectable ? '' : ' disabled') +
      '><span><strong>' + escape(variant.options.map(option => option.label).join(' / ') || variant.title) + '</strong><small>' + escape(variant.seller ?? 'Seller not supplied') +
      ' · ' + escape(money(variant.price)) + ' · ' + escape(variant.availability ?? 'Availability unknown') + '</small><small>' +
      (variant.snapshotFresh === undefined ? 'Freshness not supplied' : variant.snapshotFresh ? 'Catalog snapshot · not reserved' : 'Stale snapshot') + '</small>' +
      (variant.delivery ? '<small>Delivery estimate: ' + escape(variant.delivery.minDays) + '–' + escape(variant.delivery.maxDays) + ' days · fee ' +
        escape(variant.delivery.feeMinor === null ? 'undetermined' : variant.price ? money({ amount: variant.delivery.feeMinor, currency: variant.price.currency }) : variant.delivery.feeMinor + ' (currency not supplied)') + ' · separate from cart totals</small>' : '') +
      '</span></label>').join('') + '</fieldset><label class="quantity">Quantity <input name="quantity" type="number" min="1" max="20" value="1" required></label><button class="select-button">Select offer</button><p class="selection-status" role="status"></p><button class="add-button" data-key="' + randomUUID() + '" hidden' + (disabled ? ' disabled' : '') + '>Add selected offer to cart</button><a class="direct-product" hidden>Continue in direct shopping →</a></div></div></section>').join('');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ShowMeOut · shopping assistant</title><style>' + shoppingStyles +
    '</style><script src="/assets/shopping.js" defer></script></head><body><a class="skip" href="#content">Skip to content</a><header><a class="brand" href="/"><span>SMO</span>ShowMeOut</a><nav><a href="/search?q=áo">Browse</a><a href="/shopping">Shopping & recovery</a></nav></header><div class="app-shell">' + sidebar + '<main id="content" tabindex="-1"><div id="chat-scroll" role="region" aria-label="Conversation and shopping results" tabindex="0"><div class="welcome"><p class="eyebrow">YOUR UCP SHOPPING ASSISTANT</p><h1>A little help finding<br>your next favourite.</h1><p class="muted">Tell me what you’re looking for. Explore returned catalog offers.</p></div><section id="transcript" aria-label="Conversation">' + (messages.length ? '' : onboarding) +
    messages.map(message => '<article class="message ' + (message.role === 'user' ? 'user' : 'assistant') + '"><span class="speaker">' + (message.role === 'user' ? 'You' : 'SMO') +
      '</span><div class="message-body">' + (message.role === 'model' ? catalogActivity(message.results ?? []) : '') + '<p>' + escape(message.text) + '</p></div></article>').join('') + '</section>' +
    '<section id="shop-block" aria-label="Shopping results"' + (groups.length ? '' : ' hidden') + '><div class="shop-heading"><h2>From the catalog</h2><span>Synthetic offers</span></div><div id="shop-list">' + cards + '</div>' + details + '</section>' + commerce +
    (pending ? '<p class="notice" role="status">A shopping request is pending. <a href="/shopping">Recover the original request</a>.</p>' : '') +
    (!available || !csrf ? '<p class="notice" role="status">Chat is unavailable. You can still <a href="/search?q=áo">browse products</a> and <a href="/shopping">use shopping & recovery</a>.</p>' : '') +
    '</div><form id="composer" method="post" action="/chat"' + (history?.selected ? ' data-conversation="' + escape(history.selected) + '"' : '') + '><input type="hidden" name="csrf" value="' + escape(csrf) + '"><label for="prompt">What are you looking for?</label><div class="composer-box"><textarea id="prompt" name="prompt" maxlength="1000" rows="2" placeholder="A blue shirt and a pair of jeans…" required' + (!available || !csrf ? ' disabled' : '') +
    '></textarea><button type="submit" aria-label="Send message"' + (!available || !csrf ? ' disabled' : '') + '>↑</button></div><p id="chat-status" role="status" aria-live="polite"></p><small>Synthetic shopping. No payment collected. Selection is separate from adding.</small></form></main></div><footer>Powered by your independent UCP client</footer></body></html>';
}

function shoppingResource(resource: NonNullable<ShoppingState['cart']>, kind: 'cart'|'checkout', disabled: boolean) {
  const body = resource.body;
  const editable = kind === 'cart' || body.status === 'requires_escalation';
  const messages = (body.messages ?? []).map((message: any) => '<p>' + escape(message.content) + '</p>').join('');
  const totals = (body.totals ?? []).map((total: any) => '<p>' + escape(total.type) + ': ' + escape(money({amount:total.amount,currency:body.currency})) + '</p>').join('');
  const line = (line: any) => '<div class="cart-line"><label>' + escape(line.item.title) + ' · ' + escape(money({amount:line.item.price,currency:body.currency})) +
    ' each <input name="quantity_' + escape(line.item.id) + '" aria-label="Quantity for ' + escape(line.item.title) + '" type="number" min="0" max="20" value="' + line.quantity + '" required' + (!editable ? ' disabled' : '') + '></label>' +
    (editable ? '<button type="button" data-remove="' + escape(line.item.id) + '">Remove item</button>' : '') + '</div>';
  // The bill is split per shop (seller): the cart shows one section per shop, each with its own checkout and retailer page.
  const shops = sellerGroups(body.line_items);
  const lines = shops.length > 1 ? shops.map(group => '<section class="shop-group"><h4>' + escape(group.name ?? 'Retailer') +
    '</h4>' + group.lines.map(line).join('') + '<p class="muted">Shop subtotal: ' + escape(money({amount:group.lines.reduce((sum: number, entry: any) => sum + entry.item.price * entry.quantity, 0),currency:body.currency})) + '</p>' +
    (kind === 'cart' && editable && group.id ? '<button name="action" value="checkout:' + escape(group.id) + '">Create checkout with ' + escape(group.name ?? 'this shop') + '</button>' : '') +
    '</section>').join('') : body.line_items.map(line).join('');
  const shop = shops.length === 1 && shops[0]!.name ? shops[0]!.name : undefined;
  return '<article class="owned-resource"><h3>' + (kind === 'cart' ? 'Active cart' : 'Checkout' + (shop ? ' · ' + escape(shop) : '') + ' · ' + escape(body.status)) + '</h3>' + messages + totals +
    '<form class="commerce-form" data-kind="' + kind + '" data-id="' + escape(body.id) + '" data-revision="' + escape(responseRevision(resource)) + '" data-key="' + randomUUID() + '"><fieldset' + (disabled || !editable ? ' disabled' : '') + '><legend>Retailer-confirmed items' + (kind === 'cart' && shop ? ' from ' + escape(shop) : '') + '</legend>' + lines +
    (editable ? '<label>Voucher codes, separated by commas <input name="codes" maxlength="400" value="' + escape((body.discounts?.codes ?? []).join(',')) + '" placeholder="SAVE10"></label><div class="commerce-buttons"><button name="action" value="update">Update quantities and vouchers</button><button type="button" data-clear-vouchers>Remove vouchers</button><button name="action" value="cancel">Cancel ' + kind + '</button>' +
      (kind === 'cart' && shops.length <= 1 ? '<button name="action" value="checkout">Create checkout</button>' : '') + '</div>' : '') + '</fieldset></form>' +
    (kind === 'checkout' && body.status === 'requires_escalation' && body.continue_url ? '<p><a href="/shopping/handoff/' + escape(body.id) + '" target="_blank" rel="noopener noreferrer">Open ' + (shop ? escape(shop) + ' · ' : '') + 'retailer page to confirm purchase (new tab)</a><br><small>Close the retailer tab (Ctrl+W) to return here, then refresh retailer status.</small></p>' : '') +
    (body.status === 'completed' && body.order ? '<p role="status">Order placed: ' + escape(body.order.id) + '. No payment was collected.</p>' : '') +
    '<a href="/">Refresh retailer status / Back to shop</a></article>';
}

// Lines grouped by the seller the API names on each line (a ShowMeOut extension); lines without one form one group.
function sellerGroups(items: any[] = []) {
  const groups: { id?: string; name?: string; lines: any[] }[] = [];
  for (const line of items) {
    const id = typeof line.seller?.id === 'string' ? line.seller.id : undefined;
    const group = groups.find(entry => entry.id === id);
    if (group) group.lines.push(line);
    else groups.push({ id, name: typeof line.seller?.name === 'string' ? line.seller.name : undefined, lines: [line] });
  }
  return groups;
}

const shoppingStyles = `
:root{color-scheme:light;--ink:#222624;--muted:#69716a;--line:#dce1d9;--paper:#f7f8f4;--yellow:#eeef79}*{box-sizing:border-box}
body{margin:0;height:100vh;height:100dvh;display:flex;flex-direction:column;overflow:hidden;background:var(--paper);color:var(--ink);font:16px/1.5 "Segoe UI",system-ui,sans-serif;overflow-wrap:anywhere}
a{color:inherit}button,input,textarea{font:inherit}button{cursor:pointer}button:disabled,input:disabled{cursor:not-allowed;opacity:.5}
:focus-visible{outline:3px solid #566e40;outline-offset:4px}header{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:22px 5vw;border-bottom:1px solid var(--line)}
.brand{white-space:nowrap;flex-shrink:0;display:flex;align-items:center;gap:10px;text-decoration:none;font-weight:650}.brand span{background:var(--yellow);padding:6px 8px;font-size:12px;border-radius:6px}
nav{display:flex;gap:20px;font-size:13px}header{flex:none}.app-shell{flex:1;min-height:0;display:flex}.sidebar{flex:none;width:250px;overflow-y:auto;border-right:1px solid var(--line);padding:14px 16px}.sidebar summary{cursor:pointer;font-size:12px;font-weight:650;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);padding:6px 0}.sidebar nav{display:block;font-size:inherit}.sidebar ul{list-style:none;margin:8px 0 0;padding:0}.sidebar li a{display:block;padding:8px 10px;border-radius:8px;font-size:13px;text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sidebar li a:hover{background:#eceee6}.sidebar li a[aria-current=page]{background:var(--yellow);font-weight:600}.new-chat{margin:8px 0}.new-chat button{width:100%;text-align:left;background:var(--ink);color:white}.sidebar p{font-size:12px}.onboarding{margin:6px 0 18px;display:flex;gap:12px;align-items:flex-start;background:white;border:1px solid var(--line);border-radius:14px;padding:16px}.onboarding p{margin:0 0 10px}.onboarding ul{margin:0;padding-left:18px;font-size:13px;color:var(--muted)}main{flex:1;min-width:0;min-height:0;max-width:790px;margin:0 auto;padding:0 24px;display:flex;flex-direction:column}#chat-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior-y:contain;padding:40px 4px 8px 0}.welcome{padding:24px 0 32px}.eyebrow{font-size:11px;letter-spacing:.15em;font-weight:650;color:var(--muted)}
h1{font-size:clamp(30px,5vw,46px);line-height:1.17;font-weight:500;letter-spacing:-.04em;margin:12px 0 18px}h2{font-weight:550;line-height:1.3}h3{font-size:13px;margin:20px 0 10px;font-weight:600}h4{font-size:15px;line-height:1.3;margin:0}
.muted,small{color:var(--muted)}.message{margin:18px 0;display:flex;gap:12px;align-items:flex-start}.message-body{min-width:0;max-width:calc(100% - 44px)}.message p{margin:0;white-space:pre-wrap}.speaker{font-size:10px;flex:none;background:var(--yellow);padding:7px 4px;border-radius:50%;width:32px;text-align:center}
.catalog-activity{margin-bottom:8px;border:1px solid var(--line);border-radius:8px;padding:0 10px;background:#f0f2eb;font-size:12px}.catalog-activity summary{cursor:pointer;padding:9px 0;color:var(--muted)}.activity-count{margin-left:8px;font-variant-numeric:tabular-nums}.catalog-activity ul{list-style:none;margin:0;padding:0 0 6px;max-height:12rem;overflow-y:auto}.activity-row{display:flex;flex-wrap:wrap;gap:4px 10px;padding:7px 0;border-top:1px solid var(--line);align-items:baseline}.activity-kind{font-weight:600;min-width:6.5em}.activity-label{flex:1;min-width:6em}.activity-result{color:var(--muted);white-space:nowrap}
.user{justify-content:flex-end}.user .speaker{display:none}.user p{background:#e9ece4;padding:12px 18px;border-radius:18px 18px 3px 18px}.shop-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}.shop-heading h2{font-size:18px;margin:8px 0}.shop-heading span{font-size:11px;color:var(--muted)}
.product-rail{display:flex;gap:10px;overflow-x:auto;padding:4px 2px 14px;scroll-padding-inline:16px;overscroll-behavior-x:contain}.product-card{flex:0 0 clamp(200px,60vw,240px);background:white;border:1px solid var(--line);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:12px;min-width:0}.product-card img{width:100%;height:140px;object-fit:contain;flex:none;border-radius:6px}.product-card>div{min-width:0;display:flex;flex-direction:column;align-items:flex-start;flex:1}.product-card h4{min-height:2.6em;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}.product-card p{font-size:12px;margin:8px 0}.product-card .detail-button{margin-top:auto}
button{border:1px solid var(--line);border-radius:8px;padding:8px 12px;background:white;color:var(--ink)}.detail-button{font-size:12px;padding:5px 8px}.back{margin:12px 0;border:0;background:transparent;padding:8px 0}.detail-layout{display:grid;grid-template-columns:220px minmax(0,1fr);gap:24px;background:white;padding:20px;border:1px solid var(--line);border-radius:14px}.detail-image{width:100%;max-height:280px;object-fit:contain}.product-detail h2{font-size:24px;margin:10px 0}.product-detail p{font-size:14px}
.offers{border:0;padding:0;min-width:0}.offers legend{font-size:12px;color:var(--muted);margin:10px 0}.offer{display:flex;gap:10px;padding:10px;border:1px solid var(--line);border-radius:8px;margin-bottom:8px}.offer input{accent-color:#334532}.offer strong{font-size:13px}.offer small{display:block;font-size:11px;margin-top:3px}.offer:has(input:checked){border-color:#334532;background:#f0f3e7}.quantity{display:flex;align-items:center;gap:12px;font-size:13px;margin:14px 0}.quantity input{width:65px;padding:5px;border:1px solid var(--line);border-radius:6px}.select-button{background:var(--ink);color:white}.direct-product{font-size:13px}.selection-status{color:#40532d}
#composer{flex:none;margin:0;z-index:3;background:var(--paper);padding:10px 0 8px;border-top:1px solid var(--line)}#composer>label{font-size:12px;display:block;margin-bottom:8px}.composer-box{display:flex;gap:8px;align-items:flex-end;background:white;border:1px solid #cbd1c4;border-radius:16px;padding:12px}.composer-box textarea{width:100%;min-width:0;resize:vertical;border:0;background:transparent;max-height:180px;padding:4px}.composer-box button{background:var(--ink);color:white;flex:none;width:36px;height:36px;padding:0;border-radius:50%;font-size:23px}#composer small{font-size:10px;display:block;margin-top:10px;text-align:center}#chat-status{font-size:13px;margin:8px 0}.notice{padding:12px;background:#eef0dc;font-size:13px;border-radius:8px}
footer{flex:none;text-align:center;font-size:10px;color:var(--muted);padding:6px}.skip{position:absolute;left:-9999px}.skip:focus{left:12px;top:8px;background:white;padding:6px;z-index:5}[hidden]{display:none!important}
.owned-resource{background:white;border:1px solid var(--line);border-radius:12px;padding:14px;margin:12px 0}.commerce-form fieldset{min-width:0;border:0;padding:0}.commerce-form input{max-width:100%;padding:6px}.cart-line{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0}.shop-group{border-top:1px solid var(--line);padding:6px 0 10px}.shop-group h4{margin:10px 0 0}.shop-group>button{background:var(--ink);color:white}.split-note{font-weight:500;color:var(--muted)}.cart-line input{width:70px}.commerce-buttons{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}#shopping-state{margin-top:25px}#shopping-state .shop-heading{flex-wrap:wrap}#shopping-state a{font-size:13px}
@media(max-width:800px){.app-shell{flex-direction:column}.sidebar nav{display:block}.sidebar{width:auto;border-right:0;border-bottom:1px solid var(--line);max-height:34vh;padding:4px 14px}}
@media(max-width:600px){header{padding:16px;align-items:flex-start}.brand{font-size:14px}nav{gap:8px;font-size:11px;flex-wrap:wrap;justify-content:flex-end}main{padding:0 14px}#chat-scroll{padding-top:14px}.welcome{padding:8px 0}.detail-layout{grid-template-columns:1fr;padding:14px}.detail-image{height:160px}.product-card img{height:120px}.shop-heading span{max-width:80px;text-align:right}}
@media(prefers-reduced-motion:no-preference){.message,.product-card{animation:arrive .2s ease-out}@keyframes arrive{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}}
`;

export const shoppingScript = `'use strict';
const composer=document.getElementById('composer');
const sidebarBox=document.getElementById('sidebar-box');if(sidebarBox&&typeof window!=='undefined'&&window.matchMedia&&window.matchMedia('(max-width:800px)').matches)sidebarBox.open=false;
const chatScroll=document.getElementById('chat-scroll');const toLatest=()=>{if(chatScroll)chatScroll.scrollTop=chatScroll.scrollHeight;};if(chatScroll){toLatest();if(typeof window!=='undefined')window.addEventListener('load',toLatest);}
const status=document.getElementById('chat-status');
let opener;
const shop=document.getElementById('shopping-state');const commerceStatus=document.getElementById('commerce-status');const recover=document.getElementById('recover-shopping');let commerceBusy=false;let original;
try{const saved=JSON.parse(sessionStorage.getItem('shopping-request')||'null');if(saved?.csrf===shop?.dataset.csrf)original=saved.input;else sessionStorage.removeItem('shopping-request');}catch{}
function blockChanges(){document.querySelectorAll('.add-button,.commerce-form button').forEach(button=>button.disabled=true);recover.hidden=false;}
if(original||recover?.dataset.key){blockChanges();if(!commerceStatus.textContent)commerceStatus.textContent='A prior request needs recovery before another change.';}
async function change(input,recovery=false){
 if(commerceBusy)return;commerceBusy=true;blockChanges();commerceStatus.textContent='Waiting for the retailer outcome…';
 if(!recovery){original=input;try{sessionStorage.setItem('shopping-request',JSON.stringify({csrf:shop.dataset.csrf,input}));}catch{}}
 try{const response=await fetch(recovery?'/commerce/recover':'/commerce/action',{method:'POST',headers:{'content-type':'application/json','x-shopping-action':'json'},body:JSON.stringify({...input,csrf:shop.dataset.csrf})});const result=await response.json();
 commerceStatus.textContent=result.summary||'Request failed. Return to shop and review current state.';
 if(result.state==='confirmed'||result.state==='rejected'){try{sessionStorage.removeItem('shopping-request');}catch{}original=null;window.location.reload();}
 else{commerceStatus.textContent=result.summary||'Outcome pending. Recover the original request before another change.';}
 }catch{commerceStatus.textContent='Connection interrupted. Outcome pending. Recover the original request before another change.';}
 finally{commerceBusy=false;recover.disabled=false;}
}
recover?.addEventListener('click',()=>{if(original)change(original);else if(recover.dataset.key)change({key:recover.dataset.key},true);});
document.querySelectorAll('.commerce-form').forEach(form=>{
 form.addEventListener('input',()=>{form.dataset.dirty='true';});
 form.addEventListener('submit',event=>{event.preventDefault();if(commerceBusy||original||recover.dataset.key)return;const action=event.submitter?.value;if(!action||!form.reportValidity())return;
 if(action.startsWith('checkout')&&form.dataset.dirty){commerceStatus.textContent='Update quantities and vouchers before creating checkout.';return;}
 const seller=action.startsWith('checkout:')?action.slice(9):undefined;
 change({action:seller?'checkout':action,...(seller?{sellerId:seller}:{}),key:form.dataset.key,kind:form.dataset.kind,id:form.dataset.id,expectedRevision:Number(form.dataset.revision),items:[...form.querySelectorAll('[name^=quantity_]')].map(input=>({variantId:input.name.slice(9),quantity:Number(input.value)})),codes:form.querySelector('[name=codes]').value.split(',').map(code=>code.trim()).filter(Boolean)});
 });
 form.querySelectorAll('[data-remove]').forEach(button=>button.addEventListener('click',()=>{form.querySelector('[name="quantity_'+button.dataset.remove+'"]').value='0';form.requestSubmit(form.querySelector('[value=update]'));}));
 form.querySelector('[data-clear-vouchers]')?.addEventListener('click',()=>{form.querySelector('[name=codes]').value='';form.requestSubmit(form.querySelector('[value=update]'));});
});
function fallback(img){if(img instanceof HTMLImageElement&&!img.dataset.fallback){img.dataset.fallback='true';img.src='/assets/product-placeholder.svg';}}
document.addEventListener('error',event=>fallback(event.target),true);
document.querySelectorAll('img').forEach(img=>{if(img.complete&&img.naturalWidth===0)fallback(img);});
document.addEventListener('focusin',event=>{
 if(event.target.matches('.product-rail .detail-button'))requestAnimationFrame(()=>{if(document.activeElement===event.target)event.target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});});
});

document.addEventListener('click',event=>{
 const button=event.target.closest('button');if(!button)return;
 if(button.dataset.open){opener=button;document.getElementById('shop-list').hidden=true;document.querySelectorAll('.product-detail').forEach(node=>node.hidden=true);const panel=document.getElementById(button.dataset.open);panel.hidden=false;panel.querySelector('[data-back]').focus();}
 if(button.hasAttribute('data-back')){document.querySelectorAll('.product-detail').forEach(node=>node.hidden=true);document.getElementById('shop-list').hidden=false;if(opener)opener.focus();}
 if(button.classList.contains('select-button')){const panel=button.closest('.product-detail');const chosen=panel.querySelector('input[type=radio]:checked:not(:disabled)');const qty=panel.querySelector('[name=quantity]');const note=panel.querySelector('.selection-status');
 if(!chosen||!qty.checkValidity()){note.textContent='Choose an available offer and quantity from 1 to 20.';return;}
 const selection={variantId:chosen.value,quantity:Number(qty.value)};panel.selectedOffer=selection;document.dispatchEvent(new CustomEvent('shopping:selection',{detail:selection}));note.textContent='Selected '+qty.value+' × '+chosen.dataset.title+'. Not added to a cart.';panel.querySelector('.add-button').hidden=false;const link=panel.querySelector('.direct-product');link.href='/product/'+encodeURIComponent(chosen.value);link.hidden=false;}
 if(button.classList.contains('add-button')&&!button.disabled&&!commerceBusy&&!original&&!recover.dataset.key){const panel=button.closest('.product-detail');if(!panel.selectedOffer)return;change({action:'add',key:button.dataset.key,items:[panel.selectedOffer],...(shop.dataset.revision?{expectedRevision:Number(shop.dataset.revision)}:{})});}
});
if(composer)composer.addEventListener('submit',async event=>{
 event.preventDefault();const send=composer.querySelector('button');if(send.disabled)return;const prompt=composer.querySelector('[name=prompt]');if(!prompt.reportValidity())return;
 send.disabled=true;status.textContent='Working on your message…';
 try{const response=await fetch('/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({prompt:prompt.value,csrf:composer.querySelector('[name=csrf]').value,...(composer.dataset.conversation?{conversationId:composer.dataset.conversation}:{})})});
 if(response.ok){const saved=await response.json().catch(()=>({}));if(saved.conversationId&&!composer.dataset.conversation)window.location.assign('/?c='+encodeURIComponent(saved.conversationId));else window.location.reload();return;}const value=await response.json().catch(()=>({}));status.textContent=value.error||'Chat could not finish. Direct shopping and recovery are still available.';}
 catch{status.textContent='Connection interrupted. Direct shopping and recovery are still available.';}finally{send.disabled=false;}
});
document.getElementById('prompt')?.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();composer.requestSubmit();}});
`;
