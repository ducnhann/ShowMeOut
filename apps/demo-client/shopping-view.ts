import { z } from 'zod';
import type { AgentTurnResult } from './chat.ts';
import type { ChatMessage } from './journal.ts';
import { randomUUID } from 'node:crypto';
import { responseRevision } from './commerce.ts';
import { guestIdleMinutes } from '../../packages/contracts/guest-session.ts';
import { checkoutsOf, type ShoppingState } from './shopping-controller.ts';
import { photoKeyPattern, productPhotos } from '../../packages/contracts/product-photos.ts';
import { shopCategoryLabels, shopCategoryNames } from '../../packages/contracts/product-art.ts';

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const price = z.object({ amount: z.number().int().nonnegative(), currency: z.string() });
const option = z.object({ name: z.string(), label: z.string() });
const variantSchema = z.object({ id: z.string(), title: z.string(), price: price.optional(), options: z.array(option).optional(),
  seller: z.object({ name: z.string().optional() }).optional(), availability: z.object({ available: z.boolean().optional(), status: z.string().optional() }).optional(),
  metadata: z.record(z.string(), z.unknown()).optional() });
const productSchema = z.object({ id: z.string(), title: z.string(), variants: z.array(variantSchema).optional() });
const extensionSchema = z.object({ category: z.enum(['tops','bottoms','dresses','socks','shoes','accessories']).optional(), snapshotFresh: z.boolean().optional(),
  // The name of a photograph this client also ships; it is shown from this client's own origin, never fetched from the retailer.
  // A name this client does not ship is dropped (not a parse failure), so the offer keeps its other facts and its illustration.
  photo: z.string().max(80).regex(photoKeyPattern).refine(value => productPhotos.has(value)).optional().catch(undefined),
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
        const color = options.find(option => /^(color|colour|mau|m\u00e0u)$/i.test(option.name))?.label;
        return { id: variant.id, title: variant.title, price: variant.price, options, seller: variant.seller?.name,
          availability: variant.availability?.status, snapshotFresh: facts.snapshotFresh, delivery: facts.delivery,
          selectable: variant.availability?.available === true && Boolean(variant.price) && facts.snapshotFresh !== false,
          photo: Boolean(facts.photo),
          image: facts.photo ? '/assets/photos/' + facts.photo + '.jpg' :
            facts.category ? '/assets/product-art.svg?category=' + facts.category + '&color=' + encodeURIComponent(color ?? '') : '/assets/product-placeholder.svg' };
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

const money = (value?: z.infer<typeof price>) => value ? value.amount.toLocaleString('en-US') + ' ' + value.currency : 'Price unavailable';
const failureSteps = { profile: 'UCP profile', shopping_session: 'Shopping session', active_cart: 'Active cart', checkout: 'Checkout state', shopping_state: 'Shopping state' } as const;
const failureCategories = { http_error: 'returned an HTTP error', invalid_response: 'returned an invalid response', invalid_profile: 'could not be negotiated', request_failed: 'request failed' } as const;
export type ConversationList = { conversations: { id: string; title: string }[]; selected?: string };
const onboarding = '<section class="onboarding" aria-label="Welcome"><span class="speaker">SMO</span><div class="message-body"><p><strong>Welcome to ShowMeOut.</strong> I am your synthetic shopping assistant. Ask for a product or category, for example “a blue shirt”, “running shoes under 500.000 VND”, or “a gift for my mother”, and I will search the catalog and show product cards you can open.</p>' +
  '<ul><li>Nothing is bought or paid here: Add to cart puts an offer in the retailer cart, and you confirm each order on the shop\'s own page.</li><li>As a guest, your conversations and cart last until you close the browser or stay inactive for ' + guestIdleMinutes() + ' minutes. Use New chat to start another one.</li></ul></div></section>';
// A chat link from an ended guest session: one short line and one button to start over, in the shop's own look.
export function endedConversationPage() {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chat ended · ShowMeOut</title><style>' +
    ':root{color-scheme:light;--ink:#222624;--muted:#69716a;--line:#dce1d9;--paper:#f7f8f4;--yellow:#eeef79}*{box-sizing:border-box}' +
    'body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:16px;background:var(--paper);color:var(--ink);font:16px/1.5 "Segoe UI",system-ui,sans-serif}' +
    '.ended{width:100%;max-width:360px;background:white;border:1px solid var(--line);border-radius:18px;box-shadow:0 8px 24px rgba(34,38,36,.06);padding:32px 24px;text-align:center}' +
    '.mark{display:inline-block;background:var(--yellow);padding:6px 9px;border-radius:8px;font-size:12px;font-weight:650;margin-bottom:18px}h1{font-size:20px;font-weight:600;margin:0 0 6px}' +
    'p{margin:0 0 22px;color:var(--muted);font-size:14px}a.start{display:block;background:var(--ink);color:white;text-decoration:none;font-weight:600;padding:12px 16px;border-radius:12px}' +
    'a.start:focus-visible{outline:3px solid #566e40;outline-offset:3px}</style></head><body><main class="ended"><span class="mark">SMO</span><h1>This chat has ended</h1>' +
    '<p>Start a new chat to keep shopping.</p><a class="start" href="/">Start a new chat</a></main></body></html>';
}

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
  const checkouts = [...checkoutsOf(state ?? {})].reverse();
  const items = (state?.cart?.body.line_items ?? []) as any[];
  const count = items.reduce((sum: number, line: any) => sum + Number(line.quantity ?? 0), 0);
  const shopCount = sellerGroups(items).length;
  // The cart is one card: a header with the item count, one block per shop, totals and actions, then the checkouts waiting for
  // confirmation (one per shop, each with its own retailer page).
  const commerce = '<section id="shopping-state" class="cart-card" aria-labelledby="cart-title" data-csrf="' + escape(csrf) + '" data-revision="' + escape(revision) + '">' +
    '<div class="cart-head"><span class="cart-icon" aria-hidden="true">' + bagIcon + '</span><div class="cart-heading"><h2 id="cart-title">Your retailer cart</h2><p>' +
    (count ? count + (count === 1 ? ' item' : ' items') + (shopCount > 1 ? ' from ' + shopCount + ' shops' : '') : 'No items yet') +
    '</p></div>' + policyButton() + '<a class="cart-refresh" href="/">Refresh status</a></div>' +
    (state?.summary ? '<p class="cart-note" role="status">' + escape(state.summary) + '</p>' : '') +
    (shopCount > 1 ? '<p class="cart-note">Your cart has items from ' + shopCount + ' shops. Check out one shop on its own (the other shops stay in the cart), or all shops at once with one confirmation page per shop.</p>' : '') +
    (state?.unavailable && failureInfo?.step === 'shopping_session' && status === 401 ? '<p class="cart-alert" role="alert">Your guest shopping session ended after ' +
      guestIdleMinutes() + ' minutes without activity, so its cart was cleared. Refresh the page to start a new session.</p>' :
      state?.unavailable ? '<p class="cart-alert" role="alert">Current shopping state is unavailable. Changes are disabled. Refresh to review confirmed state.' +
      (failure ? ' ' + escape(failure + failureStatus) + '.' : '') + '</p>' : '') +
    (state?.cart && items.length ? shoppingResource(state.cart, 'cart', disabled) :
      '<div class="cart-empty"><p><strong>Your cart is empty.</strong></p><p>Open a product card and press Add to cart on the offer you want.</p></div>') +
    // After "Check out only <shop>", the page shows that shop's checkout alone (see the script): its page, or back to the cart or the shop.
    '<div class="focus-bar" hidden><p class="focus-note"></p><div class="commerce-buttons"><button type="button" class="secondary" data-focus-cart>Back to cart</button><button type="button" class="link" data-focus-shop>Back to shop</button></div></div>' +
    (checkouts.length ? '<div class="checkouts"><h3 class="split-note">' + (checkouts.length > 1 ? 'Your order is split into ' + checkouts.length +
      ' parts, one confirmation page per shop. Confirm each page in turn.' : 'Checkout') + '</h3>' +
      checkouts.map(checkout => shoppingResource(checkout, 'checkout', disabled)).join('') + grandTotal(checkouts) +
      (items.length ? '<p class="remaining-note">The rest is still in your cart. <a class="remaining-cart" href="#cart-remaining">View remaining cart</a></p>' : '') + '</div>' : '') +
    '<p id="commerce-status" role="status" aria-live="polite">' + (pending ? 'Outcome pending. Recover the original request before another change.' : '') + '</p>' +
    '<button id="recover-shopping" data-key="' + escape(state?.pending?.key) + '"' + (pending ? '' : ' hidden') + '>Recover original request</button></section>' + policyDialog;
  const latest = [...messages].reverse().find(message => message.results?.length)?.results ?? [];
  const groups = catalogGroups(latest);
  const products = [...new Map(groups.flatMap(group => group.products).map(product => [product.id, product])).values()];
  const cards = groups.map(group => '<section class="query-group"><h3>' + escape(group.query) + '</h3><div class="product-rail" tabindex="0" role="region" aria-label="Products for ' + escape(group.query) + '">' +
    (group.products.map(product => { const first = product.variants[0]; return '<article class="product-card"><img src="' + escape(first?.image ?? '/assets/product-placeholder.svg') +
      '" loading="lazy" alt="' + (first?.photo ? 'Photograph of ' : 'Synthetic illustration of ') + escape(product.title) + '"><div><h4>' + escape(product.title) + '</h4><p class="muted">' + escape(money(first?.price)) +
      '</p>' + quickAdd(product, disabled) + '<button class="detail-button" data-open="detail-' + escape(product.id) + '">Other sizes and sellers <span aria-hidden="true">↗</span></button></div></article>'; }).join('') || '<p class="empty">No products returned. Send a new message to search again.</p>') + '</div></section>').join('');
  const details = products.map(product => productDetail(product, disabled)).join('');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ShowMeOut · shopping assistant</title><style>' + shoppingStyles +
    '</style><script src="/assets/shopping.js" defer></script></head><body><a class="skip" href="#content">Skip to content</a><header><a class="brand" href="/"><span>SMO</span>ShowMeOut</a><nav><a class="cart-badge" href="#shopping-state" aria-label="Cart' + (count ? ', ' + count + (count === 1 ? ' item' : ' items') : '') + '">Cart' + (count ? ' <span class="count">' + count + '</span>' : '') + '</a><a href="/search?q=tee">Browse</a><a href="/shopping">Shopping & recovery</a></nav></header><div class="app-shell">' + sidebar + '<main id="content" tabindex="-1"><div id="chat-scroll" role="region" aria-label="Conversation and shopping results" tabindex="0"><div class="welcome"><p class="eyebrow">YOUR UCP SHOPPING ASSISTANT</p><h1>A little help finding<br>your next favourite.</h1><p class="muted">Tell me what you’re looking for. Explore returned catalog offers.</p></div><section id="transcript" aria-label="Conversation">' + (messages.length ? '' : onboarding) +
    messages.map(message => '<article class="message ' + (message.role === 'user' ? 'user' : 'assistant') + '"><span class="speaker">' + (message.role === 'user' ? 'You' : 'SMO') +
      '</span><div class="message-body">' + (message.role === 'model' ? catalogActivity(message.results ?? []) : '') + '<p>' + escape(message.text) + '</p></div></article>').join('') + typingIndicator + '</section>' +
    '<section id="shop-block" aria-label="Shopping results"' + (groups.length ? '' : ' hidden') + '><div class="shop-heading"><h2>From the catalog</h2><span>Synthetic offers</span></div><div id="shop-list">' + cards + '</div>' + details + '</section>' + commerce +
    (pending ? '<p class="notice" role="status">A shopping request is pending. <a href="/shopping">Recover the original request</a>.</p>' : '') +
    (!available || !csrf ? '<p class="notice" role="status">Chat is unavailable. You can still <a href="/search?q=tee">browse products</a> and <a href="/shopping">use shopping & recovery</a>.</p>' : '') +
    '</div><form id="composer" method="post" action="/chat"' + (history?.selected ? ' data-conversation="' + escape(history.selected) + '"' : '') + '><input type="hidden" name="csrf" value="' + escape(csrf) + '"><div class="composer-tools"><label for="prompt">What are you looking for?</label>' + categoryPicker(Boolean(csrf)) + '</div><div class="composer-box"><textarea id="prompt" name="prompt" maxlength="1000" rows="2" placeholder="A blue shirt and a pair of jeans…" required' + (!available || !csrf ? ' disabled' : '') +
    '></textarea><button type="submit" aria-label="Send message"' + (!available || !csrf ? ' disabled' : '') + '>' + sendIcon + '</button></div><p id="chat-status" role="status" aria-live="polite"></p><small>Synthetic shopping. No payment collected.</small></form></main></div><footer>Powered by your independent UCP client</footer></body></html>';
}

type Product = ReturnType<typeof catalogGroups>[number]['products'][number];
type Variant = Product['variants'][number];
const SHOPS_PER_PAGE = 5;
const colorOption = /^(color|colour|mau|màu)$/i, sizeOption = /^(size|cỡ|kích cỡ)$/i;
// The shops that sell a product, in the order the search returned them. Only when every offer names its shop and there are at least two
// does the detail start with the shop list; a product with one shop (or offers without a shop) goes straight to its options.
function shopsOf(variants: Variant[]) {
  if (!variants.length || variants.some(variant => !variant.seller)) return [];
  const shops = new Map<string, Variant[]>();
  for (const variant of variants) shops.set(variant.seller!, [...(shops.get(variant.seller!) ?? []), variant]);
  return [...shops].map(([name, rows]) => ({ name, rows }));
}
const plural = (count: number, word: string) => count + ' ' + word + (count === 1 ? '' : 's');
const days = (variant: Variant) => variant.delivery ? 'Delivery ' + variant.delivery.minDays + '–' + variant.delivery.maxDays + ' days' +
  (variant.delivery.feeMinor === null ? ' · fee undetermined' : variant.delivery.feeMinor === 0 ? ' · free' : variant.price ? ' · fee ' + money({ amount: variant.delivery.feeMinor, currency: variant.price.currency }) : '') : '';
function shopRow(shop: ReturnType<typeof shopsOf>[number], index: number) {
  const sellable = shop.rows.filter(variant => variant.selectable && variant.price);
  const amounts = sellable.map(variant => variant.price!.amount), low = Math.min(...amounts), high = Math.max(...amounts);
  const cheapest = sellable.find(variant => variant.price!.amount === low) ?? shop.rows[0]!;
  const labels = (pattern: RegExp) => new Set(shop.rows.flatMap(variant => variant.options.filter(option => pattern.test(option.name)).map(option => option.label)));
  const colors = labels(colorOption), sizes = labels(sizeOption);
  const facts = [colors.size ? plural(colors.size, 'colour') : '', sizes.size ? plural(sizes.size, 'size') : ''].filter(Boolean).join(' · ');
  const price = sellable.length ? (low !== high ? 'From ' : '') + money({ amount: low, currency: sellable[0]!.price!.currency }) : 'Not available';
  const summary = [shop.name, price, days(cheapest), facts].filter(Boolean).join(', ');
  return '<div class="shop-row' + (sellable.length ? '' : ' off') + '" role="listitem" data-page="' + Math.floor(index / SHOPS_PER_PAGE) + '"' + (index >= SHOPS_PER_PAGE ? ' hidden' : '') + '>' +
    '<span class="shop-avatar" aria-hidden="true">' + escape(shop.name.trim().charAt(0).toUpperCase() || '?') + '</span><span class="shop-info"><strong>' + escape(shop.name) + '</strong>' +
    (days(cheapest) ? '<small>' + escape(days(cheapest)) + '</small>' : '') + (facts ? '<small>' + escape(facts) + '</small>' : '') + '</span><span class="shop-price">' + escape(price) + '</span>' +
    (sellable.length ? '<button class="shop-choose" data-shop-pick="' + escape(shop.name) + '" aria-label="Choose shop ' + escape(summary) + '">Choose</button>' :
      '<button class="shop-choose" disabled aria-label="' + escape(summary) + ', not available">Not available</button>') + '</div>';
}
// Marketplace style, in two steps: first the shops that sell the product (every shop is listed, five to a page), then the chosen shop's own colours and sizes.
function productDetail(product: Product, disabled: boolean) {
  const shops = shopsOf(product.variants), multi = shops.length > 1;
  const open = product.variants.filter(variant => variant.selectable && variant.price).map(variant => variant.price!);
  const lowest = open.length ? Math.min(...open.map(entry => entry.amount)) : undefined;
  const shopStep = multi ? '<div class="shop-step"><h3 class="step-title" tabindex="-1">Choose a shop</h3><p class="muted shop-count">' + plural(shops.length, 'shop') + ' sell this' +
    (lowest !== undefined ? ' · from ' + escape(money({ amount: lowest, currency: open[0]!.currency })) : '') + '. Each shop has its own colours, sizes and price.</p>' +
    '<div class="shop-list" role="list" aria-label="Shops selling ' + escape(product.title) + '">' + shops.map(shopRow).join('') + '</div>' +
    '<p class="shop-range muted" role="status"></p><nav class="pager" aria-label="Shop pages" data-pager hidden></nav>' +
    '<p class="muted">All shops that carry this product are listed.</p></div>' : '';
  const offers = product.variants.map(variant =>
    '<div class="offer" role="listitem" data-shop="' + escape(variant.seller ?? '') + '"><span class="offer-info"><strong>' + escape(variant.options.map(option => option.label).join(' / ') || variant.title) + '</strong><small>' +
    (multi ? '' : escape(variant.seller ?? 'Seller not supplied') + ' · ') + escape(money(variant.price)) + ' · ' + escape(variant.availability ?? 'Availability unknown') + '</small><small>' +
    (variant.snapshotFresh === undefined ? 'Freshness not supplied' : variant.snapshotFresh ? 'Catalog snapshot · not reserved' : 'Stale snapshot') + '</small>' +
    (variant.delivery ? '<small>Delivery estimate: ' + escape(variant.delivery.minDays) + '–' + escape(variant.delivery.maxDays) + ' days · fee ' +
      escape(variant.delivery.feeMinor === null ? 'undetermined' : variant.price ? money({ amount: variant.delivery.feeMinor, currency: variant.price.currency }) : variant.delivery.feeMinor + ' (currency not supplied)') + ' · separate from cart totals</small>' : '') +
    '</span><button class="add-button" data-variant="' + escape(variant.id) + '" data-title="' + escape(variant.title) + '" data-key="' + randomUUID() + '" aria-label="Add ' + escape(variant.title) + ' to cart"' +
    (disabled || !variant.selectable ? ' disabled' : '') + '>Add to cart</button></div>').join('');
  const optionStep = '<div class="option-step"' + (multi ? ' hidden' : '') + '>' +
    (multi ? '<div class="shop-bar"><span>Sold by <strong tabindex="-1"></strong></span><button type="button" data-shop-change>Change shop</button></div><p>Pick the colour and size you want from this shop: Add to cart puts it in the retailer cart straight away.</p>' :
      '<p>Pick the size, colour and seller you want: Add to cart puts it in the retailer cart straight away.</p>') +
    '<label class="quantity">Quantity <input name="quantity" type="number" min="1" max="20" value="1" required></label><div class="offers" role="list" aria-label="' + (multi ? 'Colour and size' : 'Size, colour and seller') + '">' + offers +
    '</div><p class="selection-status" role="status"></p></div>';
  return '<section class="product-detail" id="detail-' + escape(product.id) + '"' + (multi ? ' data-shops="' + shops.length + '" data-page="0"' : '') + ' hidden><button class="back" data-back>← Back to shop</button><div class="detail-layout"><img class="detail-image" src="' +
    escape(product.variants[0]?.image ?? '/assets/product-placeholder.svg') + '" alt="' + (product.variants[0]?.photo ? 'Photograph of ' + escape(product.title) : 'Synthetic illustration') + '"><div><p class="eyebrow">SYNTHETIC CATALOG</p><h2>' + escape(product.title) + '</h2>' + shopStep + optionStep + '</div></div></section>';
}
// A product card adds its first offer that can be bought (quantity 1) in one click and says which offer that is; the detail
// lists every other size, colour and seller, each with its own Add to cart.
function quickAdd(product: ReturnType<typeof catalogGroups>[number]['products'][number], disabled: boolean) {
  const offer = product.variants.find(variant => variant.selectable);
  if (!offer) return '<p class="muted quick-none">No offer can be added right now.</p>';
  const label = [offer.options.map(option => option.label).join(' / '), offer.seller].filter(Boolean).join(' · ');
  return '<button class="add-button quick-add" data-variant="' + escape(offer.id) + '" data-title="' + escape(offer.title) + '" data-key="' + randomUUID() + '" aria-label="Add ' + escape(offer.title) + ' to cart"' +
    (disabled ? ' disabled' : '') + '>Add to cart</button><small class="quick-offer">' + escape(label) + ' · ' + escape(money(offer.price)) + '</small>';
}
const statusLabels: Record<string, string> = { requires_escalation: 'Waiting for your confirmation', completed: 'Order placed', incomplete: 'Expired', canceled: 'Canceled' };
const totalLabels: Record<string, string> = { subtotal: 'Subtotal', discount: 'Discount', total: 'Total' };
// A drawn arrow, not the "↑" character: a glyph sits wherever its font puts it inside the line, so it never looks centred in a circle.
const sendIcon = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg>';
const bagIcon ='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/></svg>';
function shoppingResource(resource: NonNullable<ShoppingState['cart']>, kind: 'cart'|'checkout', disabled: boolean) {
  const body = resource.body;
  const cart = kind === 'cart';
  const editable = cart || body.status === 'requires_escalation';
  const amount = (value: number) => escape(money({amount:value,currency:body.currency}));
  const messages = (body.messages ?? []).map((message: any) => '<p class="cart-msg">' + escape(message.content) + '</p>').join('');
  const line = (line: any) => '<div class="cart-line"><div class="line-info"><span class="line-title">' + escape(line.item.title) + '</span><span class="line-unit">' +
    amount(line.item.price) + ' each</span></div>' +
    (cart ? '<input class="line-qty" name="quantity_' + escape(line.item.id) + '" aria-label="Quantity for ' + escape(line.item.title) + '" type="number" min="0" max="20" value="' + line.quantity + '" required>' :
      '<span class="line-qty-read">× ' + escape(line.quantity) + '</span>') +
    '<span class="line-total">' + amount(line.item.price * line.quantity) + '</span>' +
    (cart ? '<button type="button" class="line-remove" data-remove="' + escape(line.item.id) + '" aria-label="Remove ' + escape(line.item.title) + '">×</button>' : '') + '</div>';
  // The bill is split per shop (seller): one block per shop; with several shops in the cart each block has its own checkout.
  const shops = sellerGroups(body.line_items);
  const shop = shops.length === 1 && shops[0]!.name ? shops[0]!.name : undefined;
  // A checkout is one shop already (named in its head), so its lines are listed without a shop block.
  const groups = !cart ? '<div class="checkout-lines">' + body.line_items.map(line).join('') + '</div>' : shops.map(group => '<section class="shop-group"' + (group.id ? ' data-seller="' + escape(group.id) + '" data-shop="' + escape(group.name ?? 'this shop') + '"' : '') + '><div class="shop-head"><span class="shop-mark" aria-hidden="true">' +
    escape([...(group.name ?? 'Shop').trim()][0]?.toUpperCase() ?? 'S') + '</span><h4>' + escape(group.name ?? 'Retailer') + '</h4>' +
    (shops.length > 1 ? '<span class="shop-subtotal">Shop subtotal: ' + amount(group.lines.reduce((sum: number, entry: any) => sum + entry.item.price * entry.quantity, 0)) + '</span>' : '') +
    '</div>' + group.lines.map(line).join('') +
    (cart && shops.length > 1 && group.id ? '<button class="primary shop-checkout" name="action" value="checkout:' + escape(group.id) + '">Check out only ' + escape(group.name ?? 'this shop') + '</button>' : '') +
    '</section>').join('');
  const total = (body.totals ?? []).find((entry: any) => entry.type === 'total')?.amount;
  const totals = '<dl class="cart-totals">' + (body.totals ?? []).map((entry: any) => '<div class="total-' + escape(entry.type) + '"><dt>' + escape(totalLabels[entry.type] ?? entry.type) +
    '</dt><dd>' + amount(entry.amount) + '</dd></div>').join('') + '</dl>';
  const codes = escape((body.discounts?.codes ?? []).join(','));
  // Every checkout offers the shop's shipping, returns and contact text (read from the retailer on demand, see the policy dialog).
  const head = cart ? '' : '<div class="checkout-head"><h4>Checkout' + (shop ? ' · ' + escape(shop) : '') + '</h4><span class="pill pill-' + escape(body.status) + '">' +
    escape(statusLabels[body.status] ?? body.status) + '</span>' + policyButton(shop) + '</div>';
  const sellerId = !cart && shops.length === 1 ? shops[0]!.id : undefined;
  return '<article class="owned-resource ' + (cart ? 'cart-body" id="cart-remaining' : 'checkout-card"' + (sellerId ? ' data-seller="' + escape(sellerId) + '" data-shop="' + escape(shop ?? 'this shop') + '"' : '') +
    ' data-status="' + escape(body.status) + '" data-id="' + escape(body.id)) + '">' + head + messages +
    '<form class="commerce-form" data-kind="' + kind + '" data-id="' + escape(body.id) + '" data-revision="' + escape(responseRevision(resource)) + '" data-key="' + randomUUID() + '"><fieldset' + (disabled || !editable ? ' disabled' : '') + '><legend class="sr">Retailer-confirmed items' + (cart && shop ? ' from ' + escape(shop) : '') + '</legend>' +
    groups + totals +
    (cart ? '<div class="voucher"><label for="codes-' + escape(body.id) + '">Voucher codes</label><div class="voucher-row"><input id="codes-' + escape(body.id) + '" name="codes" maxlength="400" value="' + codes + '" placeholder="SAVE10"><button type="button" class="link" data-clear-vouchers>Remove vouchers</button></div></div>' +
      '<div class="commerce-buttons"><button class="secondary" name="action" value="update">Update quantities and vouchers</button><button class="link danger" name="action" value="cancel">Cancel cart</button>' +
      (shops.length <= 1 ? '<button class="primary" name="action" value="checkout">Create checkout' + (total !== undefined ? ' · ' + amount(total) : '') + '</button>' :
        shops.every(group => group.id) ? '<button class="primary" name="action" value="checkout_all">Check out all ' + shops.length + ' shops' + (total !== undefined ? ' · ' + amount(total) : '') + '</button>' : '') + '</div>' :
      '<input type="hidden" name="codes" value="' + codes + '">' + (editable ? '<div class="commerce-buttons"><button class="link danger" name="action" value="cancel">Cancel checkout</button></div>' : '')) +
    '</fieldset></form>' +
    (kind === 'checkout' && body.status === 'requires_escalation' && body.continue_url ? '<p class="handoff"><a href="/shopping/handoff/' + escape(body.id) + '" class="cta-link" target="_blank" rel="noopener noreferrer">Open ' + (shop ? escape(shop) + ' · ' : '') + 'retailer page to confirm purchase (new tab)</a><small>Close the retailer tab (Ctrl+W) to return here, then refresh retailer status.</small></p>' : '') +
    (body.status === 'completed' && body.order ? '<p class="order-done" role="status">Order placed: ' + escape(body.order.id) + '. No payment was collected.</p>' : '') +
    '</article>';
}

// Shown the moment a message is sent: the shopper's own line appears at once (their message was received) and this bubble says the
// assistant is working on the answer. The dots are decoration; the sentence inside is what a screen reader announces.
const typingIndicator = '<article class="message assistant typing" id="typing-indicator" hidden><span class="speaker">SMO</span>' +
  '<div class="message-body"><p class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></p>' +
  '<p class="sr" role="status" aria-live="polite">Your message was received. The assistant is replying.</p></div></article>';

// The shop's categories, as the retailer feed names them (the catalog matches these words whole). The Category button opens a
// popup of checkboxes; Apply shows that category's products at once (POST /catalog/browse) and keeps the filter on later chat
// searches until Clear. The picker works without the model, so it stays usable while chat is unavailable.
export const shopCategories = shopCategoryNames.map(name => [name, shopCategoryLabels[name]] as const);
function categoryPicker(enabled: boolean) {
  return '<div class="category-tools"><button type="button" id="category-button" class="category-button" aria-haspopup="dialog" aria-expanded="false" aria-controls="category-popup"' + (enabled ? '' : ' disabled') + '>Category</button>' +
    '<span id="category-chips" class="category-chips" aria-live="polite"></span>' +
    '<div id="category-popup" class="category-popup" role="dialog" aria-label="Choose categories" hidden><p class="category-title">Show only</p><div class="category-list">' +
    shopCategories.map(([value, label]) => '<label class="category-option"><input type="checkbox" name="category" value="' + value + '"> ' + label + '</label>').join('') +
    '</div><div class="commerce-buttons"><button type="button" class="link" data-category-clear>Clear</button><button type="button" class="primary" data-category-apply>Apply</button></div><p class="category-status" role="status"></p></div></div>';
}

// Opens the store policy dialog. The policies belong to the retailer this client is connected to (one retailer per deployment), so
// every shop in the cart shares them; the button names the shop it sits next to only so the shopper knows what they are reading.
const policyButton = (shop?: string) => '<button type="button" class="link policy-button" data-policies' + (shop ? ' data-shop="' + escape(shop) + '"' : '') +
  ' aria-haspopup="dialog">Shop policies</button>';
// The sheet is filled by the script from GET /store-policies (plain text from the retailer, set as text, never as HTML).
// Three facts a shopper checks before confirming an order, then the shop's own questions and answers.
const policyFacts = [['shipping', 'Delivery', 'How and when orders arrive'], ['returns', 'Returns', 'What happens if it does not fit'],
  ['contact', 'Contact', 'How to reach the shop']] as const;
const policyDialog = '<dialog id="policy-dialog" class="policy-sheet" aria-labelledby="policy-title">' +
  '<div class="policy-head"><span class="policy-mark" aria-hidden="true">' + bagIcon + '</span>' +
  '<div class="policy-heading"><h2 id="policy-title">Shop policies</h2><p class="policy-shop"></p></div>' +
  '<button type="button" class="policy-close" data-policy-close aria-label="Close shop policies">×</button></div>' +
  '<p class="policy-status" role="status"></p>' +
  '<div class="policy-skeleton" aria-hidden="true"><span></span><span></span><span></span></div>' +
  '<div class="policy-body" hidden>' +
  policyFacts.map(([key, label, hint]) => '<section data-policy="' + key + '"><h3>' + label + '<small>' + hint + '</small></h3><p></p></section>').join('') +
  '<section data-policy="faq" hidden><h3>Questions this shop answers</h3><div class="policy-faq"></div></section>' +
  '<p class="policy-foot">These are the shop\'s own words, shown exactly as the retailer wrote them.</p></div></dialog>';

// One total across the shops' checkouts (same currency only; otherwise each card's own total stands alone).
function grandTotal(checkouts: NonNullable<ShoppingState['cart']>[]) {
  if (checkouts.length < 2 || new Set(checkouts.map(checkout => checkout.body.currency)).size !== 1) return '';
  const sum = checkouts.reduce((total, checkout) => total + Number((checkout.body.totals ?? []).find((entry: any) => entry.type === 'total')?.amount ?? 0), 0);
  return '<dl class="cart-totals grand-total"><div class="total-total"><dt>Grand total</dt><dd>' + escape(money({ amount: sum, currency: checkouts[0]!.body.currency })) + '</dd></div></dl>';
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
.offers{min-width:0}.offer{display:flex;align-items:center;gap:10px;padding:10px;border:1px solid var(--line);border-radius:10px;margin-bottom:8px;background:#fbfcf9}.offer-info{flex:1;min-width:0}.offer strong{font-size:13px}.offer small{display:block;font-size:11px;margin-top:3px}.offer{cursor:pointer}.quick-add{background:var(--ink);color:white;border-color:var(--ink);font-size:13px;font-weight:600;margin-bottom:4px}.quick-offer{font-size:11px;margin-bottom:8px}.offer .add-button{flex:none;background:var(--ink);color:white;border-color:var(--ink);font-size:13px;font-weight:600}.quantity{display:flex;align-items:center;gap:12px;font-size:13px;margin:14px 0}.quantity input{width:65px;padding:5px;border:1px solid var(--line);border-radius:6px}.selection-status{color:#40532d;font-size:13px}
.step-title{font-size:15px;margin:4px 0 2px}.step-title:focus,.shop-bar strong:focus{outline:none}.shop-count{margin:0 0 10px}.shop-list{display:flex;flex-direction:column;gap:8px}.shop-row{display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:#fbfcf9;cursor:pointer}.shop-row.off{opacity:.6;cursor:default}.shop-avatar{flex:none;width:34px;height:34px;border-radius:8px;background:var(--yellow);display:grid;place-items:center;font-weight:650}.shop-info{flex:1;min-width:0}.shop-info strong{display:block;font-size:14px}.shop-info small{display:block;font-size:11px;margin-top:2px}.shop-price{font-weight:650;font-size:14px;white-space:nowrap}.shop-choose{flex:none;background:var(--ink);color:white;border-color:var(--ink);font-size:13px;font-weight:600}
.shop-bar{display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid var(--ink);border-radius:10px;background:#f0f3e7;margin:6px 0}.shop-bar>span{flex:1;min-width:0}.shop-range{text-align:center;margin:10px 0 0;font-size:12px}.pager{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:8px 0 4px}.pager button{min-width:36px;padding:6px 10px}.pager button.current{background:var(--ink);color:white;border-color:var(--ink)}.pager .gap{align-self:center;color:var(--muted)}
.focus-bar{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid var(--ink);border-radius:14px;background:#f0f3e7}.focus-note{margin:0;font-size:13px}#shopping-state.focus-one .cart-body,#shopping-state.focus-one .cart-note,#shopping-state.focus-one .split-note,#shopping-state.focus-one .grand-total,#shopping-state.focus-one .remaining-note,#shopping-state.focus-one .checkout-card:not(.focused){display:none}
#composer{flex:none;margin:0;z-index:3;background:var(--paper);padding:10px 0 8px;border-top:1px solid var(--line)}#composer>label{font-size:12px;display:block;margin-bottom:8px}.composer-box{display:flex;gap:8px;align-items:flex-end;background:white;border:1px solid #cbd1c4;border-radius:16px;padding:12px}
/* The whole rounded box is the focus ring: an outline around the bare textarea drew a square inside the rounded border. */
.composer-box:focus-within{border-color:#566e40;box-shadow:0 0 0 3px rgba(86,110,64,.25)}.composer-box textarea:focus-visible{outline:none}
.composer-box textarea{width:100%;min-width:0;resize:vertical;border:0;background:transparent;max-height:180px;padding:4px}
/* Grid centring, not the text baseline, puts the arrow in the middle of the circle. */
.composer-box button{display:grid;place-items:center;background:var(--ink);color:white;flex:none;width:36px;height:36px;padding:0;border-radius:50%;font-size:19px;line-height:1}#composer small{font-size:10px;display:block;margin-top:10px;text-align:center}#chat-status{font-size:13px;margin:8px 0}.notice{padding:12px;background:#eef0dc;font-size:13px;border-radius:8px}
footer{flex:none;text-align:center;font-size:10px;color:var(--muted);padding:6px}.skip{position:absolute;left:-9999px}.skip:focus{left:12px;top:8px;background:white;padding:6px;z-index:5}[hidden]{display:none!important}
#shopping-state{margin-top:25px}.cart-card{background:white;border:1px solid var(--line);border-radius:18px;box-shadow:0 1px 2px rgba(34,38,36,.05),0 8px 24px rgba(34,38,36,.06);padding:18px;display:flex;flex-direction:column;gap:14px}
.cart-head{display:flex;align-items:center;gap:12px}.cart-icon{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:var(--yellow);color:var(--ink)}.cart-heading{flex:1;min-width:0}.cart-heading h2{margin:0;font-size:17px}.cart-heading p{margin:0;font-size:12px;color:var(--muted)}#shopping-state a.cart-refresh{font-size:12px;white-space:nowrap}
.cart-note{margin:0;padding:10px 12px;border-radius:10px;background:#f0f2eb;font-size:13px}.cart-alert{margin:0;padding:10px 12px;border-radius:10px;background:#fbeaea;color:#8a1c1c;font-size:13px}.cart-empty{padding:18px;border:1px dashed var(--line);border-radius:12px;text-align:center;font-size:13px;color:var(--muted)}.cart-empty p{margin:2px 0}.cart-empty strong{color:var(--ink)}
.owned-resource{margin:0}.commerce-form fieldset{min-width:0;border:0;padding:0;margin:0;display:flex;flex-direction:column;gap:12px}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.shop-group{border:1px solid var(--line);border-radius:14px;padding:10px 12px;background:#fbfcf9}.shop-head{display:flex;align-items:center;gap:10px;padding-bottom:6px;border-bottom:1px solid var(--line)}.shop-head h4{flex:1;margin:0;font-size:14px}.shop-mark{flex:none;display:grid;place-items:center;width:26px;height:26px;border-radius:8px;background:var(--ink);color:white;font-size:12px;font-weight:650}.shop-subtotal{font-size:12px;color:var(--muted);white-space:nowrap}
.cart-line{display:grid;grid-template-columns:minmax(0,1fr) auto auto auto;align-items:center;gap:10px;padding:10px 0;border-bottom:1px dashed var(--line)}.cart-line:last-of-type{border-bottom:0}.line-info{display:flex;flex-direction:column;min-width:0}.line-title{font-size:14px;font-weight:550}.line-unit{font-size:12px;color:var(--muted)}.line-qty{width:58px;padding:6px;border:1px solid var(--line);border-radius:8px;text-align:center}.line-qty-read{font-size:13px;color:var(--muted)}.line-total{font-size:14px;font-variant-numeric:tabular-nums;white-space:nowrap}.line-remove{border:0;background:transparent;font-size:18px;line-height:1;padding:4px 6px;color:var(--muted)}.line-remove:hover{color:#8a1c1c}
.shop-checkout{width:100%;margin-top:8px}.cart-totals{margin:0;padding:10px 0 0;border-top:1px solid var(--line)}.cart-totals div{display:flex;justify-content:space-between;padding:3px 0;font-size:13px;color:var(--muted)}.cart-totals dd{margin:0;font-variant-numeric:tabular-nums}.cart-totals .total-discount dd{color:#2f6b3a}.cart-totals .total-total{padding-top:6px;font-size:16px;color:var(--ink);font-weight:650}
.voucher label{display:block;font-size:12px;color:var(--muted);margin-bottom:4px}.voucher-row{display:flex;gap:8px}.voucher-row input{flex:1;min-width:0;padding:8px 10px;border:1px solid var(--line);border-radius:8px}
.commerce-buttons{display:flex;gap:8px;flex-wrap:wrap;align-items:center}button.primary{background:var(--ink);color:white;border-color:var(--ink);font-weight:600;padding:10px 14px}.commerce-buttons .primary{margin-left:auto}button.secondary{background:#f0f2eb}button.link{border:0;background:transparent;padding:6px 4px;text-decoration:underline;text-underline-offset:3px;font-size:13px}button.danger{color:#8a1c1c}
.checkouts{display:flex;flex-direction:column;gap:12px}.checkouts>h3{margin:4px 0 0;font-size:13px;font-weight:600}.checkout-card{border:1px solid var(--line);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:10px}.checkout-head{display:flex;align-items:center;gap:10px}.checkout-head h4{flex:1;margin:0;font-size:14px}.pill{font-size:11px;font-weight:600;padding:3px 9px;border-radius:999px;background:#eef0dc;white-space:nowrap}.pill-completed{background:#e3f1e6;color:#2f6b3a}.pill-incomplete,.pill-canceled{background:#f3e9e9;color:#8a1c1c}
.cart-msg{margin:0;font-size:12px;color:var(--muted)}.remaining-note{margin:0;padding:10px 12px;border-radius:10px;background:#f0f2eb;font-size:13px}.cart-badge{display:inline-flex;align-items:center;gap:6px;text-decoration:none;font-weight:600}.cart-badge .count{background:var(--yellow);border-radius:999px;padding:0 7px;font-size:11px;line-height:18px}.grand-total{margin:0}.handoff{margin:0;display:flex;flex-direction:column;gap:6px}#shopping-state a.cta-link{display:block;text-align:center;background:var(--ink);color:white;text-decoration:none;font-weight:600;font-size:14px;padding:11px 14px;border-radius:10px}.handoff small{font-size:11px;text-align:center}.order-done{margin:0;padding:10px 12px;border-radius:10px;background:#e3f1e6;color:#2f6b3a;font-size:13px}
.typing-dots{display:inline-flex;gap:5px;align-items:center;background:#e9ece4;padding:14px 16px;border-radius:18px 18px 18px 3px;margin:0}.typing-dots span{width:7px;height:7px;border-radius:50%;background:var(--muted);opacity:.45}
/* The status line moves while the shop is working, so a slow answer never looks like a frozen page. */
#chat-status.working{display:flex;align-items:center;gap:8px}#chat-status.working .bar{flex:none;width:72px;height:3px;border-radius:2px;background:#dfe3d9;overflow:hidden}#chat-status.working .bar i{display:block;width:40%;height:100%;border-radius:2px;background:var(--ink);opacity:.55}
@media(prefers-reduced-motion:no-preference){#chat-status.working .bar i{animation:slide 1.1s ease-in-out infinite}#chat-status.working span.pulse{animation:fade 1.4s ease-in-out infinite}@keyframes slide{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}@keyframes fade{0%,100%{opacity:.55}50%{opacity:1}}}
@media(prefers-reduced-motion:no-preference){.typing-dots span{animation:blink 1.2s infinite}.typing-dots span:nth-child(2){animation-delay:.2s}.typing-dots span:nth-child(3){animation-delay:.4s}@keyframes blink{0%,60%,100%{opacity:.45;transform:none}30%{opacity:1;transform:translateY(-3px)}}}
.composer-tools{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px}.composer-tools>label{margin:0;flex:1;min-width:10em}.category-tools{position:relative;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.category-button{font-size:12px;padding:5px 10px;border-radius:999px}.category-button[aria-expanded=true]{background:var(--ink);color:white;border-color:var(--ink)}.category-chips:empty{display:none}.category-chips{display:inline-flex;align-items:center;gap:6px;font-size:12px;background:var(--yellow);border-radius:999px;padding:3px 6px 3px 10px}.category-chips button{border:0;background:transparent;padding:0 4px;font-size:14px;line-height:1}
.category-popup{position:absolute;right:0;bottom:calc(100% + 8px);z-index:4;width:min(320px,calc(100vw - 48px));background:white;border:1px solid var(--line);border-radius:14px;box-shadow:0 8px 24px rgba(34,38,36,.12);padding:14px}.category-title{margin:0 0 8px;font-size:12px;font-weight:650;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}.category-list{display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;margin-bottom:12px}.category-option{display:flex;align-items:center;gap:8px;font-size:14px;cursor:pointer}.category-status{margin:8px 0 0;font-size:12px;color:var(--muted)}.category-status:empty{display:none}
.policy-button{font-size:12px;white-space:nowrap}
/* A sheet, not a dialog box: the shop's own words sit on paper, each fact behind the shop's mark, questions folded away. */
.policy-sheet{width:min(560px,calc(100vw - 32px));max-height:min(85vh,720px);border:0;border-radius:20px;padding:0;color:var(--ink);background:var(--paper);box-shadow:0 18px 50px rgba(34,38,36,.22)}
.policy-sheet::backdrop{background:rgba(34,38,36,.42)}
.policy-head{display:flex;align-items:center;gap:12px;padding:20px 20px 14px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--paper);border-radius:20px 20px 0 0}
.policy-mark{flex:none;display:grid;place-items:center;width:38px;height:38px;border-radius:12px;background:var(--yellow);color:var(--ink)}
.policy-heading{flex:1;min-width:0}.policy-heading h2{margin:0;font-size:18px;font-weight:600;letter-spacing:-.01em}
.policy-shop{margin:1px 0 0;font-size:12px;color:var(--muted)}.policy-shop:empty{display:none}
.policy-close{flex:none;width:32px;height:32px;display:grid;place-items:center;border-radius:50%;border:1px solid var(--line);background:white;font-size:17px;line-height:1;color:var(--muted)}
.policy-close:hover{color:var(--ink);border-color:var(--ink)}
.policy-status{margin:0;padding:14px 20px;font-size:13px;color:var(--muted)}.policy-status:empty{display:none}
.policy-skeleton{padding:18px 20px;display:flex;flex-direction:column;gap:10px}.policy-skeleton[hidden]{display:none}
.policy-skeleton span{height:12px;border-radius:6px;background:linear-gradient(90deg,#e9ece4 25%,#f3f5ef 50%,#e9ece4 75%);background-size:280% 100%}
.policy-skeleton span:nth-child(2){width:86%}.policy-skeleton span:nth-child(3){width:62%}
@media(prefers-reduced-motion:no-preference){.policy-skeleton span{animation:sweep 1.4s linear infinite}@keyframes sweep{0%{background-position:140% 0}100%{background-position:-40% 0}}}
.policy-body{padding:4px 20px 20px;overflow-y:auto}
.policy-body section{padding:16px 0;border-bottom:1px dashed var(--line)}.policy-body section:last-of-type{border-bottom:0}
.policy-body h3{margin:0 0 6px;font-size:15px;font-weight:600;display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.policy-body h3 small{font-size:12px;font-weight:400;color:var(--muted)}
.policy-body p{margin:0;font-size:14px;line-height:1.55;white-space:pre-wrap;max-width:62ch}
.policy-faq details{border-top:1px solid var(--line);padding:10px 0}.policy-faq details:first-child{border-top:0}
.policy-faq summary{cursor:pointer;font-size:14px;font-weight:550;list-style:none;display:flex;justify-content:space-between;gap:12px;align-items:baseline}
.policy-faq summary::-webkit-details-marker{display:none}.policy-faq summary::after{content:'+';color:var(--muted);font-weight:400}
.policy-faq details[open] summary::after{content:'\\2212'}.policy-faq details p{margin:8px 0 2px;color:#4a514b}
.policy-foot{margin:14px 0 0;font-size:12px;color:var(--muted);max-width:62ch}
@media(max-width:600px){.policy-sheet{width:100%;max-width:100%;margin:auto 0 0;border-radius:20px 20px 0 0;max-height:88vh}.policy-head{border-radius:20px 20px 0 0}}
@media(max-width:600px){.cart-card{padding:14px;border-radius:14px}.cart-line{grid-template-columns:minmax(0,1fr) auto auto}.line-total{grid-column:1/-1;justify-self:end;margin-top:-6px}.commerce-buttons .primary{margin-left:0;width:100%}}
@media(max-width:800px){.app-shell{flex-direction:column}.sidebar nav{display:block}.sidebar{width:auto;border-right:0;border-bottom:1px solid var(--line);max-height:34vh;padding:4px 14px}}
@media(max-width:600px){header{padding:16px;align-items:flex-start}.brand{font-size:14px}nav{gap:8px;font-size:11px;flex-wrap:wrap;justify-content:flex-end}main{padding:0 14px}#chat-scroll{padding-top:14px}.welcome{padding:8px 0}.detail-layout{grid-template-columns:1fr;padding:14px}.detail-image{height:160px}.product-card img{height:120px}.shop-heading span{max-width:80px;text-align:right}}
@media(prefers-reduced-motion:no-preference){.message,.product-card{animation:arrive .2s ease-out}@keyframes arrive{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}}
`;

export const shoppingScript = `'use strict';
const composer=document.getElementById('composer');
const sidebarBox=document.getElementById('sidebar-box');if(sidebarBox&&typeof window!=='undefined'&&window.matchMedia&&window.matchMedia('(max-width:800px)').matches)sidebarBox.open=false;
// After a reload the view goes back to what the shopper was doing: the cart after a cart change, otherwise the latest question
// with its answer. The product rails and the cart sit below the transcript, so the very bottom would hide the answer.
const chatScroll=document.getElementById('chat-scroll');const SCROLL='shopping-scroll';
const toLatest=()=>{if(!chatScroll)return;let target=null;try{target=sessionStorage.getItem(SCROLL);}catch{}
 const node=target==='cart'?document.getElementById('shopping-state'):[...document.querySelectorAll('#transcript .message.user')].pop();
 if(node&&node.scrollIntoView)node.scrollIntoView({block:'start'});else chatScroll.scrollTop=0;};
if(chatScroll){toLatest();if(typeof window!=='undefined')window.addEventListener('load',()=>{toLatest();try{sessionStorage.removeItem(SCROLL);}catch{}});}
const status=document.getElementById('chat-status');
let opener;
const shop=document.getElementById('shopping-state');const commerceStatus=document.getElementById('commerce-status');const recover=document.getElementById('recover-shopping');let commerceBusy=false;let chatBusy=false;let original;
try{const saved=JSON.parse(sessionStorage.getItem('shopping-request')||'null');if(saved?.csrf===shop?.dataset.csrf)original=saved.input;else sessionStorage.removeItem('shopping-request');}catch{}
function blockChanges(){document.querySelectorAll('.add-button,.commerce-form button').forEach(button=>button.disabled=true);recover.hidden=false;}
if(original||recover?.dataset.key){blockChanges();if(!commerceStatus.textContent)commerceStatus.textContent='A prior request needs recovery before another change.';}
async function change(input,recovery=false){
 if(commerceBusy)return;commerceBusy=true;blockChanges();commerceStatus.textContent='Waiting for the retailer outcome…';
 if(!recovery){original=input;try{sessionStorage.setItem('shopping-request',JSON.stringify({csrf:shop.dataset.csrf,input}));}catch{}}
 try{const response=await fetch(recovery?'/commerce/recover':'/commerce/action',{method:'POST',headers:{'content-type':'application/json','x-shopping-action':'json'},body:JSON.stringify({...input,csrf:shop.dataset.csrf})});const result=await response.json();
 commerceStatus.textContent=result.summary||'Request failed. Return to shop and review current state.';
 if(result.state==='confirmed'||result.state==='rejected'){try{sessionStorage.removeItem('shopping-request');sessionStorage.setItem(SCROLL,'cart');}catch{}original=null;window.location.reload();}
 else{commerceStatus.textContent=result.summary||'Outcome pending. Recover the original request before another change.';}
 }catch{commerceStatus.textContent='Connection interrupted. Outcome pending. Recover the original request before another change.';}
 finally{commerceBusy=false;recover.disabled=false;}
}
recover?.addEventListener('click',()=>{if(original)change(original);else if(recover.dataset.key)change({key:recover.dataset.key},true);});
// Each shop of a multi-shop cart is checked out on its own: unsaved quantity edits only block the checkout of the shop they belong
// to (or every checkout when the voucher codes changed). Another shop's unsaved edits are kept across the reload as a draft.
const DRAFT='shopping-draft';const FOCUS='shopping-focus';
// One shop's checkout on its own: the cart and the other shops' checkouts step aside until the shopper goes back.
function unfocus(){if(!shop)return;shop.classList.remove('focus-one');document.querySelectorAll('.checkout-card.focused').forEach(node=>node.classList.remove('focused'));const bar=shop.querySelector('.focus-bar');if(bar)bar.hidden=true;try{sessionStorage.removeItem(FOCUS);}catch{}}
try{const focus=JSON.parse(sessionStorage.getItem(FOCUS)||'null');
 const card=focus&&shop&&focus.csrf===shop.dataset.csrf?[...document.querySelectorAll('.checkout-card')].find(node=>node.dataset.seller===focus.seller&&node.dataset.status==='requires_escalation'):undefined;
 if(card){const bar=shop.querySelector('.focus-bar');card.classList.add('focused');shop.classList.add('focus-one');bar.hidden=false;bar.querySelector('.focus-note').textContent='Checking out '+(card.dataset.shop||'this shop')+' only. Open its page to confirm the order, or go back to the cart or the shop.';}
 else if(focus)sessionStorage.removeItem(FOCUS);}catch{}
document.querySelectorAll('.commerce-form').forEach(form=>{
 try{const draft=JSON.parse(sessionStorage.getItem(DRAFT)||'null');if(draft?.csrf===shop?.dataset.csrf&&draft.cart===form.dataset.id){sessionStorage.removeItem(DRAFT);
  for(const [variantId,value] of Object.entries(draft.quantities||{})){const input=form.querySelector('[name="quantity_'+CSS.escape(variantId)+'"]');if(input&&input.value!==String(value)){input.value=String(value);form.dataset.dirty='true';const group=input.closest('.shop-group');if(group)group.dataset.dirty='true';}}
  if(form.dataset.dirty)commerceStatus.textContent='Your unsaved quantity changes are kept. Update quantities and vouchers to save them.';}}catch{}
 // Enter in a quantity or voucher field saves the cart; it never checks out (the first submit button of a multi-shop cart is a shop's checkout).
 form.addEventListener('keydown',event=>{if(event.key!=='Enter'||!event.target.matches?.('input'))return;event.preventDefault();const update=form.querySelector('[value=update]');if(update)form.requestSubmit(update);});
 form.addEventListener('input',event=>{form.dataset.dirty='true';const group=event.target.closest?.('.shop-group');if(group)group.dataset.dirty='true';else if(event.target.name==='codes')form.dataset.codesDirty='true';});
 form.addEventListener('submit',event=>{event.preventDefault();if(commerceBusy||original||recover.dataset.key)return;const action=event.submitter?.value;if(!action||!form.reportValidity())return;
 const seller=action.startsWith('checkout:')?action.slice(9):undefined;
 const group=seller?[...form.querySelectorAll('.shop-group')].find(node=>node.dataset.seller===seller):undefined;
 if((action==='checkout'||action==='checkout_all')&&form.dataset.dirty){commerceStatus.textContent='Update quantities and vouchers before creating checkout.';return;}
 if(seller&&(group?.dataset.dirty||form.dataset.codesDirty)){commerceStatus.textContent='Update quantities and vouchers for '+(group?.dataset.shop||'this shop')+' before creating its checkout.';return;}
 // Checking out one shop shows that shop's checkout alone after the reload; checking out all shops lists every shop.
 try{if(seller)sessionStorage.setItem(FOCUS,JSON.stringify({csrf:shop.dataset.csrf,seller}));else if(action.startsWith('checkout'))sessionStorage.removeItem(FOCUS);}catch{}
 if(seller){const quantities={};form.querySelectorAll('.shop-group').forEach(node=>{if(node!==group&&node.dataset.dirty)node.querySelectorAll('[name^=quantity_]').forEach(input=>{quantities[input.name.slice(9)]=input.value;});});
  try{if(Object.keys(quantities).length)sessionStorage.setItem(DRAFT,JSON.stringify({csrf:shop.dataset.csrf,cart:form.dataset.id,quantities}));}catch{}}
 change({action:seller?'checkout':action,...(seller?{sellerId:seller}:{}),key:form.dataset.key,kind:form.dataset.kind,id:form.dataset.id,expectedRevision:Number(form.dataset.revision),items:[...form.querySelectorAll('[name^=quantity_]')].map(input=>({variantId:input.name.slice(9),quantity:Number(input.value)})),codes:form.querySelector('[name=codes]').value.split(',').map(code=>code.trim()).filter(Boolean)});
 });
 form.querySelectorAll('[data-remove]').forEach(button=>button.addEventListener('click',()=>{form.querySelector('[name="quantity_'+button.dataset.remove+'"]').value='0';form.requestSubmit(form.querySelector('[value=update]'));}));
 form.querySelector('[data-clear-vouchers]')?.addEventListener('click',()=>{form.querySelector('[name=codes]').value='';form.requestSubmit(form.querySelector('[value=update]'));});
});
// A checkout waiting for the shopper's confirmation on the retailer page is re-read every few seconds, and the page reloads once its
// status has changed (order placed, expired or canceled), so "Refresh status" is not needed. Nothing is reloaded under the shopper's
// hands: not while a request runs, a chat message is being typed or sent, or quantities are edited; the check just waits for them.
// It also checks the moment the shopper comes back to this tab from the retailer page, and gives up after about 15 minutes.
const waitingCards=()=>[...document.querySelectorAll('.checkout-card[data-status="requires_escalation"]')];
if(shop&&waitingCards().length){
 let reads=0,checking=false;const typed=document.getElementById('prompt');
 const quiet=()=>!commerceBusy&&!original&&!recover?.dataset.key&&!(typed&&typed.value.trim())&&!chatBusy&&!document.querySelector('.commerce-form[data-dirty]');
 const check=async()=>{
  if(checking||document.hidden||reads>=225)return;checking=true;reads++;
  try{const response=await fetch('/shopping/status',{headers:{accept:'application/json'}});if(!response.ok)return;
   const known=Object.fromEntries(((await response.json()).checkouts||[]).map(entry=>[entry.id,entry.status]));
   const changed=[...document.querySelectorAll('.checkout-card')].some(card=>known[card.dataset.id]&&known[card.dataset.id]!==card.dataset.status);
   if(changed&&quiet()){try{sessionStorage.setItem(SCROLL,'cart');}catch{}window.location.reload();}
  }catch{}finally{checking=false;}
 };
 setInterval(check,4000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)check();});
}
const SHOPS_PER_PAGE=5;
// Page buttons for a long shop list: the first, the last and the neighbours of the current page, with a gap marker between.
const pageList=(pages,page)=>{const out=[];let last=-1;for(let p=0;p<pages;p++){if(pages>7&&p!==0&&p!==pages-1&&Math.abs(p-page)>1)continue;if(last>=0&&p-last>1)out.push(null);out.push(p);last=p;}return out;};
function showShopPage(panel,page,focus){
 const rows=[...panel.querySelectorAll('.shop-row')],pages=Math.max(1,Math.ceil(rows.length/SHOPS_PER_PAGE));page=Math.min(Math.max(0,page),pages-1);panel.dataset.page=String(page);
 rows.forEach((row,index)=>{row.hidden=Math.floor(index/SHOPS_PER_PAGE)!==page;});
 const from=page*SHOPS_PER_PAGE,range=panel.querySelector('.shop-range'),nav=panel.querySelector('[data-pager]');
 if(range)range.textContent=pages>1?'Shops '+(from+1)+'–'+Math.min(rows.length,from+SHOPS_PER_PAGE)+' of '+rows.length:'';
 if(!nav)return;nav.hidden=pages<2;nav.textContent='';let current;
 const make=(label,to,text,isCurrent,off)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.setAttribute('aria-label',text);b.dataset.pageTo=String(to);if(isCurrent){b.setAttribute('aria-current','page');b.className='current';}b.disabled=Boolean(off);nav.append(b);return b;};
 make('‹',page-1,'Previous page',false,page<=0);
 for(const p of pageList(pages,page)){if(p===null){const gap=document.createElement('span');gap.textContent='…';gap.className='gap';nav.append(gap);continue;}const b=make(String(p+1),p,'Page '+(p+1)+' of '+pages,p===page);if(p===page)current=b;}
 make('›',page+1,'Next page',false,page>=pages-1);
 if(focus&&current)current.focus();
}
// Step 1 lists the shops; step 2 shows only the chosen shop's offers. A product with one shop has no step 1.
function showShopStep(panel,step,name,focus){
 const shops=panel.querySelector('.shop-step'),options=panel.querySelector('.option-step');if(!shops||!options)return;
 shops.hidden=step!=='shops';options.hidden=step==='shops';
 if(step==='shops'){showShopPage(panel,Number(panel.dataset.page||0),false);
  if(focus){const again=[...panel.querySelectorAll('.shop-row:not([hidden]) [data-shop-pick]')].find(node=>node.dataset.shopPick===panel.dataset.last);(again||shops.querySelector('.step-title')).focus();}
  return;}
 panel.dataset.last=name;
 panel.querySelectorAll('.offer').forEach(offer=>{offer.hidden=offer.dataset.shop!==name;});
 const bar=panel.querySelector('.shop-bar strong');if(bar)bar.textContent=name;
 const qty=panel.querySelector('[name=quantity]');if(qty)qty.value='1';const note=panel.querySelector('.selection-status');if(note)note.textContent='';
 if(focus&&bar)bar.focus();
}
function fallback(img){if(img instanceof HTMLImageElement&&!img.dataset.fallback){img.dataset.fallback='true';img.src='/assets/product-placeholder.svg';}}
document.addEventListener('error',event=>fallback(event.target),true);
document.querySelectorAll('img').forEach(img=>{if(img.complete&&img.naturalWidth===0)fallback(img);});
document.addEventListener('focusin',event=>{
 if(event.target.matches('.product-rail .detail-button'))requestAnimationFrame(()=>{if(document.activeElement===event.target)event.target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});});
});

document.addEventListener('click',event=>{
 // A click on the dialog's backdrop (the dialog element itself, outside its content) closes the shop policies.
 if(policyDialog&&event.target===policyDialog&&policyDialog.open){closePolicies();return;}
 // A click outside the category picker closes it (its own buttons are handled by the picker).
 if(categoryPopup&&!categoryPopup.hidden&&!event.target.closest?.('.category-tools'))toggleCategories(false);
 // A tap anywhere on an offer row adds that offer, like its button.
 const row=event.target.closest?.('.offer');if(row&&!event.target.closest('button')){const add=row.querySelector('.add-button');if(add&&!add.disabled)add.click();return;}
 const shopRow=event.target.closest?.('.shop-row');if(shopRow&&!event.target.closest('button')){const choose=shopRow.querySelector('[data-shop-pick]');if(choose&&!choose.disabled)choose.click();return;}
 const button=event.target.closest('button');if(!button)return;
 if(button.hasAttribute('data-policies')){openPolicies(button);return;}
 if(button.hasAttribute('data-policy-close')){closePolicies();return;}
 if(button.dataset.open){opener=button;document.getElementById('shop-list').hidden=true;document.querySelectorAll('.product-detail').forEach(node=>node.hidden=true);const panel=document.getElementById(button.dataset.open);panel.hidden=false;showShopStep(panel,'shops','',false);panel.querySelector('[data-back]').focus();}
 if(button.dataset.shopPick!==undefined){const panel=button.closest('.product-detail');if(panel)showShopStep(panel,'options',button.dataset.shopPick,true);return;}
 if(button.hasAttribute('data-shop-change')){const panel=button.closest('.product-detail');if(panel)showShopStep(panel,'shops','',true);return;}
 if(button.dataset.pageTo!==undefined){const panel=button.closest('.product-detail');if(panel)showShopPage(panel,Number(button.dataset.pageTo),true);return;}
 if(button.hasAttribute('data-back')){document.querySelectorAll('.product-detail').forEach(node=>node.hidden=true);document.getElementById('shop-list').hidden=false;if(opener)opener.focus();}
 if(button.hasAttribute('data-focus-cart')){unfocus();document.getElementById('cart-remaining')?.scrollIntoView({block:'start'});}
 if(button.hasAttribute('data-focus-shop')){unfocus();document.querySelectorAll('.product-detail').forEach(node=>node.hidden=true);const list=document.getElementById('shop-list');if(list)list.hidden=false;document.getElementById('shop-block')?.scrollIntoView({block:'start'});}
 // Each offer has its own Add to cart: picking an offer adds it straight away, with the quantity chosen above.
 if(button.classList.contains('add-button')&&button.dataset.variant&&!button.disabled&&!commerceBusy&&!original&&!recover.dataset.key){const panel=button.closest('.product-detail');const qty=panel?.querySelector('[name=quantity]');const note=panel?.querySelector('.selection-status');
 if(qty&&!qty.checkValidity()){note.textContent='Choose a quantity from 1 to 20.';return;}
 const selection={variantId:button.dataset.variant,quantity:qty?Number(qty.value):1};document.dispatchEvent(new CustomEvent('shopping:selection',{detail:selection}));if(note)note.textContent='Adding '+selection.quantity+' × '+button.dataset.title+' to the cart…';else commerceStatus.textContent='Adding '+button.dataset.title+' to the cart…';
 change({action:'add',key:button.dataset.key,items:[selection],...(shop.dataset.revision?{expectedRevision:Number(shop.dataset.revision)}:{})});}
});
// The sent message and the "replying" bubble appear at once, before the server answers; the reload that follows replaces both with
// the saved conversation. A failure takes them away again and gives the shopper their text back.
const transcript=document.getElementById('transcript');const typing=document.getElementById('typing-indicator');
// The status line while a request runs: the words pulse and a small bar travels, so the page is visibly alive. Plain text again
// as soon as there is something to say, and the message itself is what a screen reader announces.
function busyStatus(text){
 if(!status)return;status.textContent='';status.className='working';
 const label=document.createElement('span');label.className='pulse';label.textContent=text+'\\u2026';
 const bar=document.createElement('span');bar.className='bar';bar.appendChild(document.createElement('i'));
 status.append(label,bar);
}
function plainStatus(text){if(!status)return;status.className='';status.textContent=text;}
function showTyping(text){
 if(!transcript)return()=>{};const added=[];
 if(text){const article=document.createElement('article');article.className='message user';
  const speaker=document.createElement('span');speaker.className='speaker';speaker.textContent='You';
  const body=document.createElement('div');body.className='message-body';const line=document.createElement('p');line.textContent=text;body.append(line);
  article.append(speaker,body);transcript.append(article);added.push(article);}
 if(typing){transcript.append(typing);typing.hidden=false;}
 const last=added[0]||typing;if(last&&last.scrollIntoView)last.scrollIntoView({block:'start'});
 return()=>{if(typing)typing.hidden=true;for(const node of added)node.remove();};
}
if(composer)composer.addEventListener('submit',async event=>{
 event.preventDefault();const send=composer.querySelector('button');if(send.disabled)return;const prompt=composer.querySelector('[name=prompt]');if(!prompt.reportValidity())return;
 send.disabled=true;chatBusy=true;busyStatus('Working on your message');
 const sent=prompt.value;const hideTyping=showTyping(sent);prompt.value='';
 try{const response=await fetch('/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({prompt:sent,csrf:composer.querySelector('[name=csrf]').value,...(composer.dataset.conversation?{conversationId:composer.dataset.conversation}:{}),...(chosenCategories().length?{categories:chosenCategories()}:{})})});
 if(response.ok){try{sessionStorage.removeItem(SCROLL);}catch{}const saved=await response.json().catch(()=>({}));if(saved.conversationId&&!composer.dataset.conversation)window.location.assign('/?c='+encodeURIComponent(saved.conversationId));else window.location.reload();return;}const value=await response.json().catch(()=>({}));hideTyping();prompt.value=sent;plainStatus(value.error||'Chat could not finish. Direct shopping and recovery are still available.');}
 catch{hideTyping();prompt.value=sent;plainStatus('Connection interrupted. Direct shopping and recovery are still available.');}finally{send.disabled=false;chatBusy=false;}
});
document.getElementById('prompt')?.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();composer.requestSubmit();}});
// Category picker: the chosen categories live in sessionStorage (per guest, keyed by the csrf) so they survive the reload that shows
// the results and keep filtering later chat searches. Apply browses the categories at once; Clear drops the filter.
const CATEGORIES='shopping-categories';const categoryButton=document.getElementById('category-button'),categoryPopup=document.getElementById('category-popup'),categoryChips=document.getElementById('category-chips');
const categoryBoxes=()=>categoryPopup?[...categoryPopup.querySelectorAll('input[name=category]')]:[];
function chosenCategories(){try{const saved=JSON.parse(sessionStorage.getItem(CATEGORIES)||'null');if(saved&&saved.csrf===composer?.querySelector('[name=csrf]')?.value&&Array.isArray(saved.categories))return saved.categories.filter(value=>typeof value==='string').slice(0,6);}catch{}return [];}
function saveCategories(values){try{if(values.length)sessionStorage.setItem(CATEGORIES,JSON.stringify({csrf:composer.querySelector('[name=csrf]').value,categories:values}));else sessionStorage.removeItem(CATEGORIES);}catch{}}
function showCategories(){if(!categoryChips)return;const values=chosenCategories();categoryChips.textContent='';if(!values.length)return;
 const labels=values.map(value=>{const box=categoryBoxes().find(input=>input.value===value);return box?box.parentElement.textContent.trim():value;});
 categoryChips.append('Only: '+labels.join(', '));const clear=document.createElement('button');clear.type='button';clear.textContent='\\u00d7';clear.setAttribute('aria-label','Clear category filter');clear.dataset.categoryClear='';categoryChips.append(clear);
 categoryBoxes().forEach(box=>{box.checked=values.includes(box.value);});}
function toggleCategories(open){if(!categoryPopup||!categoryButton)return;categoryPopup.hidden=!open;categoryButton.setAttribute('aria-expanded',String(open));if(open){categoryBoxes().forEach(box=>{box.checked=chosenCategories().includes(box.value);});(categoryBoxes()[0]||categoryButton).focus();}else categoryButton.focus();}
async function applyCategories(){
 const values=categoryBoxes().filter(box=>box.checked).map(box=>box.value);const note=categoryPopup.querySelector('.category-status');
 if(!values.length){note.textContent='Choose at least one category, or Clear to show everything.';return;}
 if(chatBusy||commerceBusy)return;saveCategories(values);showCategories();note.textContent='Loading '+values.length+(values.length===1?' category':' categories')+'\\u2026';chatBusy=true;
 const hideTyping=showTyping('');
 try{const response=await fetch('/catalog/browse',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({categories:values,csrf:composer.querySelector('[name=csrf]').value,...(composer.dataset.conversation?{conversationId:composer.dataset.conversation}:{})})});
  if(response.ok){try{sessionStorage.removeItem(SCROLL);}catch{}const saved=await response.json().catch(()=>({}));if(saved.conversationId&&!composer.dataset.conversation)window.location.assign('/?c='+encodeURIComponent(saved.conversationId));else window.location.reload();return;}
  const value=await response.json().catch(()=>({}));hideTyping();note.textContent=value.error||'The catalog could not be read right now.';}
 catch{hideTyping();note.textContent='Connection interrupted. Try again.';}finally{chatBusy=false;}
}
showCategories();
categoryButton?.addEventListener('click',()=>toggleCategories(categoryPopup.hidden));
categoryPopup?.addEventListener('click',event=>{const button=event.target.closest?.('button');if(!button)return;
 if(button.hasAttribute('data-category-apply'))applyCategories();
 else if(button.hasAttribute('data-category-clear')){saveCategories([]);categoryBoxes().forEach(box=>{box.checked=false;});showCategories();toggleCategories(false);}});
categoryChips?.addEventListener('click',event=>{if(event.target.closest?.('[data-category-clear]')){saveCategories([]);showCategories();}});
categoryPopup?.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation();toggleCategories(false);}});
// Shop policies: read once from this client's /store-policies (the retailer's plain text) and shown in a dialog over the checkout, so
// the shopper never leaves the page. Text is set with textContent; nothing from the retailer is rendered as HTML.
const policyDialog=document.getElementById('policy-dialog');let policies,policyOpener;
async function openPolicies(button){
 if(!policyDialog)return;policyOpener=button;
 const note=policyDialog.querySelector('.policy-status'),body=policyDialog.querySelector('.policy-body'),bars=policyDialog.querySelector('.policy-skeleton');
 const shop=policyDialog.querySelector('.policy-shop');shop.textContent=button.dataset.shop||'';
 if(typeof policyDialog.showModal==='function'){if(!policyDialog.open)policyDialog.showModal();}else policyDialog.setAttribute('open','');
 if(policies===undefined){note.textContent='';bars.hidden=false;body.hidden=true;
  try{const response=await fetch('/store-policies',{headers:{accept:'application/json'}});policies=response.ok?await response.json():null;}catch{policies=null;}}
 bars.hidden=true;
 if(!policies){note.textContent='This shop has not published its policies, or they cannot be read right now. Ask the shop before you confirm the order.';body.hidden=true;return;}
 note.textContent='';body.hidden=false;
 for(const key of ['shipping','returns','contact']){const section=body.querySelector('[data-policy="'+key+'"]');const text=String(policies[key]||'').trim();section.hidden=!text;section.querySelector('p').textContent=text;}
 // Questions fold away: a shopper opens the one that applies to them instead of reading the whole list.
 const faq=body.querySelector('[data-policy="faq"]'),list=faq.querySelector('.policy-faq');list.textContent='';
 const entries=Array.isArray(policies.faq)?policies.faq:[];faq.hidden=!entries.length;
 for(const entry of entries){
  const item=document.createElement('details');const head=document.createElement('summary');head.textContent=String(entry.question||'');
  const answer=document.createElement('p');answer.textContent=String(entry.answer||'');
  item.append(head,answer);list.append(item);
 }
 if(!entries.length&&['shipping','returns','contact'].every(key=>!String(policies[key]||'').trim()))note.textContent='This shop has not written any policy text yet.';
}
function closePolicies(){if(!policyDialog)return;if(typeof policyDialog.close==='function'&&policyDialog.open)policyDialog.close();else policyDialog.removeAttribute('open');if(policyOpener)policyOpener.focus();}
policyDialog?.addEventListener('close',()=>{if(policyOpener)policyOpener.focus();});
`;
