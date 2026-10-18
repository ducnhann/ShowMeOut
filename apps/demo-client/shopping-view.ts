import { z } from 'zod';
import type { AgentTurnResult } from './chat.ts';
import type { ChatMessage } from './journal.ts';
import { randomUUID } from 'node:crypto';
import { responseRevision } from './commerce.ts';
import type { ShoppingState } from './shopping-controller.ts';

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
  '<ul><li>Nothing is bought or paid here: selecting a product is separate from adding it to the retailer cart.</li><li>Your conversations are saved on this device for 24 hours. Use New chat to start another one.</li></ul></div></section>';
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
    (state?.unavailable ? '<p role="alert">Current shopping state is unavailable. Changes are disabled. Refresh to review confirmed state.' +
      (failure ? ' ' + escape(failure + failureStatus) + '.' : '') + '</p>' : '') +
    (state?.cart ? shoppingResource(state.cart, 'cart', disabled) : '<p>Your active cart is empty. Select an offer, then add it.</p>') +
    (state?.checkout ? shoppingResource(state.checkout, 'checkout', disabled) : '') +
    '<p id="commerce-status" role="status" aria-live="polite">' + (pending ? 'Outcome pending. Recover the original request before another change.' : '') + '</p>' +
    '<button id="recover-shopping" data-key="' + escape(state?.pending?.key) + '"' + (pending ? '' : ' hidden') + '>Recover original request</button></section>';
  const latest = [...messages].reverse().find(message => message.results?.length)?.results ?? [];
  const groups = catalogGroups(latest);
  const products = [...new Map(groups.flatMap(group => group.products).map(product => [product.id, product])).values()];
  const cards = groups.map(group => '<section class="query-group"><h3>' + escape(group.query) + '</h3><div class="product-rail" tabindex="0" role="region" aria-label="Products for ' + escape(group.query) + '">' +
    (group.products.map(product => { const first = product.variants[0]; return '<article class="product-card"><img src="' + escape(first?.image ?? '/assets/product-placeholder.svg') +
      '" alt="Synthetic illustration of ' + escape(product.title) + '"><div><h4>' + escape(product.title) + '</h4><p class="muted">' + escape(money(first?.price)) +
      '</p><button class="detail-button" data-open="detail-' + escape(product.id) + '">View options</button></div></article>'; }).join('') || '<p class="empty">No products returned. Send a new message to search again.</p>') + '</div></section>').join('');
  const details = products.map(product => '<section class="product-detail" id="detail-' + escape(product.id) + '" hidden><button class="back" data-back>← Back to shop</button><div class="detail-layout"><img class="detail-image" src="' +
    escape(product.variants[0]?.image ?? '/assets/product-placeholder.svg') + '" alt="Synthetic illustration"><div><p class="eyebrow">Synthetic catalog</p><h2>' + escape(product.title) +
    '</h2><p>Choose a known offer. Selection does not add to a cart.</p><fieldset class="offers"><legend>Size, colour and seller</legend>' + product.variants.map(variant =>
      '<label class="offer"><input type="radio" name="variant-' + escape(product.id) + '" value="' + escape(variant.id) + '" data-title="' + escape(variant.title) + '"' + (variant.selectable ? '' : ' disabled') +
      '><span><strong>' + escape(variant.options.map(option => option.label).join(' / ') || variant.title) + '</strong><small>' + escape(variant.seller ?? 'Seller not supplied') +
      ' · ' + escape(money(variant.price)) + ' · ' + escape(variant.availability ?? 'Availability unknown') + '</small><small>' +
      (variant.snapshotFresh === undefined ? 'Freshness not supplied' : variant.snapshotFresh ? 'Catalog snapshot · not reserved' : 'Stale snapshot') + '</small>' +
      (variant.delivery ? '<small>Delivery estimate: ' + escape(variant.delivery.minDays) + '–' + escape(variant.delivery.maxDays) + ' days · fee ' +
        escape(variant.delivery.feeMinor === null ? 'undetermined' : variant.price ? money({ amount: variant.delivery.feeMinor, currency: variant.price.currency }) : variant.delivery.feeMinor + ' (currency not supplied)') + ' · separate from cart totals</small>' : '') +
      '</span></label>').join('') + '</fieldset><label class="quantity">Quantity <input name="quantity" type="number" min="1" max="20" value="1" required></label><button class="select-button">Select offer</button><p class="selection-status" role="status"></p><button class="add-button" data-key="' + randomUUID() + '" hidden' + (disabled ? ' disabled' : '') + '>Add selected offer to cart</button><a class="direct-product" hidden>Continue in direct shopping →</a></div></div></section>').join('');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ShowMeOut · shopping assistant</title><style>' + shoppingStyles +
    '</style><script src="/assets/shopping.js" defer></script></head><body><a class="skip" href="#content">Skip to content</a><header><a class="brand" href="/"><span>SMO</span>ShowMeOut</a><nav><a href="/search?q=áo">Browse</a><a href="/shopping">Shopping & recovery</a></nav></header><div class="app-shell">' + sidebar + '<main id="content" tabindex="-1"><div id="chat-scroll" role="region" aria-label="Conversation and shopping results" tabindex="0"><div class="welcome"><p class="eyebrow">Your UCP shopping assistant</p><h1>A little help finding<br>your next favourite.</h1><p class="muted">Tell me what you’re looking for. Explore returned catalog offers.</p></div><section id="transcript" aria-label="Conversation">' + (messages.length ? '' : onboarding) +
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
  const totals = (body.totals ?? []).map((total: any) => '<p class="ledger"><span>' + escape(total.type) + '</span><span>' + escape(money({amount:total.amount,currency:body.currency})) + '</span></p>').join('');
  const lines = body.line_items.map((line: any) => '<div class="cart-line"><label>' + escape(line.item.title) + ' · ' + escape(money({amount:line.item.price,currency:body.currency})) +
    ' each <input name="quantity_' + escape(line.item.id) + '" aria-label="Quantity for ' + escape(line.item.title) + '" type="number" min="0" max="20" value="' + line.quantity + '" required' + (!editable ? ' disabled' : '') + '></label>' +
    (editable ? '<button type="button" data-remove="' + escape(line.item.id) + '">Remove item</button>' : '') + '</div>').join('');
  return '<article class="owned-resource"><h3>' + (kind === 'cart' ? 'Active cart' : 'Checkout · ' + escape(body.status)) + '</h3>' + messages + totals +
    '<form class="commerce-form" data-kind="' + kind + '" data-id="' + escape(body.id) + '" data-revision="' + escape(responseRevision(resource)) + '" data-key="' + randomUUID() + '"><fieldset' + (disabled || !editable ? ' disabled' : '') + '><legend>Retailer-confirmed items</legend>' + lines +
    (editable ? '<label>Voucher codes, separated by commas <input name="codes" maxlength="400" value="' + escape((body.discounts?.codes ?? []).join(',')) + '" placeholder="SAVE10"></label><div class="commerce-buttons"><button name="action" value="update">Update quantities and vouchers</button><button type="button" data-clear-vouchers>Remove vouchers</button><button name="action" value="cancel">Cancel ' + kind + '</button>' +
      (kind === 'cart' ? '<button name="action" value="checkout">Create checkout</button>' : '') + '</div>' : '') + '</fieldset></form>' +
    (kind === 'checkout' && body.status === 'requires_escalation' && body.continue_url ? '<p><a href="/shopping/handoff/' + escape(body.id) + '" target="_blank" rel="noopener noreferrer">Open retailer page to confirm purchase (new tab)</a><br><small>Close the retailer tab (Ctrl+W) to return here, then refresh retailer status.</small></p>' : '') +
    (body.status === 'completed' && body.order ? '<p role="status">Order placed: ' + escape(body.order.id) + '. No payment was collected.</p>' : '') +
    '<a href="/">Refresh retailer status / Back to shop</a></article>';
}

const shoppingStyles = `
:root{--paper:#F6F7F9;--surface:#FFFFFF;--ink:#14213D;--muted:#5B6678;--tag:#C8102E;--blue:#1D3FA8;--stripe-white:#FFFFFF;--line:#D5DAE3;--ok:#1E7A4F;--warn:#8A5A00;--warn-bg:#FFF3D6;--focus:#1D3FA8;--on-blue:#FFFFFF;--slab:#14213D;--slab-ink:#FFFFFF;--hover:#E9ECF2;
  --display:Bahnschrift,"DIN Alternate","Arial Narrow",system-ui,sans-serif;--body:"Segoe UI",system-ui,-apple-system,Roboto,sans-serif;color-scheme:light}
@media(prefers-color-scheme:dark){:root{color-scheme:dark;--paper:#0E1424;--surface:#161F36;--ink:#E7EBF4;--muted:#A0ABC0;--tag:#FF7A8C;--blue:#8DA8FF;--line:#2B3858;--ok:#5FD39A;--warn:#F2C25B;--warn-bg:#3A2D0B;--focus:#8DA8FF;--on-blue:#0E1424;--slab:#2A3A66;--slab-ink:#FFFFFF;--hover:#1D2844}}
*{box-sizing:border-box}
body{margin:0;height:100vh;height:100dvh;display:flex;flex-direction:column;overflow:hidden;background:var(--paper);color:var(--ink);font:15px/1.55 var(--body);overflow-wrap:anywhere}
a{color:var(--blue)}button,input,textarea{font:inherit;color:inherit}button{cursor:pointer}button:disabled,input:disabled{cursor:not-allowed;opacity:.55}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
header{flex:none;position:relative;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:20px 5vw 14px;border-bottom:1px solid var(--line)}
header::before{content:"";position:absolute;left:0;right:0;top:0;height:6px;background:repeating-linear-gradient(90deg,var(--tag) 0 18px,var(--stripe-white) 18px 36px,var(--blue) 36px 54px,var(--stripe-white) 54px 72px)}
.brand{white-space:nowrap;flex-shrink:0;display:flex;align-items:center;gap:10px;text-decoration:none;color:var(--ink);font:600 17px/1 var(--display)}.brand span{border:1.5px solid var(--ink);padding:4px 6px;font-size:13px;border-radius:3px}
nav{display:flex;gap:20px;font-size:13px}
.app-shell{flex:1;min-height:0;display:flex}
.sidebar{flex:none;width:260px;overflow-y:auto;border-right:1px solid var(--line);padding:14px 16px}.sidebar summary{cursor:pointer;font:600 13px/1.4 var(--display);color:var(--muted);padding:6px 0}.sidebar nav{display:block;font-size:inherit}.sidebar ul{list-style:none;margin:8px 0 0;padding:0}.sidebar li a{display:block;padding:8px 10px;border-radius:6px;font-size:13px;text-decoration:none;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sidebar li a:hover{background:var(--hover)}.sidebar li a[aria-current=page]{box-shadow:inset 3px 0 0 var(--blue);background:var(--hover);font-weight:600}.new-chat{margin:8px 0}.new-chat button{width:100%;text-align:left;background:transparent;color:var(--blue);border-color:var(--blue);font-weight:600}.sidebar p{font-size:13px}
main{flex:1;width:100%;min-width:0;min-height:0;max-width:820px;margin:0 auto;padding:0 24px;display:flex;flex-direction:column}
#chat-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior-y:contain;padding:28px 4px 8px 0}
.welcome{padding:8px 0 20px}.eyebrow{font-size:13px;color:var(--muted);margin:0}
h1{font:600 30px/1.15 var(--display);letter-spacing:0;margin:6px 0 10px}h2{font:600 17px/1.3 var(--display)}h3{font:600 13px/1.3 var(--body);margin:20px 0 8px;color:var(--muted)}h4{font:600 15px/1.3 var(--body);margin:0}
.muted,small{color:var(--muted)}
.message{margin:16px 0;display:flex;flex-direction:column;gap:2px;align-items:flex-start}.message-body{min-width:0;max-width:70ch}.message p{margin:0;white-space:pre-wrap}.speaker{font:600 13px/1.4 var(--display);color:var(--blue)}
.user{align-items:flex-end}.user .speaker{display:none}.user p{background:var(--slab);color:var(--slab-ink);padding:10px 14px;border-radius:6px 6px 0 6px}
.catalog-activity{margin-bottom:8px;border-left:3px solid var(--line);padding:0 10px;font-size:13px}.catalog-activity summary{cursor:pointer;padding:6px 0;color:var(--muted)}.activity-count{margin-left:8px;font-variant-numeric:tabular-nums}.catalog-activity ul{list-style:none;margin:0;padding:0 0 6px;max-height:12rem;overflow-y:auto}.activity-row{display:flex;flex-wrap:wrap;gap:4px 10px;padding:6px 0;border-top:1px dotted var(--line);align-items:baseline}.activity-kind{font-weight:600;min-width:6.5em}.activity-label{flex:1;min-width:6em}.activity-result{color:var(--muted);white-space:nowrap;font-variant-numeric:tabular-nums}
.onboarding{margin:4px 0 16px;border-left:3px solid var(--blue);padding:2px 0 2px 14px;display:flex;flex-direction:column;gap:2px}.onboarding .message-body{max-width:70ch}.onboarding p{margin:0 0 10px}.onboarding ul{margin:0;padding-left:18px;font-size:13px;color:var(--muted)}
.shop-heading{display:flex;align-items:baseline;justify-content:space-between;gap:12px;border-bottom:1px solid var(--line)}.shop-heading h2{margin:8px 0}.shop-heading span{font-size:13px;color:var(--muted)}
#shop-block{margin-top:18px}
.product-rail{display:flex;gap:12px;overflow-x:auto;padding:8px 2px 14px;scroll-padding-inline:16px;overscroll-behavior-x:contain}
.product-card{position:relative;flex:0 0 clamp(160px,44vw,200px);background:var(--surface);border:1px solid var(--line);border-radius:4px;box-shadow:0 1px 0 var(--line);padding:12px;display:flex;flex-direction:column;gap:10px;min-width:0}
.product-card img{width:100%;height:120px;object-fit:contain;flex:none}
.product-card>div{min-width:0;display:flex;flex-direction:column;align-items:flex-start;flex:1}
.product-card h4{min-height:2.6em;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.product-card p{width:100%;margin:8px 0;padding-top:8px;border-top:1px dashed var(--line);font:600 20px/1.2 var(--display);color:var(--tag);font-variant-numeric:tabular-nums}
.product-card .detail-button{margin-top:auto}
button{border:1px solid var(--line);border-radius:6px;padding:8px 12px;background:var(--surface);color:var(--ink)}button:hover:not(:disabled){border-color:var(--blue)}
.detail-button{font-size:13px;padding:5px 10px;color:var(--blue);border-color:var(--blue)}.back{margin:12px 0;border:0;background:transparent;padding:8px 0;color:var(--blue)}
.detail-layout{display:grid;grid-template-columns:220px minmax(0,1fr);gap:24px;background:var(--surface);padding:20px;border:1px solid var(--line);border-radius:4px}.detail-image{width:100%;max-height:280px;object-fit:contain}.product-detail h2{font-size:22px;margin:10px 0}.product-detail p{font-size:15px}
.offers{border:0;padding:0;min-width:0}.offers legend{font-size:13px;color:var(--muted);margin:10px 0}.offer{display:flex;gap:10px;padding:10px;border:1px solid var(--line);border-radius:6px;margin-bottom:8px}.offer input{accent-color:var(--blue)}.offer strong{font-size:15px}.offer small{display:block;font-size:13px;margin-top:3px}.offer:has(input:checked){border-color:var(--blue);background:var(--hover)}.quantity{display:flex;align-items:center;gap:12px;font-size:15px;margin:14px 0}.quantity input{width:65px;padding:5px;border:1px solid var(--line);border-radius:6px;background:var(--surface)}.select-button{background:var(--blue);color:var(--on-blue);border-color:var(--blue);font-weight:600}.direct-product{font-size:13px}.selection-status{color:var(--ok)}
#composer{flex:none;margin:0;z-index:3;background:var(--paper);padding:10px 0 6px;border-top:1px solid var(--line)}#composer>label{font-size:13px;display:block;margin-bottom:6px;color:var(--muted)}.composer-box{display:flex;gap:8px;align-items:flex-end;background:var(--surface);border:1px solid var(--line);border-radius:6px;padding:10px}.composer-box:focus-within{border-color:var(--blue)}.composer-box textarea{width:100%;min-width:0;resize:vertical;border:0;background:transparent;max-height:180px;padding:4px}.composer-box textarea:focus-visible{outline:0}.composer-box button{background:var(--blue);color:var(--on-blue);border-color:var(--blue);flex:none;width:36px;height:36px;padding:0;border-radius:6px;font-size:20px}#composer small{font-size:13px;display:block;margin-top:6px}#chat-status{font-size:13px;margin:6px 0}
.notice{padding:10px 12px;background:var(--warn-bg);color:var(--warn);border-left:3px solid var(--warn);font-size:13px}
footer{flex:none;font-size:13px;color:var(--muted);padding:4px 5vw;border-top:1px solid var(--line)}.skip{position:absolute;left:-9999px}.skip:focus{left:12px;top:8px;background:var(--surface);padding:6px;z-index:5}[hidden]{display:none!important}
#shopping-state{margin-top:24px;border-top:1px solid var(--line)}#shopping-state .shop-heading{flex-wrap:wrap}#shopping-state a{font-size:13px}#shopping-state [role=alert]{color:var(--tag);font-weight:600}
.owned-resource{border-top:1px solid var(--line);padding:12px 0;margin:8px 0}.owned-resource h3{margin:0 0 6px;color:var(--ink)}.owned-resource>p{margin:2px 0}
.ledger{display:flex;gap:6px;align-items:baseline;margin:2px 0;font-variant-numeric:tabular-nums}.ledger::before{content:"";order:1;flex:1;border-bottom:1px dotted var(--muted);transform:translateY(-3px)}.ledger span:last-child{order:2;font-family:var(--display);font-weight:600}
.commerce-form fieldset{min-width:0;border:0;padding:0;margin:0}.commerce-form legend{font-size:13px;color:var(--muted);padding:0}.commerce-form input{max-width:100%;padding:6px;border:1px solid var(--line);border-radius:6px;background:var(--surface)}.commerce-form label{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}.cart-line{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}.cart-line input{width:70px}.commerce-buttons{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.commerce-buttons button[value=checkout]{background:var(--blue);color:var(--on-blue);border-color:var(--blue);font-weight:600}
@media(max-width:800px){.app-shell{flex-direction:column}.sidebar{width:auto;border-right:0;border-bottom:1px solid var(--line);max-height:34vh;padding:4px 14px}}
@media(max-width:600px){header{padding:16px 14px 10px;align-items:flex-start}.brand{font-size:15px}nav{gap:10px;flex-wrap:wrap;justify-content:flex-end}main{padding:0 14px}#chat-scroll{padding-top:12px}.welcome{padding:4px 0 10px}h1{font-size:22px}.detail-layout{grid-template-columns:1fr;padding:14px}.detail-image{height:160px}.shop-heading span{max-width:90px;text-align:right}.product-card img{height:104px}.commerce-form label{flex-direction:column;align-items:stretch}.cart-line label{flex-direction:row}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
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
 if(action==='checkout'&&form.dataset.dirty){commerceStatus.textContent='Update quantities and vouchers before creating checkout.';return;}
 change({action,key:form.dataset.key,kind:form.dataset.kind,id:form.dataset.id,expectedRevision:Number(form.dataset.revision),items:[...form.querySelectorAll('[name^=quantity_]')].map(input=>({variantId:input.name.slice(9),quantity:Number(input.value)})),codes:form.querySelector('[name=codes]').value.split(',').map(code=>code.trim()).filter(Boolean)});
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
