import { z } from 'zod';
import { catalogUnavailable } from './ucp.ts';
import type { AgentTurnResult } from './chat.ts';
import type { ChatMessage } from './journal.ts';
import { randomUUID } from 'node:crypto';
import { responseRevision } from './commerce.ts';
import { guestIdleMinutes } from '../../packages/contracts/guest-session.ts';
import { checkoutsOf, type ShoppingState } from './shopping-controller.ts';
import { photoKeyPattern, productPhotos } from '../../packages/contracts/product-photos.ts';
import { shopCategoryLabels, shopCategoryNames } from '../../packages/contracts/product-art.ts';
import { platformPolicy, platformPolicyLead, platformPolicyTitle, platformPolicyVersion } from '../../packages/contracts/platform-policy.ts';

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
    return { query: row.query, unavailable: catalogUnavailable(response), products: values.flatMap(value => {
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
  return '<details class="catalog-activity"><summary>How I searched <span class="activity-count">' + results.length +
    (results.length === 1 ? ' lookup' : ' lookups') + '</span></summary><ul tabindex="0" aria-label="Catalog lookups">' + rows + '</ul></details>';
}

const money = (value?: z.infer<typeof price>) => value ? value.amount.toLocaleString('en-US') + ' ' + value.currency : 'Price unavailable';
const failureSteps = { profile: 'UCP profile', shopping_session: 'Shopping session', active_cart: 'Active cart', checkout: 'Checkout state', shopping_state: 'Shopping state' } as const;
const failureCategories = { http_error: 'returned an HTTP error', invalid_response: 'returned an invalid response', invalid_profile: 'could not be negotiated', request_failed: 'request failed' } as const;
// How the page is coloured: the device's setting, or the one the shopper picked. The cookie holds nothing else, so any other value is ignored.
export type Theme = 'auto' | 'light' | 'dark';
const themeCookie = '__Host-smo_theme';
export const themeOf = (cookies: string | undefined): Theme =>
  (['light', 'dark'] as const).find(value => cookies?.split(';').some(part => part.trim() === themeCookie + '=' + value)) ?? 'auto';
export const htmlTag = (theme: Theme) => '<html lang="en"' + (theme === 'auto' ? '' : ' data-theme="' + theme + '"') + '>';
const themeButton = (to: 'light' | 'dark') => '<button type="button" class="theme-button" data-theme-to="' + to + '" aria-label="Switch to ' + to + ' mode" title="Switch to ' + to + ' mode">' +
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">' +
  (to === 'light' ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>' : '<path d="M20.8 14a9 9 0 0 1-10.9-11A9.25 9.25 0 1 0 20.8 14Z"/>') + '</svg></button>';
export type ConversationList = { conversations: { id: string; title: string }[]; selected?: string };
// The first screen: one question and the composer under it. Everything else about the demo is one line below the composer.
const onboarding = '<div class="onboarding"><p class="welcome-mark"><span>SMO</span>Welcome to ShowMeOut</p><h1>What are you looking for today?</h1>' +
  '<p>Describe it in your own words. I search the shops and show what they have.</p></div>';
const suggestions = ['A blue shirt', 'Running shoes under 500,000 VND', 'A dress for a party', 'A gift for my mother'];
// A chat link from an ended guest session: one short line and one button to start over, in the shop's own look.
export function endedConversationPage(theme: Theme = 'auto') {
  return '<!doctype html>' + htmlTag(theme) + '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chat ended · ShowMeOut</title><style>' +
    ':root{color-scheme:light dark;--ink:light-dark(#222624,#e9eee9);--on-ink:light-dark(#fff,#171c19);--muted:light-dark(#69716a,#a7b2aa);--line:light-dark(#dce1d9,#363f39);--paper:light-dark(#f7f8f4,#151a17);--card:light-dark(#fff,#1f2622);--yellow:#eeef79}:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}*{box-sizing:border-box}' +
    'body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:16px;background:var(--paper);color:var(--ink);font:16px/1.5 "Segoe UI",system-ui,sans-serif}' +
    '.ended{width:100%;max-width:360px;background:var(--card);border:1px solid var(--line);border-radius:18px;box-shadow:0 8px 24px rgba(34,38,36,.06);padding:32px 24px;text-align:center}' +
    '.mark{display:inline-block;background:var(--yellow);color:#222624;padding:6px 9px;border-radius:8px;font-size:12px;font-weight:650;margin-bottom:18px}h1{font-size:20px;font-weight:600;margin:0 0 6px}' +
    'p{margin:0 0 22px;color:var(--muted);font-size:14px}a.start{display:block;background:var(--ink);color:var(--on-ink);text-decoration:none;font-weight:600;padding:12px 16px;border-radius:12px}' +
    'a.start:focus-visible{outline:3px solid light-dark(#566e40,#b3cc93);outline-offset:3px}</style></head><body><main class="ended"><span class="mark">SMO</span><h1>This chat has ended</h1>' +
    '<p>Start a new chat to keep shopping.</p><a class="start" href="/">Start a new chat</a></main></body></html>';
}

export function renderShoppingPage(messages: ChatMessage[], csrf: string | undefined, pending: boolean, available: boolean, state?: ShoppingState, history?: ConversationList, theme: Theme = 'auto') {
  const sidebar = '<aside id="sidebar" class="sidebar"><a class="brand" href="/"><span>SMO</span>ShowMeOut</a><details id="sidebar-box" open><summary>Chats</summary><div class="sidebar-body">' +
    (csrf ? '<form class="new-chat" method="post" action="/conversations"><input type="hidden" name="csrf" value="' + escape(csrf) + '"><button type="submit">+ New chat</button></form>' : '') +
    '<nav aria-label="Saved conversations">' + (history?.conversations.length ? '<ul>' + history.conversations.map(item => '<li><a href="/?c=' + escape(item.id) + '"' + (item.id === history.selected ? ' aria-current="page"' : '') + '>' + escape(item.title || 'New chat') + '</a></li>').join('') + '</ul>' : '<p class="muted">No saved conversations yet.</p>') +
    '</nav><p class="muted guest-note">Chats and cart are cleared after ' + guestIdleMinutes() + ' minutes without activity.</p></div></details></aside>';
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
  const waiting = checkouts.filter(checkout => checkout.body.status === 'requires_escalation').length;
  const sessionEnded = state?.unavailable && failureInfo?.step === 'shopping_session' && status === 401;
  const images = new Map(catalogGroups(messages.flatMap(message => message.results ?? [])).flatMap(group => group.products).flatMap(product => product.variants).map(variant => [variant.id, variant.image]));
  // The cart button always opens the drawer, also when the cart is empty. Its badge is the number of items; a dot says that an
  // order still waits for the shopper (or that the cart needs a look), because the drawer that explains it is closed.
  const attention = waiting > 0 || pending || Boolean(state?.unavailable);
  const cartButton = '<button type="button" id="cart-button" class="cart-button" aria-expanded="false" aria-controls="cart-drawer" aria-label="Cart, ' +
    (count ? count + (count === 1 ? ' item' : ' items') : 'empty') + (waiting ? ', ' + waiting + (waiting === 1 ? ' order' : ' orders') + ' waiting for your confirmation' : attention ? ', needs attention' : '') + '">' + bagIcon +
    '<span class="cart-word">Cart</span>' + (count ? '<span class="cart-badge">' + count + '</span>' : '') + (attention ? '<span class="cart-dot"></span>' : '') + '</button>';
  // The drawer: a header with the item count, the checkouts waiting for confirmation (one per shop, each with its own retailer page),
  // then one block per shop with its items, the total and the checkout button.
  const commerce = '<aside id="cart-drawer" class="cart-drawer" aria-label="Cart"><section id="shopping-state" class="cart-card" aria-labelledby="cart-title" data-csrf="' + escape(csrf) + '" data-revision="' + escape(revision) + '">' +
    '<div class="cart-head"><div class="cart-heading"><h2 id="cart-title" tabindex="-1">Your cart</h2>' +
    (count ? '<p>' + count + (count === 1 ? ' item' : ' items') + (shopCount > 1 ? ' from ' + shopCount + ' shops' : '') + '</p>' : '') +
    '</div><button type="button" class="icon-button" data-cart-close aria-label="Close cart">' + closeIcon + '</button></div><div class="cart-scroll">' +
    (state?.summary && !routineSummary(state.summary, checkouts) ? '<p class="cart-note" role="status">' + escape(state.summary) + '</p>' : '') +
    (sessionEnded ? '<p class="cart-alert" role="alert">Your guest shopping session ended after ' +
      guestIdleMinutes() + ' minutes without activity, so its cart was cleared. Refresh the page to start a new session.</p>' :
      state?.unavailable ? '<p class="cart-alert" role="alert">Current shopping state is unavailable. Changes are disabled. Refresh to review confirmed state.' +
      (failure ? ' ' + escape(failure + failureStatus) + '.' : '') + '</p>' : '') +
    // After "Check out only <shop>", the drawer shows that shop's checkout alone (see the script): its page, or back to the cart or the shop.
    '<div class="focus-bar" hidden><p class="focus-note"></p><div class="commerce-buttons"><button type="button" class="secondary" data-focus-cart>Back to cart</button><button type="button" class="link" data-focus-shop>Back to shop</button></div></div>' +
    '<p id="commerce-status" role="status" aria-live="polite">' + (pending ? 'Outcome pending. Recover the original request before another change.' : '') + '</p>' +
    '<button id="recover-shopping" class="primary" data-key="' + escape(state?.pending?.key) + '"' + (pending ? '' : ' hidden') + '>Recover original request</button>' +
    (checkouts.length ? '<div class="checkouts">' + (checkouts.length > 1 ? '<h3 class="split-note">Your order is split into ' + checkouts.length +
      ' parts, one confirmation page per shop. Confirm each page in turn.</h3>' : '') +
      checkouts.map(checkout => shoppingResource(checkout, 'checkout', disabled, images)).join('') + grandTotal(checkouts) +
      (items.length ? '<p class="remaining-note">The rest is still in your cart. <a class="remaining-cart" href="#cart-remaining">View remaining cart</a></p>' : '') + '</div>' : '') +
    (shopCount > 1 ? '<p class="cart-note cart-split">Each shop confirms its own order. Check out one shop, or all of them at once.</p>' : '') +
    (state?.cart && items.length ? shoppingResource(state.cart, 'cart', disabled, images) : checkouts.length || state?.unavailable ? '' :
      '<div class="cart-empty"><span aria-hidden="true">' + bagIcon + '</span><p><strong>Your cart is empty</strong></p><p>Press Add to cart on a product and it shows up here.</p><button type="button" class="secondary" data-cart-close>Keep shopping</button></div>') +
    '</div></section></aside><div id="cart-scrim" class="cart-scrim" data-cart-close></div>' + policyDialog;
  const latest = [...messages].reverse().find(message => message.results?.length)?.results ?? [];
  const groups = catalogGroups(latest);
  const products = [...new Map(groups.flatMap(group => group.products).map(product => [product.id, product])).values()];
  const cards = groups.map(group => '<section class="query-group"><h3>' + escape(group.query) + '</h3><div class="product-rail" tabindex="0" role="region" aria-label="Products for ' + escape(group.query) + '">' +
    (group.products.map(product => { const first = product.variants[0]; return '<article class="product-card"><img src="' + escape(first?.image ?? '/assets/product-placeholder.svg') +
      '" loading="lazy" alt="' + (first?.photo ? 'Photograph of ' : 'Synthetic illustration of ') + escape(product.title) + '"><div><h4>' + escape(product.title) + '</h4>' +
      quickAdd(product, disabled) + '<button class="detail-button" data-open="detail-' + escape(product.id) + '">Other sizes and sellers</button></div></article>'; }).join('') || '<p class="empty">' + escape(group.unavailable ?? 'No products returned. Send a new message to search again.') + '</p>') + '</div></section>').join('');
  const details = products.map(product => productDetail(product, disabled)).join('');
  const empty = !messages.length;
  const off = !available || !csrf ? ' disabled' : '';
  return '<!doctype html>' + htmlTag(theme) + '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ShowMeOut · shopping assistant</title><style>' + shoppingStyles +
    '</style><script src="/assets/shopping.js" defer></script></head><body><a class="skip" href="#content">Skip to content</a><div class="app-shell">' + sidebar + '<main id="content" tabindex="-1"' + (empty ? ' class="empty"' : '') + '><header>' + themeButton('dark') + themeButton('light') + cartButton + '</header>' +
    '<div id="chat-scroll" role="region" aria-label="Conversation and shopping results" tabindex="0"><div class="column">' + (empty ? onboarding : '<h1 class="sr">ShowMeOut shopping assistant</h1>') + '<section id="transcript" aria-label="Conversation">' +
    messages.map(message => '<article class="message ' + (message.role === 'user' ? 'user' : 'assistant') + '"><span class="speaker">' + (message.role === 'user' ? 'You' : 'SMO') +
      '</span><div class="message-body">' + (message.role === 'model' ? catalogActivity(message.results ?? []) : '') + '<p>' + escape(message.text) + '</p></div></article>').join('') + typingIndicator + '</section>' +
    '<section id="shop-block" aria-label="Shopping results"' + (groups.length ? '' : ' hidden') + '><div id="shop-list">' + cards + '</div>' + details + '</section>' +
    // The drawer is closed on arrival, so what blocks shopping is also said here.
    (pending ? '<p class="notice" role="status">A shopping request is pending. <a href="/shopping">Recover the original request</a>.</p>' : '') +
    (sessionEnded ? '<p class="notice" role="status">You were away for a while, so your guest session and cart were cleared. <a href="/">Start again</a></p>' :
      state?.unavailable ? '<p class="notice" role="status">Your cart could not be loaded, so adding products is paused. <a href="/">Try again</a></p>' : '') +
    (!available || !csrf ? '<p class="notice" role="status">Chat is unavailable. You can still <a href="/search?q=tee">browse products</a> and <a href="/shopping">use shopping & recovery</a>.</p>' : '') +
    '</div></div><form id="composer" method="post" action="/chat"' + (history?.selected ? ' data-conversation="' + escape(history.selected) + '"' : '') + '><input type="hidden" name="csrf" value="' + escape(csrf) + '"><label for="prompt" class="sr">What are you looking for?</label>' +
    '<div class="composer-box"><textarea id="prompt" name="prompt" maxlength="1000" rows="1" placeholder="A blue shirt and a pair of jeans…" required' + off +
    '></textarea><div class="composer-tools">' + categoryPicker(Boolean(csrf)) + '<button type="submit" class="send-button" aria-label="Send message"' + off + '>' + sendIcon + '</button></div></div><p id="chat-status" role="status" aria-live="polite"></p>' +
    (empty ? '<div class="suggestions" role="group" aria-label="Try one of these">' + suggestions.map(text => '<button type="button" data-suggestion' + off + '>' + escape(text) + '</button>').join('') + '</div>' : '') +
    '<p class="fine-print">Demo shop: no payment is taken. ' + policyButton() + '</p></form><div id="toast" class="toast" role="status" hidden><span></span><button type="button" class="link" data-cart-open>View cart</button></div></main>' + commerce + '</div></body></html>';
}
// What the drawer already shows needs no sentence about it: the items themselves, or the checkout card of the order.
function routineSummary(summary: string, checkouts: NonNullable<ShoppingState['cart']>[]) {
  return ['Added to the retailer cart.', 'Cart updated.', 'Cart canceled.'].includes(summary) ||
    checkouts.length > 0 && /^(Checkout created;|Created a checkout for each)/.test(summary) ||
    checkouts.some(checkout => checkout.body.status === 'completed') && summary === 'Order placed. No payment was collected.';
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
    escape(product.variants[0]?.image ?? '/assets/product-placeholder.svg') + '" alt="' + (product.variants[0]?.photo ? 'Photograph of ' + escape(product.title) : 'Synthetic illustration') + '"><div><h2>' + escape(product.title) + '</h2>' + shopStep + optionStep + '</div></div></section>';
}
// A product card adds its first offer that can be bought (quantity 1) in one click and says which offer that is; the detail
// lists every other size, colour and seller, each with its own Add to cart.
function quickAdd(product: ReturnType<typeof catalogGroups>[number]['products'][number], disabled: boolean) {
  const offer = product.variants.find(variant => variant.selectable);
  if (!offer) return '<p class="muted quick-none">Not available right now.</p>';
  const label = [offer.options.map(option => option.label).join(' / '), offer.seller].filter(Boolean).join(' · ');
  return '<p class="card-price">' + escape(money(offer.price)) + '</p><small class="quick-offer">' + escape(label) + '</small><button class="add-button quick-add" data-variant="' + escape(offer.id) + '" data-title="' + escape(offer.title) + '" data-key="' + randomUUID() + '" aria-label="Add ' + escape(offer.title) + ' to cart"' +
    (disabled ? ' disabled' : '') + '>Add to cart</button>';
}
const statusLabels: Record<string, string> = { requires_escalation: 'Waiting for your confirmation', completed: 'Order placed', incomplete: 'Expired', canceled: 'Canceled' };
const totalLabels: Record<string, string> = { subtotal: 'Subtotal', discount: 'Discount', total: 'Total' };
// A drawn arrow, not the "↑" character: a glyph sits wherever its font puts it inside the line, so it never looks centred in a circle.
const sendIcon = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg>';
const bagIcon ='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/></svg>';
const closeIcon = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const trashIcon = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';
function shoppingResource(resource: NonNullable<ShoppingState['cart']>, kind: 'cart'|'checkout', disabled: boolean, images: Map<string, string>) {
  const body = resource.body;
  const cart = kind === 'cart';
  const editable = cart || body.status === 'requires_escalation';
  const amount = (value: number) => escape(money({amount:value,currency:body.currency}));
  const messages = (body.messages ?? []).map((message: any) => '<p class="cart-msg">' + escape(message.content) + '</p>').join('');
  // One product card per line: picture, name, unit price, a quantity stepper and Remove. A quantity change saves itself (see the script).
  const line = (line: any) => { const image = images.get(line.item.id); return '<div class="cart-line"><img src="' + escape(image ?? '/assets/product-placeholder.svg') + '"' + (image ? '' : ' data-image-for="' + escape(line.item.id) + '"') + ' alt="" loading="lazy">' +
    '<div class="line-info"><span class="line-title">' + escape(line.item.title) + '</span><span class="line-unit">' + amount(line.item.price) + ' each</span>' +
    (cart ? '<span class="stepper"><button type="button" data-step="-1" aria-label="One less ' + escape(line.item.title) + '"' + (line.quantity <= 1 ? ' disabled' : '') + '>−</button>' +
      '<input class="line-qty" name="quantity_' + escape(line.item.id) + '" aria-label="Quantity for ' + escape(line.item.title) + '" type="number" min="0" max="20" value="' + line.quantity + '" required>' +
      '<button type="button" data-step="1" aria-label="One more ' + escape(line.item.title) + '"' + (line.quantity >= 20 ? ' disabled' : '') + '>+</button></span>' :
      '<span class="line-qty-read">× ' + escape(line.quantity) + '</span>') + '</div>' +
    '<div class="line-side"><span class="line-total">' + amount(line.item.price * line.quantity) + '</span>' +
    (cart ? '<button type="button" class="line-remove" data-remove="' + escape(line.item.id) + '" aria-label="Remove ' + escape(line.item.title) + '">' + trashIcon + 'Remove</button>' : '') + '</div></div>'; };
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
  const head = cart ? '' : '<div class="checkout-head"><h4>Checkout' + (shop ? ' · ' + escape(shop) : '') + '</h4><span class="pill pill-' + escape(body.status) + '">' +
    escape(statusLabels[body.status] ?? body.status) + '</span></div>';
  const sellerId = !cart && shops.length === 1 ? shops[0]!.id : undefined;
  return '<article class="owned-resource ' + (cart ? 'cart-body" id="cart-remaining' : 'checkout-card"' + (sellerId ? ' data-seller="' + escape(sellerId) + '" data-shop="' + escape(shop ?? 'this shop') + '"' : '') +
    ' data-status="' + escape(body.status) + '" data-id="' + escape(body.id)) + '">' + head + messages +
    '<form class="commerce-form" id="form-' + escape(body.id) + '" data-kind="' + kind + '" data-id="' + escape(body.id) + '" data-revision="' + escape(responseRevision(resource)) + '" data-key="' + randomUUID() + '"><fieldset' + (disabled || !editable ? ' disabled' : '') + '><legend class="sr">Retailer-confirmed items' + (cart && shop ? ' from ' + escape(shop) : '') + '</legend>' +
    groups +
    (cart ? '<details class="voucher"' + (codes ? ' open' : '') + '><summary>Discount code</summary><div class="voucher-row"><input id="codes-' + escape(body.id) + '" name="codes" aria-label="Discount codes, separated by commas" maxlength="400" value="' + codes + '" placeholder="SAVE10"><button class="secondary" name="action" value="update">Apply</button>' +
        (codes ? '<button type="button" class="link" data-clear-vouchers>Remove</button>' : '') + '</div></details>' +
      '<button class="link danger empty-cart" name="action" value="cancel">Empty cart</button><div class="cart-pay">' + totals +
      (shops.length <= 1 ? '<button class="primary" name="action" value="checkout">Check out' + (total !== undefined ? ' · ' + amount(total) : '') + '</button>' :
        shops.every(group => group.id) ? '<button class="primary" name="action" value="checkout_all">Check out all ' + shops.length + ' shops' + (total !== undefined ? ' · ' + amount(total) : '') + '</button>' : '') +
      '<p class="pay-note">Next: you confirm the order on the shop’s own page.</p></div>' :
      totals + '<input type="hidden" name="codes" value="' + codes + '">') +
    '</fieldset></form>' +
    (kind === 'checkout' && body.status === 'requires_escalation' && body.continue_url ? '<p class="handoff"><a href="/shopping/handoff/' + escape(body.id) + '" class="cta-link" target="_blank" rel="noopener noreferrer">Confirm on ' + (shop ? escape(shop) + '’s' : 'the shop’s') + ' page<span class="sr"> (new tab)</span> <span aria-hidden="true">↗</span></a><small>Opens in a new tab. Come back here after you confirm: the status updates by itself. <a href="/" data-check-status>Check now</a></small></p>' : '') +
    // Cancelling belongs to the same form as its items, and sits after the page link because it is the rarer choice.
    (!cart && editable ? '<button class="link danger" form="form-' + escape(body.id) + '" name="action" value="cancel"' + (disabled ? ' disabled' : '') + '>Cancel checkout</button>' : '') +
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

// Opens ShowMeOut's terms. A shop's own terms are not here: they are on that shop's checkout page, next to the order it covers.
const policyButton = () => '<button type="button" class="link policy-button" data-policies aria-haspopup="dialog">ShowMeOut terms</button>';
// ShowMeOut's own terms, written in the repository and rendered here: no shop's text and no network read. Each shop's delivery,
// returns and contact terms belong to that shop and appear on its checkout page, where the buyer confirms the order.
const policyDialog = '<dialog id="policy-dialog" class="policy-sheet" aria-labelledby="policy-title">' +
  '<div class="policy-head"><span class="policy-mark" aria-hidden="true">' + bagIcon + '</span>' +
  '<div class="policy-heading"><h2 id="policy-title">' + escape(platformPolicyTitle) + '</h2><p class="policy-shop">' + escape(platformPolicyLead) + '</p></div>' +
  '<button type="button" class="policy-close" data-policy-close aria-label="Close the terms">×</button></div>' +
  '<div class="policy-body">' +
  platformPolicy.map(section => '<section><h3>' + escape(section.title) + '</h3>' +
    section.lines.map(line => '<p>' + escape(line) + '</p>').join('') + '</section>').join('') +
  '<p class="policy-foot">ShowMeOut terms of ' + escape(platformPolicyVersion) + '. Each shop sets its own delivery, returns and contact terms; you read them on that shop\'s checkout page before you confirm.</p>' +
  '</div></dialog>';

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
:root{color-scheme:light dark;--column:1000px;--ink:light-dark(#222624,#e9eee9);--on-ink:light-dark(#fff,#171c19);--muted:light-dark(#626a63,#a7b2aa);--line:light-dark(#dce1d9,#363f39);--paper:light-dark(#f7f8f4,#151a17);--side:light-dark(#eff1ea,#1a201c);--card:light-dark(#fff,#1f2622);--raised:light-dark(#f7f8f4,#242c27);--placeholder:light-dark(#757575,#98a39b);--yellow:#eeef79;--on-yellow:#222624;
--soft:light-dark(#e9ece4,#2b332e);--tint:light-dark(#f0f3e7,#252d26);--note:light-dark(#f0f2eb,#262d28);--notice:light-dark(#eef0dc,#31351f);--chip:light-dark(#eceee3,#2b332e);--row:light-dark(#fbfcf9,#222924);--hover:light-dark(#e3e6dc,#28302a);--current:light-dark(#dde1d4,#313b34);--field:light-dark(#cbd1c4,#4a564e);--chip-line:light-dark(#d7dbd0,#434e47);--hover-line:light-dark(#aeb6a4,#6b786f);--scroll:light-dark(#c3c9bb,#4a564e);--danger:light-dark(#8a1c1c,#ffb3ab);--danger-bg:light-dark(#fbeaea,#3d2221);--danger-pill:light-dark(#f3e9e9,#3d2221);--good:light-dark(#2f6b3a,#93d8a3);--good-bg:light-dark(#e3f1e6,#1f3626);--alert-dot:light-dark(#c2410c,#fb8a4c);--picked:light-dark(#40532d,#bcd39c);--body-text:light-dark(#4a514b,#c3ccc5);--focus:light-dark(#566e40,#b3cc93);--shine:light-dark(#f3f5ef,#39433c);--focus-glow:light-dark(rgba(86,110,64,.25),rgba(179,204,147,.3));--scrim:light-dark(rgba(34,38,36,.42),rgba(0,0,0,.62))}
/* Without a choice the page follows the device. The shopper's choice is on <html>, put there by the server, so a reload never flashes. */
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;height:100vh;height:100dvh;overflow:hidden;background:var(--paper);color:var(--ink);font:16px/1.5 "Segoe UI",system-ui,sans-serif;overflow-wrap:anywhere}
a{color:inherit}button,input,textarea{font:inherit}::placeholder{color:var(--placeholder);opacity:1}button{cursor:pointer}button:disabled,input:disabled{cursor:not-allowed;opacity:.5}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}#cart-title:focus,#content:focus{outline:none}
.app-shell{height:100%;display:flex}.brand{white-space:nowrap;display:flex;align-items:center;gap:10px;text-decoration:none;font-weight:650}.brand span,.welcome-mark span{background:var(--yellow);color:var(--on-yellow);padding:6px 8px;font-size:12px;line-height:1.2;border-radius:6px;font-weight:650}
.sidebar{flex:none;width:260px;overflow-y:auto;background:var(--side);border-right:1px solid var(--line);padding:18px 14px}.sidebar .brand{padding:0 8px 14px}.sidebar summary{display:none}.sidebar ul{list-style:none;margin:14px 0 0;padding:0}.sidebar li a{display:block;padding:8px 10px;border-radius:8px;font-size:14px;text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sidebar li a:hover{background:var(--hover)}.sidebar li a[aria-current=page]{background:var(--current);font-weight:600}.new-chat{margin:0}.new-chat button{width:100%;text-align:left;background:var(--card)}.new-chat button:hover{border-color:var(--ink)}.sidebar p{font-size:12px;padding:0 10px}.product-rail,.cart-scroll,#chat-scroll{scrollbar-width:thin;scrollbar-color:var(--scroll) transparent}
main{position:relative;flex:1;min-width:0;min-height:0;display:flex;flex-direction:column}header{flex:none;display:flex;justify-content:flex-end;gap:10px;padding:14px 20px 8px}
.column,#composer{width:min(100% - 40px,var(--column));margin:0 auto}#chat-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior-y:contain;scrollbar-gutter:stable both-edges;padding:8px 0}
/* The first screen: the question and the composer stand together in the middle of the page. */
main.empty{--column:760px;justify-content:center}main.empty header{position:absolute;top:0;right:0}main.empty #chat-scroll{flex:0 1 auto}main.empty #composer{margin-bottom:9vh}.onboarding{text-align:center;padding:8px 0 20px}.welcome-mark{display:inline-flex;align-items:center;gap:10px;margin:0;color:var(--muted);font-size:15px}.onboarding>p:last-child{margin:0;color:var(--muted)}main:not(.empty) .onboarding,main:not(.empty) .suggestions{display:none}
h1{font-size:clamp(28px,3.4vw,42px);line-height:1.17;font-weight:500;letter-spacing:-.03em;margin:16px 0 10px;text-wrap:balance}h2{font-weight:550;line-height:1.3}h3{font-size:14px;margin:20px 0 10px;font-weight:600}h4{font-size:15px;line-height:1.3;margin:0}
.muted,small{color:var(--muted)}.message{margin:18px 0;scroll-margin-top:12px;display:flex;gap:12px;align-items:flex-start}.message-body{min-width:0;max-width:min(100% - 44px,72ch)}.message p{margin:0;white-space:pre-wrap}.speaker{font-size:10px;flex:none;background:var(--yellow);color:var(--on-yellow);padding:7px 4px;border-radius:50%;width:32px;text-align:center}
.catalog-activity{margin-bottom:4px;font-size:13px}.catalog-activity summary{width:fit-content;cursor:pointer;padding:6px 0;color:var(--muted)}.activity-count{margin-left:8px;font-variant-numeric:tabular-nums}.catalog-activity ul{list-style:none;margin:0;padding:0 0 6px;max-height:12rem;overflow-y:auto}.activity-row{display:flex;flex-wrap:wrap;gap:4px 10px;padding:7px 0;border-top:1px solid var(--line);align-items:baseline}.activity-kind{font-weight:600;min-width:6.5em}.activity-label{flex:1;min-width:6em}.activity-result{color:var(--muted);white-space:nowrap}
.user{justify-content:flex-end}.user .speaker{display:none}.user p{background:var(--soft);padding:12px 18px;border-radius:18px 18px 3px 18px}
/* The photographs have this grey in their own pixels, so their tile keeps it in both themes. */
.product-rail{display:flex;gap:10px;overflow-x:auto;padding:4px 2px 14px;scroll-padding-inline:16px;overscroll-behavior-x:contain}.product-card{flex:0 0 clamp(200px,60vw,232px);background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:12px;min-width:0}.product-card img{width:100%;height:170px;object-fit:contain;flex:none;border-radius:8px;background:#f2f2ef}.product-card>div{min-width:0;display:flex;flex-direction:column;align-items:flex-start;flex:1}.product-card h4{min-height:2.6em;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}.product-card .card-price{font-size:16px;font-weight:650;margin:8px 0 2px}.product-card .quick-none{font-size:13px;margin:8px 0 auto}.product-card button{width:100%}
button{border:1px solid var(--line);border-radius:8px;padding:8px 12px;background:var(--card);color:var(--ink)}.detail-button{font-size:13px;padding:6px 8px;border-color:transparent;color:var(--muted)}.detail-button:hover{border-color:var(--line);color:var(--ink)}.back{margin:12px 0;border:0;background:transparent;padding:8px 0}.detail-layout{display:grid;grid-template-columns:220px minmax(0,1fr);gap:24px;background:var(--card);padding:20px;border:1px solid var(--line);border-radius:14px}.detail-image{width:100%;max-height:280px;object-fit:contain;border-radius:10px}.product-detail h2{font-size:24px;margin:10px 0}.product-detail p{font-size:14px}
.offers{min-width:0}.offer{display:flex;align-items:center;gap:10px;padding:10px;border:1px solid var(--line);border-radius:10px;margin-bottom:8px;background:var(--row)}.offer-info{flex:1;min-width:0}.offer strong{font-size:13px}.offer small{display:block;font-size:11px;margin-top:3px}.offer{cursor:pointer}.quick-add{background:var(--ink);color:var(--on-ink);border-color:var(--ink);font-size:14px;font-weight:600;margin:auto 0 4px}.quick-offer{font-size:12px;margin-bottom:12px}.offer .add-button{flex:none;background:var(--ink);color:var(--on-ink);border-color:var(--ink);font-size:13px;font-weight:600}.quantity{display:flex;align-items:center;gap:12px;font-size:13px;margin:14px 0}.quantity input{width:65px;padding:5px;border:1px solid var(--line);border-radius:6px}.selection-status{color:var(--picked);font-size:13px}
.step-title{font-size:15px;margin:4px 0 2px}.step-title:focus,.shop-bar strong:focus{outline:none}.shop-count{margin:0 0 10px}.shop-list{display:flex;flex-direction:column;gap:8px}.shop-row{display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--row);cursor:pointer}.shop-row.off{opacity:.6;cursor:default}.shop-avatar{flex:none;width:34px;height:34px;border-radius:8px;background:var(--yellow);color:var(--on-yellow);display:grid;place-items:center;font-weight:650}.shop-info{flex:1;min-width:0}.shop-info strong{display:block;font-size:14px}.shop-info small{display:block;font-size:11px;margin-top:2px}.shop-price{font-weight:650;font-size:14px;white-space:nowrap}.shop-choose{flex:none;background:var(--ink);color:var(--on-ink);border-color:var(--ink);font-size:13px;font-weight:600}
.shop-bar{display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid var(--ink);border-radius:10px;background:var(--tint);margin:6px 0}.shop-bar>span{flex:1;min-width:0}.shop-range{text-align:center;margin:10px 0 0;font-size:12px}.pager{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:8px 0 4px}.pager button{min-width:36px;padding:6px 10px}.pager button.current{background:var(--ink);color:var(--on-ink);border-color:var(--ink)}.pager .gap{align-self:center;color:var(--muted)}
.focus-bar{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid var(--ink);border-radius:14px;background:var(--tint)}.focus-note{margin:0;font-size:13px}#shopping-state.focus-one .cart-body,#shopping-state.focus-one .cart-note,#shopping-state.focus-one .split-note,#shopping-state.focus-one .grand-total,#shopping-state.focus-one .remaining-note,#shopping-state.focus-one .checkout-card:not(.focused){display:none}
#composer{flex:none;padding:8px 0 10px;z-index:3}.composer-box{display:flex;flex-direction:column;gap:6px;background:var(--card);border:1px solid var(--field);border-radius:20px;padding:14px 12px 10px;box-shadow:0 2px 14px rgba(34,38,36,.06)}
/* The whole rounded box is the focus ring: an outline around the bare textarea drew a square inside the rounded border. */
.composer-box:focus-within{border-color:var(--focus);box-shadow:0 0 0 3px var(--focus-glow)}.composer-box textarea:focus-visible{outline:none}
.composer-box textarea{width:100%;min-width:0;resize:none;border:0;background:transparent;min-height:34px;max-height:180px;padding:4px 6px;field-sizing:content}
/* Grid centring, not the text baseline, puts the arrow in the middle of the circle. */
.send-button{display:grid;place-items:center;background:var(--ink);color:var(--on-ink);flex:none;width:38px;height:38px;padding:0;border-radius:50%;line-height:1}#chat-status{font-size:13px;margin:8px 0}#chat-status:empty{display:none}.notice{padding:12px 14px;background:var(--notice);font-size:14px;border-radius:10px}
.suggestions{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:16px 0 4px}.suggestions button{border-radius:999px;padding:7px 14px;font-size:14px;background:transparent}.suggestions button:hover:not(:disabled){background:var(--card);border-color:var(--ink)}
.fine-print{margin:8px 0 0;text-align:center;font-size:12px;color:var(--muted)}button.policy-button{font-size:12px;padding:0 2px;color:inherit}
.skip{position:absolute;left:-9999px}.skip:focus{left:12px;top:8px;background:var(--card);padding:6px;z-index:5}[hidden]{display:none!important}
.theme-button{display:grid;place-items:center;flex:none;width:42px;height:42px;padding:0;border-radius:50%}.theme-button:hover{border-color:var(--ink)}
/* Only the other theme is offered. Without a choice the device decides which one that is. */
[data-theme-to=light],[data-theme=dark] [data-theme-to=dark]{display:none}[data-theme=dark] [data-theme-to=light]{display:grid}
@media(prefers-color-scheme:dark){:root:not([data-theme]) [data-theme-to=dark]{display:none}:root:not([data-theme]) [data-theme-to=light]{display:grid}}
.cart-button{position:relative;display:flex;align-items:center;gap:8px;height:42px;padding:0 14px;border-radius:999px;font-size:14px;font-weight:600}.cart-button:hover,.cart-button[aria-expanded=true]{border-color:var(--ink)}.cart-badge{display:grid;place-items:center;min-width:22px;height:22px;padding:0 6px;border-radius:999px;background:var(--ink);color:var(--on-ink);font-size:12px;line-height:1;font-variant-numeric:tabular-nums}.cart-dot{position:absolute;top:-1px;right:3px;width:12px;height:12px;border-radius:50%;background:var(--alert-dot);border:2px solid var(--paper)}
/* Wide screens: the drawer stands beside the chat, so shopping goes on while it is open. Below that it slides over the page. */
.cart-drawer{flex:none;width:420px;margin-right:-420px;visibility:hidden;background:var(--card);border-left:1px solid var(--line)}.cart-drawer.open{margin-right:0;visibility:visible}.cart-scrim{display:none}.app-shell{overflow:clip}
.cart-card{height:100%;display:flex;flex-direction:column}.cart-head{flex:none;display:flex;align-items:center;gap:12px;padding:16px 16px 12px 20px;border-bottom:1px solid var(--line)}.cart-heading{flex:1;min-width:0}.cart-heading h2{margin:0;font-size:18px}.cart-heading p{margin:0;font-size:13px;color:var(--muted)}.icon-button{display:grid;place-items:center;width:38px;height:38px;padding:0;border-color:transparent;border-radius:50%}.icon-button:hover{background:var(--side)}
.cart-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:16px 20px 0;display:flex;flex-direction:column;gap:14px}.cart-scroll::after{content:"";flex:none;height:1px}#commerce-status{margin:0;font-size:13px}#commerce-status:empty{display:none}
.cart-note{margin:0;padding:10px 12px;border-radius:10px;background:var(--note);font-size:13px}.cart-alert{margin:0;padding:10px 12px;border-radius:10px;background:var(--danger-bg);color:var(--danger);font-size:13px}.cart-empty{margin:auto;padding:0 12px 60px;text-align:center;font-size:14px;color:var(--muted)}.cart-empty>span{display:inline-grid;place-items:center;width:64px;height:64px;border-radius:50%;background:var(--side);margin-bottom:10px}.cart-empty svg{width:28px;height:28px}.cart-empty p{margin:2px 0}.cart-empty strong{color:var(--ink);font-size:16px}.cart-empty button{margin-top:16px}
.toast{position:absolute;top:66px;right:20px;z-index:4;display:flex;align-items:center;gap:12px;max-width:min(360px,calc(100% - 40px));padding:10px 14px;border-radius:12px;background:var(--ink);color:var(--on-ink);font-size:14px;box-shadow:0 8px 24px rgba(34,38,36,.2)}.toast button{color:var(--on-ink);white-space:nowrap}
.owned-resource{margin:0}.commerce-form fieldset{min-width:0;border:0;padding:0;margin:0;display:flex;flex-direction:column;gap:12px}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.shop-group{display:flex;flex-direction:column}.shop-head{display:flex;align-items:center;gap:10px;padding-bottom:4px}.shop-head h4{flex:1;margin:0;font-size:14px}.shop-mark{flex:none;display:grid;place-items:center;width:26px;height:26px;border-radius:8px;background:var(--ink);color:var(--on-ink);font-size:12px;font-weight:650}.shop-subtotal{font-size:12px;color:var(--muted);white-space:nowrap}
.cart-line{display:flex;gap:12px;padding:12px;margin-top:8px;border:1px solid var(--line);border-radius:12px}.cart-line img{flex:none;width:68px;height:76px;object-fit:contain;border-radius:8px;background:#f2f2ef}.line-info{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:2px}.line-title{font-size:14px;font-weight:600;line-height:1.35}.line-unit,.line-qty-read{font-size:12px;color:var(--muted)}
.stepper{display:inline-flex;align-items:center;margin-top:6px;border:1px solid var(--line);border-radius:8px}.stepper button{width:32px;height:32px;padding:0;border:0;background:transparent;font-size:17px;line-height:1}.stepper button:hover:not(:disabled){background:var(--side)}.line-qty{width:34px;height:32px;padding:0;border:0;background:transparent;text-align:center;font-size:14px;appearance:textfield;-moz-appearance:textfield}.line-qty::-webkit-inner-spin-button{appearance:none}
.line-side{flex:none;display:flex;flex-direction:column;align-items:flex-end;justify-content:space-between}.line-total{font-size:14px;font-weight:650;font-variant-numeric:tabular-nums;white-space:nowrap}.line-remove{display:flex;align-items:center;gap:4px;height:32px;border:0;background:transparent;font-size:13px;padding:0 4px;color:var(--muted)}.line-remove:hover{color:var(--danger)}
/* The total and Check out stay in view however long the cart is. */
.cart-pay{position:sticky;bottom:0;margin:0 -20px;padding:0 20px 14px;background:var(--card);border-top:1px solid var(--line)}.cart-pay .cart-totals{border:0}.cart-pay .primary{width:100%;padding:13px;margin-top:8px}.pay-note{margin:8px 0 0;font-size:12px;color:var(--muted);text-align:center}.empty-cart{align-self:flex-start;padding:0}
.commerce-form .shop-checkout{width:100%;margin-top:8px;background:var(--card);color:var(--ink)}.commerce-form .shop-checkout:hover{background:var(--side)}.cart-totals{margin:0;padding:10px 0 0;border-top:1px solid var(--line)}.cart-totals div{display:flex;justify-content:space-between;padding:3px 0;font-size:13px;color:var(--muted)}.cart-totals dd{margin:0;font-variant-numeric:tabular-nums}.cart-totals .total-discount dd{color:var(--good)}.cart-totals .total-total{padding-top:6px;font-size:16px;color:var(--ink);font-weight:650}
.voucher summary{cursor:pointer;font-size:13px;color:var(--muted)}.voucher-row{display:flex;gap:8px;margin-top:8px}.voucher-row input{flex:1;min-width:0;padding:8px 10px;border:1px solid var(--line);border-radius:8px}
.commerce-buttons{display:flex;gap:8px;flex-wrap:wrap;align-items:center}button.primary{background:var(--ink);color:var(--on-ink);border-color:var(--ink);font-weight:600;padding:10px 14px}.commerce-buttons .primary{margin-left:auto}button.secondary{background:var(--note)}button.link{border:0;background:transparent;padding:6px 4px;text-decoration:underline;text-underline-offset:3px;font-size:13px}button.danger{color:var(--danger)}
.checkouts{display:flex;flex-direction:column;gap:12px}.checkouts>h3{margin:4px 0 0;font-size:13px;font-weight:600}.checkout-card{border:1px solid var(--line);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:10px}.checkout-head{display:flex;align-items:center;gap:10px}.checkout-head h4{flex:1;margin:0;font-size:14px}.pill{font-size:11px;font-weight:600;padding:3px 9px;border-radius:999px;background:var(--notice);white-space:nowrap}.pill-completed{background:var(--good-bg);color:var(--good)}.pill-incomplete,.pill-canceled{background:var(--danger-pill);color:var(--danger)}
.cart-msg{margin:0;font-size:12px;color:var(--muted)}.remaining-note{margin:0;padding:10px 12px;border-radius:10px;background:var(--note);font-size:13px}.grand-total{margin:0}.handoff{margin:0;display:flex;flex-direction:column;gap:6px}#shopping-state a.cta-link{display:block;text-align:center;background:var(--ink);color:var(--on-ink);text-decoration:none;font-weight:600;font-size:14px;padding:11px 14px;border-radius:10px}.handoff small{font-size:11px;text-align:center}.order-done{margin:0;padding:10px 12px;border-radius:10px;background:var(--good-bg);color:var(--good);font-size:13px}
.typing-dots{display:inline-flex;gap:5px;align-items:center;background:var(--soft);padding:14px 16px;border-radius:18px 18px 18px 3px;margin:0}.typing-dots span{width:7px;height:7px;border-radius:50%;background:var(--muted);opacity:.45}
/* The status line pulses while the shop is working, so a slow answer never looks like a frozen page. */
#chat-status.working{display:flex;align-items:center}
@media(prefers-reduced-motion:no-preference){#chat-status.working span.pulse{animation:fade 1.4s ease-in-out infinite}@keyframes fade{0%,100%{opacity:.5}50%{opacity:1}}}
@media(prefers-reduced-motion:no-preference){.typing-dots span{animation:blink 1.2s infinite}.typing-dots span:nth-child(2){animation-delay:.2s}.typing-dots span:nth-child(3){animation-delay:.4s}@keyframes blink{0%,60%,100%{opacity:.45;transform:none}30%{opacity:1;transform:translateY(-3px)}}}
.composer-tools{display:flex;align-items:flex-end;justify-content:space-between;gap:10px}.category-tools{position:relative;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.category-button{font-size:13px;padding:6px 12px;border-radius:999px;background:var(--card)}.category-button::after{content:"";display:inline-block;width:6px;height:6px;margin:0 1px 3px 8px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}.category-button:hover:not(:disabled),.category-button[aria-expanded=true]{background:var(--side);border-color:var(--hover-line)}.category-chips:empty{display:none}.category-chips{display:inline-flex;align-items:center;gap:6px;font-size:13px;background:var(--chip);border:1px solid var(--chip-line);border-radius:999px;padding:4px 8px 4px 12px}.category-chips button{border:0;background:transparent;padding:0 4px;font-size:15px;line-height:1}
.category-popup{position:absolute;left:0;bottom:calc(100% + 8px);z-index:4;width:min(320px,calc(100vw - 48px));background:var(--raised);border:1px solid var(--line);border-radius:14px;box-shadow:0 8px 24px rgba(34,38,36,.12);padding:14px}.category-title{margin:0 0 8px;font-size:12px;font-weight:650;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}.category-list{display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;margin-bottom:12px}.category-option{display:flex;align-items:center;gap:8px;font-size:14px;cursor:pointer}.category-status{margin:8px 0 0;font-size:12px;color:var(--muted)}.category-status:empty{display:none}
/* A sheet, not a dialog box: the shop's own words sit on paper, each fact behind the shop's mark, questions folded away. */
.policy-sheet{width:min(560px,calc(100vw - 32px));max-height:min(85vh,720px);border:0;border-radius:20px;padding:0;color:var(--ink);background:var(--raised);box-shadow:0 18px 50px rgba(34,38,36,.22)}
.policy-sheet::backdrop{background:rgba(34,38,36,.42)}
.policy-head{display:flex;align-items:center;gap:12px;padding:20px 20px 14px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--raised);border-radius:20px 20px 0 0}
.policy-mark{flex:none;display:grid;place-items:center;width:38px;height:38px;border-radius:12px;background:var(--yellow);color:var(--on-yellow)}
.policy-heading{flex:1;min-width:0}.policy-heading h2{margin:0;font-size:18px;font-weight:600;letter-spacing:-.01em}
.policy-shop{margin:1px 0 0;font-size:12px;color:var(--muted)}.policy-shop:empty{display:none}
.policy-close{flex:none;width:32px;height:32px;padding:0;display:grid;place-items:center;border-radius:50%;border:1px solid var(--line);background:var(--card);font-size:17px;line-height:1;color:var(--muted)}
.policy-close:hover{color:var(--ink);border-color:var(--ink)}
.policy-status{margin:0;padding:14px 20px;font-size:13px;color:var(--muted)}.policy-status:empty{display:none}
.policy-skeleton{padding:18px 20px;display:flex;flex-direction:column;gap:10px}.policy-skeleton[hidden]{display:none}
.policy-skeleton span{height:12px;border-radius:6px;background:linear-gradient(90deg,var(--soft) 25%,var(--shine) 50%,var(--soft) 75%);background-size:280% 100%}
.policy-skeleton span:nth-child(2){width:86%}.policy-skeleton span:nth-child(3){width:62%}
@media(prefers-reduced-motion:no-preference){.policy-skeleton span{animation:sweep 1.4s linear infinite}@keyframes sweep{0%{background-position:140% 0}100%{background-position:-40% 0}}}
.policy-body{padding:4px 20px 20px;overflow-y:auto}
.policy-body section{padding:16px 0;border-bottom:1px dashed var(--line)}.policy-body section:last-of-type{border-bottom:0}
.policy-body h3{margin:0 0 8px;font-size:15px;font-weight:700;letter-spacing:-.01em}
.policy-body p{margin:0 0 8px;font-size:14px;line-height:1.6;white-space:pre-wrap;max-width:62ch}.policy-body p:last-child{margin-bottom:0}
.policy-faq details{border-top:1px solid var(--line);padding:10px 0}.policy-faq details:first-child{border-top:0}
.policy-faq summary{cursor:pointer;font-size:14px;font-weight:550;list-style:none;display:flex;justify-content:space-between;gap:12px;align-items:baseline}
.policy-faq summary::-webkit-details-marker{display:none}.policy-faq summary::after{content:'+';color:var(--muted);font-weight:400}
.policy-faq details[open] summary::after{content:'\\2212'}.policy-faq details p{margin:8px 0 2px;color:var(--body-text)}
.policy-foot{margin:14px 0 0;font-size:12px;color:var(--muted);max-width:62ch}
@media(max-width:600px){.policy-sheet{width:100%;max-width:100%;margin:auto 0 0;border-radius:20px 20px 0 0;max-height:88vh}.policy-head{border-radius:20px 20px 0 0}}
@media(min-width:1800px){:root{--column:1240px}body{font-size:17px}main.empty{--column:820px}.product-card{flex-basis:260px}.product-card img{height:200px}.cart-drawer{width:460px;margin-right:-460px}}
@media(max-width:1199px){.cart-drawer{position:fixed;inset:0 0 0 auto;z-index:8;width:min(440px,100%);margin:0;transform:translateX(100%);box-shadow:0 0 40px rgba(34,38,36,.18)}.cart-drawer.open{transform:none}.cart-drawer.open+.cart-scrim{display:block;position:fixed;inset:0;z-index:7;background:var(--scrim)}}
/* Small screens: brand, chats and cart share one bar on top; the chat list drops down from it. */
@media(max-width:800px){.app-shell{flex-direction:column}.sidebar{width:auto;display:flex;align-items:center;gap:14px;height:58px;padding:0 122px 0 14px;overflow:visible;border:0;border-bottom:1px solid var(--line)}.sidebar .brand{padding:0}.sidebar details{margin-left:auto}.sidebar summary{display:block;cursor:pointer;font-size:14px;padding:8px}.sidebar-body{position:absolute;z-index:6;top:58px;left:0;right:0;max-height:60vh;overflow-y:auto;padding:14px;background:var(--side);border-bottom:1px solid var(--line);box-shadow:0 12px 24px rgba(34,38,36,.12)}main header,main.empty header{position:fixed;z-index:5;top:0;right:0;gap:8px;padding:8px 12px}.cart-word{display:none}.cart-button{padding:0 11px}.cart-badge{position:absolute;top:-5px;right:-5px}.cart-dot{right:auto;left:0}.column,#composer{width:calc(100% - 28px)}main.empty #composer{margin-bottom:4vh}.toast{top:10px;right:14px}}
@media(max-width:374px){.sidebar .brand{font-size:0;gap:0}}
@media(max-width:600px){.detail-layout{grid-template-columns:1fr;padding:14px}.detail-image{height:160px}.product-card img{height:130px}}
@media(prefers-reduced-motion:no-preference){.cart-drawer{transition:margin-right .24s ease,transform .24s ease,visibility .24s}.cart-drawer.open{transition:margin-right .24s ease,transform .24s ease,visibility 0s}.cart-drawer.instant{transition:none}.cart-badge.bump{animation:bump .4s ease}@keyframes bump{40%{transform:scale(1.35)}}}
`;

export const shoppingScript = `'use strict';
const composer=document.getElementById('composer');
const sidebarBox=document.getElementById('sidebar-box');if(sidebarBox&&typeof window!=='undefined'&&window.matchMedia&&window.matchMedia('(max-width:800px)').matches)sidebarBox.open=false;
// Light or dark: shown at once, and kept in a cookie so the server draws the next page in it. The button gives way to its opposite.
for(const button of document.querySelectorAll?.('[data-theme-to]')??[])button.addEventListener('click',()=>{const theme=button.dataset.themeTo;
 document.documentElement.dataset.theme=theme;document.cookie='__Host-smo_theme='+theme+'; Path=/; Secure; SameSite=Lax; Max-Age=31536000';
 document.querySelector('[data-theme-to='+(theme==='dark'?'light':'dark')+']')?.focus();});
// The cart drawer. Beside the chat on a wide screen; over the page on a smaller one, where the page behind it is switched off.
const cartDrawer=document.getElementById('cart-drawer'),cartButton=document.getElementById('cart-button');
const overlay=typeof window!=='undefined'&&window.matchMedia?window.matchMedia('(max-width:1199px)'):null;
const cartOpen=()=>Boolean(cartDrawer?.classList.contains('open'));
function settleCart(){const cover=cartOpen()&&Boolean(overlay?.matches);for(const id of ['content','sidebar']){const node=document.getElementById(id);if(node)node.inert=cover;}}
function openCart(instant){if(!cartDrawer)return;cartDrawer.classList.toggle('instant',Boolean(instant));cartDrawer.classList.add('open');cartButton?.setAttribute('aria-expanded','true');hideToast();settleCart();document.getElementById('cart-title')?.focus({preventScroll:true});}
function closeCart(focus=true){if(!cartOpen())return;cartDrawer.classList.remove('instant','open');cartButton?.setAttribute('aria-expanded','false');settleCart();if(focus)cartButton?.focus({preventScroll:true});}
overlay?.addEventListener?.('change',settleCart);
cartButton?.addEventListener('click',()=>{if(cartOpen())closeCart();else openCart();});
// A short confirmation under the cart button, for a change made while the drawer is closed.
const toast=document.getElementById('toast');let toastTimer;
function hideToast(){if(toast)toast.hidden=true;}
function showToast(text){if(!toast)return;toast.hidden=false;toast.querySelector('span').textContent=text;clearTimeout(toastTimer);toastTimer=setTimeout(hideToast,6000);}
// Every change reloads the page. The reload returns to the same place: same scroll position, same product, and the drawer open
// again when the change was made in it. Without a saved place (a new answer) the latest question is shown with its answer.
const chatScroll=document.getElementById('chat-scroll');const SCROLL='shopping-scroll',PLACE='shopping-place',IMAGES='shopping-images';
function keepPlace(note){try{sessionStorage.setItem(PLACE,JSON.stringify({top:chatScroll?.scrollTop??0,detail:document.querySelector('.product-detail:not([hidden])')?.id,note}));}catch{}}
let place;try{place=JSON.parse(sessionStorage.getItem(PLACE)||'null');sessionStorage.removeItem(PLACE);}catch{}
const toLatest=()=>{if(!chatScroll)return;
 if(place){chatScroll.scrollTop=place.top;return;}
 const node=[...document.querySelectorAll('#transcript .message.user')].pop();
 if(node&&node.scrollIntoView)node.scrollIntoView({block:'start'});else chatScroll.scrollTop=0;};
if(chatScroll){
 const detail=place?.detail&&document.getElementById(place.detail);if(detail){detail.hidden=false;document.getElementById('shop-list').hidden=true;}
 toLatest();if(typeof window!=='undefined')window.addEventListener('load',toLatest);
 let target=null;try{target=sessionStorage.getItem(SCROLL);sessionStorage.removeItem(SCROLL);}catch{}
 if(target==='cart')openCart(true);else if(place?.note){showToast(place.note);document.querySelector('.cart-badge')?.classList.add('bump');}
 // A cart line whose product was found in another chat has no picture on this page: use the one seen when it was added.
 try{const seen=JSON.parse(sessionStorage.getItem(IMAGES)||'{}');document.querySelectorAll('[data-image-for]').forEach(img=>{const src=seen[img.dataset.imageFor];if(typeof src==='string'&&src.startsWith('/assets/'))img.src=src;});}catch{}
}
const status=document.getElementById('chat-status');
let opener;
const shop=document.getElementById('shopping-state');const commerceStatus=document.getElementById('commerce-status');const recover=document.getElementById('recover-shopping');let commerceBusy=false;let chatBusy=false;let original;
try{const saved=JSON.parse(sessionStorage.getItem('shopping-request')||'null');if(saved?.csrf===shop?.dataset.csrf)original=saved.input;else sessionStorage.removeItem('shopping-request');}catch{}
function blockChanges(){document.querySelectorAll('.add-button,.commerce-form button').forEach(button=>button.disabled=true);}
if(original||recover?.dataset.key){blockChanges();recover.hidden=false;if(!commerceStatus.textContent)commerceStatus.textContent='A prior request needs recovery before another change.';}
async function change(input,recovery=false){
 if(commerceBusy)return;commerceBusy=true;blockChanges();const adding=input.action==='add';
 commerceStatus.textContent=adding?'Adding to your cart…':String(input.action).startsWith('checkout')?'Preparing your order…':'Updating your cart…';
 if(!recovery){original=input;try{sessionStorage.setItem('shopping-request',JSON.stringify({csrf:shop.dataset.csrf,input}));}catch{}}
 try{const response=await fetch(recovery?'/commerce/recover':'/commerce/action',{method:'POST',headers:{'content-type':'application/json','x-shopping-action':'json'},body:JSON.stringify({...input,csrf:shop.dataset.csrf})});const result=await response.json();
 commerceStatus.textContent=result.summary||'Request failed. Return to shop and review current state.';
 if(result.state==='confirmed'||result.state==='rejected'){const closed=adding&&!cartOpen();keepPlace(closed?result.state==='confirmed'?'Added to your cart':result.summary:undefined);
  try{sessionStorage.removeItem('shopping-request');if(!closed)sessionStorage.setItem(SCROLL,'cart');}catch{}original=null;window.location.reload();}
 else{commerceStatus.textContent=result.summary||'Outcome pending. Recover the original request before another change.';recover.hidden=false;openCart();}
 }catch{commerceStatus.textContent='Connection interrupted. Outcome pending. Recover the original request before another change.';recover.hidden=false;openCart();}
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
  if(form.dataset.dirty)commerceStatus.textContent='Your unsaved quantity changes are kept. Press Enter in a quantity to save them.';}}catch{}
 // Enter in a quantity or voucher field saves the cart; it never checks out (the first submit button of a multi-shop cart is a shop's checkout).
 form.addEventListener('keydown',event=>{if(event.key!=='Enter'||!event.target.matches?.('input'))return;event.preventDefault();const update=form.querySelector('[value=update]');if(update)form.requestSubmit(update);});
 // A changed quantity saves itself shortly after the last tap.
 let saving;const saveSoon=()=>{clearTimeout(saving);saving=setTimeout(()=>{const update=form.querySelector('[value=update]');if(update&&!commerceBusy&&!original)form.requestSubmit(update);},700);};
 form.addEventListener('change',event=>{if(event.target.matches?.('.line-qty'))saveSoon();});
 form.querySelectorAll('[data-step]').forEach(button=>button.addEventListener('click',()=>{const input=button.parentElement.querySelector('.line-qty');const next=Math.min(20,Math.max(1,Number(input.value)+Number(button.dataset.step)));if(next===Number(input.value))return;
  input.value=String(next);button.parentElement.querySelector('[data-step="-1"]').disabled=next<=1;button.parentElement.querySelector('[data-step="1"]').disabled=next>=20;input.dispatchEvent(new Event('input',{bubbles:true}));saveSoon();}));
 form.addEventListener('input',event=>{form.dataset.dirty='true';const group=event.target.closest?.('.shop-group');if(group)group.dataset.dirty='true';else if(event.target.name==='codes')form.dataset.codesDirty='true';});
 form.addEventListener('submit',event=>{event.preventDefault();if(commerceBusy||original||recover.dataset.key)return;const action=event.submitter?.value;if(!action||!form.reportValidity())return;
 const seller=action.startsWith('checkout:')?action.slice(9):undefined;
 const group=seller?[...form.querySelectorAll('.shop-group')].find(node=>node.dataset.seller===seller):undefined;
 if((action==='checkout'||action==='checkout_all')&&form.dataset.dirty){commerceStatus.textContent='Saving your changes first. Then press Check out again.';form.requestSubmit(form.querySelector('[value=update]'));return;}
 if(seller&&(group?.dataset.dirty||form.dataset.codesDirty)){commerceStatus.textContent='Saving your changes first. Then press Check out again.';form.requestSubmit(form.querySelector('[value=update]'));return;}
 // Emptying the cart takes a second press, because it cannot be undone.
 if(action==='cancel'&&form.dataset.kind==='cart'&&!event.submitter.dataset.sure){event.submitter.dataset.sure='true';event.submitter.textContent='Press again to remove everything';return;}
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
// status has changed (order placed, expired or canceled), so nothing has to be pressed. Nothing is reloaded under the shopper's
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
   if(changed&&quiet()){keepPlace();try{sessionStorage.setItem(SCROLL,'cart');}catch{}window.location.reload();}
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
 if(event.target.closest?.('[data-cart-close]')){closeCart();return;}
 if(event.target.closest?.('[data-check-status]')){keepPlace();try{sessionStorage.setItem(SCROLL,'cart');}catch{}return;}
 const button=event.target.closest('button');if(!button)return;
 if(button.hasAttribute('data-cart-open')){openCart();return;}
 if(button.hasAttribute('data-suggestion')){const prompt=document.getElementById('prompt');if(prompt&&composer){prompt.value=button.textContent;composer.requestSubmit();}return;}
 if(button.hasAttribute('data-policies')){openPolicies(button);return;}
 if(button.hasAttribute('data-policy-close')){closePolicies();return;}
 if(button.dataset.open){opener=button;document.getElementById('shop-list').hidden=true;document.querySelectorAll('.product-detail').forEach(node=>node.hidden=true);const panel=document.getElementById(button.dataset.open);panel.hidden=false;showShopStep(panel,'shops','',false);panel.querySelector('[data-back]').focus();}
 if(button.dataset.shopPick!==undefined){const panel=button.closest('.product-detail');if(panel)showShopStep(panel,'options',button.dataset.shopPick,true);return;}
 if(button.hasAttribute('data-shop-change')){const panel=button.closest('.product-detail');if(panel)showShopStep(panel,'shops','',true);return;}
 if(button.dataset.pageTo!==undefined){const panel=button.closest('.product-detail');if(panel)showShopPage(panel,Number(button.dataset.pageTo),true);return;}
 if(button.hasAttribute('data-back')){document.querySelectorAll('.product-detail').forEach(node=>node.hidden=true);document.getElementById('shop-list').hidden=false;if(opener)opener.focus();}
 if(button.hasAttribute('data-focus-cart')){unfocus();document.getElementById('cart-remaining')?.scrollIntoView({block:'start'});}
 if(button.hasAttribute('data-focus-shop')){unfocus();document.querySelectorAll('.product-detail').forEach(node=>node.hidden=true);const list=document.getElementById('shop-list');if(list)list.hidden=false;closeCart();document.getElementById('shop-block')?.scrollIntoView({block:'start'});}
 // Each offer has its own Add to cart: picking an offer adds it straight away, with the quantity chosen above.
 if(button.classList.contains('add-button')&&button.dataset.variant&&!button.disabled&&!commerceBusy&&!original&&!recover.dataset.key){const panel=button.closest('.product-detail');const qty=panel?.querySelector('[name=quantity]');const note=panel?.querySelector('.selection-status');
 if(qty&&!qty.checkValidity()){note.textContent='Choose a quantity from 1 to 20.';return;}
 const selection={variantId:button.dataset.variant,quantity:qty?Number(qty.value):1};document.dispatchEvent(new CustomEvent('shopping:selection',{detail:selection}));if(note)note.textContent='Adding '+selection.quantity+' × '+button.dataset.title+' to the cart…';button.textContent='Adding…';
 try{const picture=button.closest('.product-card')?.querySelector('img')||panel?.querySelector('.detail-image');const seen=JSON.parse(sessionStorage.getItem(IMAGES)||'{}');if(picture){seen[selection.variantId]=picture.getAttribute('src');sessionStorage.setItem(IMAGES,JSON.stringify(seen));}}catch{}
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
 status.append(label);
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
 event.preventDefault();const send=composer.querySelector('.send-button');if(send.disabled)return;const prompt=composer.querySelector('[name=prompt]');if(!prompt.reportValidity())return;
 const main=document.getElementById('content'),first=main?.classList.contains('empty');main?.classList.remove('empty');send.disabled=true;chatBusy=true;busyStatus('Working on your message');const undo=()=>{hideTyping();prompt.value=sent;if(first)main.classList.add('empty');};
 const sent=prompt.value;const hideTyping=showTyping(sent);prompt.value='';
 try{const response=await fetch('/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({prompt:sent,csrf:composer.querySelector('[name=csrf]').value,...(composer.dataset.conversation?{conversationId:composer.dataset.conversation}:{}),...(chosenCategories().length?{categories:chosenCategories()}:{})})});
 if(response.ok){try{sessionStorage.removeItem(SCROLL);}catch{}const saved=await response.json().catch(()=>({}));if(saved.conversationId&&!composer.dataset.conversation)window.location.assign('/?c='+encodeURIComponent(saved.conversationId));else window.location.reload();return;}const value=await response.json().catch(()=>({}));undo();plainStatus(value.error||'Chat could not finish. Direct shopping and recovery are still available.');}
 catch{undo();plainStatus('Connection interrupted. Direct shopping and recovery are still available.');}finally{send.disabled=false;chatBusy=false;}
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!policyDialog?.open)closeCart();});
document.getElementById('prompt')?.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();composer.requestSubmit();}});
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
// A filter left on from an earlier search is the usual reason a product seems missing. When the last search came back empty
// while one is on, say so above the results and offer to look through the whole shop in one click.
function showFilterMiss(){
 const block=document.getElementById('shop-block'),list=document.getElementById('shop-list');
 if(!block||!list)return;
 const existing=document.getElementById('filter-miss');if(existing)existing.remove();
 const values=chosenCategories();
 if(!values.length||block.hidden)return;
 if(list.querySelector('.product-card'))return;
 const labels=values.map(value=>{const box=categoryBoxes().find(input=>input.value===value);return box?box.parentElement.textContent.trim():value;});
 const note=document.createElement('p');note.id='filter-miss';note.className='cart-note';
 note.append('Nothing matched in '+labels.join(' and ')+'. The shop may carry it under another kind.');
 const clear=document.createElement('button');clear.type='button';clear.className='link';clear.textContent='Search all categories';
 clear.addEventListener('click',()=>{saveCategories([]);showCategories();if(composer)composer.requestSubmit();});
 note.append(' ');note.append(clear);
 block.insertBefore(note,list);
}
showFilterMiss();
categoryButton?.addEventListener('click',()=>toggleCategories(categoryPopup.hidden));
categoryPopup?.addEventListener('click',event=>{const button=event.target.closest?.('button');if(!button)return;
 if(button.hasAttribute('data-category-apply'))applyCategories();
 else if(button.hasAttribute('data-category-clear')){saveCategories([]);categoryBoxes().forEach(box=>{box.checked=false;});showCategories();toggleCategories(false);}});
categoryChips?.addEventListener('click',event=>{if(event.target.closest?.('[data-category-clear]')){saveCategories([]);showCategories();}});
categoryPopup?.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation();toggleCategories(false);}});
// The ShowMeOut terms sheet: its text is part of this page, so opening it leaves the shopper where they are and reads nothing.
const policyDialog=document.getElementById('policy-dialog');let policyOpener;
// ShowMeOut's terms are part of the page, so opening them reads nothing and can never fail.
function openPolicies(button){
 if(!policyDialog)return;policyOpener=button;
 if(typeof policyDialog.showModal==='function'){if(!policyDialog.open)policyDialog.showModal();}else policyDialog.setAttribute('open','');
}
function closePolicies(){if(!policyDialog)return;if(typeof policyDialog.close==='function'&&policyDialog.open)policyDialog.close();else policyDialog.removeAttribute('open');if(policyOpener)policyOpener.focus();}
policyDialog?.addEventListener('close',()=>{if(policyOpener)policyOpener.focus();});
`;
