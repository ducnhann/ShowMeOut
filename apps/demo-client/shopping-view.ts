import { shoppingTheme, shoppingProductStyles } from '../../packages/contracts/shopping-styles.ts';
import {buyerLanguage,tr,formatMoney,languageCookie} from '../../packages/contracts/buyer-locale.ts';
import {writtenLanguageSource} from '../../packages/contracts/written-language.ts';
import { z } from 'zod';
import {profiles} from '../../packages/contracts/shop-demo-data.ts';
import {freshRating,ratingSchema} from '../../packages/contracts/catalog.ts';
import { catalogUnavailable } from './ucp.ts';
import type { AgentTurnResult } from './chat.ts';
import type { ChatMessage } from './journal.ts';
import { randomUUID } from 'node:crypto';
import { responseRevision } from './commerce.ts';
import { guestIdleMinutes } from '../../packages/contracts/guest-session.ts';
import { checkoutsOf, liveStatus, orderStage, type ShoppingState } from './shopping-controller.ts';
import { codReview, codStages, endedStages, lostStages, stageInChat } from '../../packages/contracts/cod-orders.ts';
import { photoKeyPattern, productPhotos, studioPhotos } from '../../packages/contracts/product-photos.ts';
import { categoryVi, shopCategoryLabels, shopCategoryNames } from '../../packages/contracts/product-art.ts';
import { platformPolicyVi, platformPolicy, platformPolicyLead, platformPolicyTitle, platformPolicyVersion } from '../../packages/contracts/platform-policy.ts';

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const price = z.object({ amount: z.number().int().nonnegative(), currency: z.string() });
const option = z.object({ name: z.string(), label: z.string() });
const variantSchema = z.object({ id: z.string(), title: z.string(), sku:z.string().optional().catch(undefined), price: price.optional(), options: z.array(option).optional(),
  seller: z.object({ name: z.string().optional() }).optional(), availability: z.object({ available: z.boolean().optional(), status: z.string().optional() }).optional(),
  metadata: z.record(z.string(), z.unknown()).optional() });
const productSchema = z.object({ id: z.string(), title: z.string(), description:z.object({plain:z.string()}).optional().catch(undefined), variants: z.array(variantSchema).optional() });
const extensionSchema = z.object({ sellerId:z.string().optional().catch(undefined), category: z.enum(['tops','bottoms','dresses','socks','shoes','accessories']).optional(), snapshotFresh: z.boolean().optional(),
  rating:ratingSchema.optional().catch(undefined),
  // The name of a photograph this client also ships; it is shown from this client's own origin, never fetched from the retailer.
  // A name this client does not ship is dropped (not a parse failure), so the offer keeps its other facts and its illustration.
  photo: z.string().max(80).regex(photoKeyPattern).refine(value => productPhotos.has(value)).optional().catch(undefined),
  observedAt: z.string().optional(), commercialExpiresAt: z.string().optional(),
  // This shop sells on its own website: its offers never go in the cart, and shopPage is the exact product page there.
  buyAtShop: z.boolean().optional(), shopPage: z.string().max(2048).regex(/^https:\/\//).optional().catch(undefined),
  // Shown, but not for sale at the moment, and why.
  saleBlocked: z.string().max(40).optional().catch(undefined),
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
      return [{ id: product.id, title: product.title, description:product.description?.plain, variants: (product.variants ?? []).map(variant => {
        const metadata = extensionSchema.safeParse(variant.metadata?.showmeout);
        const facts = metadata.success ? metadata.data : {};
        const options = variant.options ?? [];
        const color = options.find(option => /^(color|colour|mau|m\u00e0u)$/i.test(option.name))?.label;
        return { id: variant.id, title: variant.title, price: variant.price, options, seller: variant.seller?.name, sellerId:facts.sellerId,
          availability: variant.availability?.status, snapshotFresh: facts.snapshotFresh, delivery: facts.delivery, buyAtShop: facts.buyAtShop === true, shopPage: facts.buyAtShop ? facts.shopPage : undefined, saleBlocked: facts.saleBlocked,
          selectable: !facts.saleBlocked && variant.availability?.available === true && Boolean(variant.price) && facts.snapshotFresh !== false,
          rating:freshRating(facts.rating),photo: Boolean(facts.photo),
          studio: Boolean(facts.photo && studioPhotos.has(facts.photo)),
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
    return '<li class="activity-row"><span class="activity-kind">' + (detail ? tr('Product lookup','Xem sản phẩm') : tr('Search','Tìm kiếm')) +
      '</span><span class="activity-label">' + escape(detail ? products[0]?.title ?? tr('Product unavailable','Sản phẩm không khả dụng') : read.query) +
      '</span><span class="activity-result">' + products.length + (products.length === 1 ? tr(' product',' sản phẩm') : tr(' products',' sản phẩm')) + '</span></li>';
  }).join('');
  return '<details class="catalog-activity"><summary>' + tr('How I searched ','Cách tìm kiếm ') + '<span class="activity-count">' + results.length +
    (results.length === 1 ? tr(' lookup',' lượt') : tr(' lookups',' lượt')) + '</span></summary><ul tabindex="0" aria-label="' + tr('Catalog lookups','Lượt tìm sản phẩm') + '">' + rows + '</ul></details>';
}

const money = (value?: z.infer<typeof price>) => value ? formatMoney(value.amount,value.currency,buyerLanguage()) : tr('Price unavailable','Chưa có giá');
const failureSteps = { profile: 'UCP profile', shopping_session: 'Shopping session', active_cart: 'Active cart', checkout: 'Checkout state', shopping_state: 'Shopping state' } as const;
const failureCategories = { http_error: 'returned an HTTP error', invalid_response: 'returned an invalid response', invalid_profile: 'could not be negotiated', request_failed: 'request failed' } as const;
// How the page is coloured: the device's setting, or the one the shopper picked. The cookie holds nothing else, so any other value is ignored.
export type Theme = 'auto' | 'light' | 'dark';
const themeCookie = '__Host-smo_theme';
export const themeOf = (cookies: string | undefined): Theme =>
  (['light', 'dark'] as const).find(value => cookies?.split(';').some(part => part.trim() === themeCookie + '=' + value)) ?? 'auto';
export const htmlTag = (theme: Theme) => '<html lang="' + buyerLanguage() + '"' + (theme === 'auto' ? '' : ' data-theme="' + theme + '"') + '>';
const themeLabel=(to:string)=>tr('Switch to '+to+' mode',to==='dark'?'Dùng giao diện tối':'Dùng giao diện sáng');
const themeButton = (to: 'light' | 'dark') => '<button type="button" class="theme-button" data-theme-to="' + to + '" aria-label="' + themeLabel(to) + '" title="' + themeLabel(to) + '">' +
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">' +
  (to === 'light' ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>' : '<path d="M20.8 14a9 9 0 0 1-10.9-11A9.25 9.25 0 1 0 20.8 14Z"/>') + '</svg></button>';
export type ConversationList = { conversations: { id: string; title: string }[]; selected?: string };
// The first screen: one question and the composer under it. Everything else about the demo is one line below the composer.
const onboarding = () => '<div class="onboarding"><p class="welcome-mark"><span>SMO</span>' + tr('Welcome to ShowMeOut','Chào bạn đến với ShowMeOut') + '</p><h1>' + tr('What are you looking for today?','Hôm nay bạn muốn tìm gì?') + '</h1>' +
  '<p>' + tr('Describe it in your own words. I search the shops and show what they have.','Mô tả món bạn cần để mình tìm trong các shop.') + '</p></div>';
const suggestions = () => buyerLanguage()==='vi'?['Áo thun','Giày','Váy','Tất'] : ['A blue shirt', 'Running shoes under 500,000 VND', 'A dress for a party', 'A gift for my mother'];
// A chat link from an ended guest session: one short line and one button to start over, in the shop's own look.
export function endedConversationPage(theme: Theme = 'auto') {
  return '<!doctype html>' + htmlTag(theme) + '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + tr('Chat ended · ShowMeOut','Cuộc trò chuyện đã kết thúc · ShowMeOut') + '</title><style>' +
    ':root{color-scheme:light dark;--ink:light-dark(#222624,#e9eee9);--on-ink:light-dark(#fff,#171c19);--muted:light-dark(#69716a,#a7b2aa);--line:light-dark(#dce1d9,#363f39);--paper:light-dark(#f7f8f4,#151a17);--card:light-dark(#fff,#1f2622);--yellow:#eeef79}:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}*{box-sizing:border-box}' +
    'body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:16px;background:var(--paper);color:var(--ink);font:16px/1.5 "Segoe UI",system-ui,sans-serif}' +
    '.ended{width:100%;max-width:360px;background:var(--card);border:1px solid var(--line);border-radius:18px;box-shadow:0 8px 24px rgba(34,38,36,.06);padding:32px 24px;text-align:center}' +
    '.mark{display:inline-block;background:var(--yellow);color:#222624;padding:6px 9px;border-radius:8px;font-size:12px;font-weight:650;margin-bottom:18px}h1{font-size:20px;font-weight:600;margin:0 0 6px}' +
    'p{margin:0 0 22px;color:var(--muted);font-size:14px}a.start{display:block;background:var(--ink);color:var(--on-ink);text-decoration:none;font-weight:600;padding:12px 16px;border-radius:12px}' +
    'a.start:focus-visible{outline:3px solid light-dark(#566e40,#b3cc93);outline-offset:3px}</style></head><body><main class="ended"><span class="mark">SMO</span><h1>' + tr('This chat has ended','Cuộc trò chuyện đã kết thúc') + '</h1>' +
    '<p>' + tr('Start a new chat to keep shopping.','Hãy mở cuộc trò chuyện mới để tiếp tục mua sắm.') + '</p><a class="start" href="/">' + tr('Start a new chat','Trò chuyện mới') + '</a></main></body></html>';
}

export function renderConversation(messages: ChatMessage[], history: ConversationList | undefined, available: boolean, disabled: boolean) {
  const latest = [...messages].reverse().find(message => message.results?.length)?.results ?? [];
  const groups = catalogGroups(latest);
  const products:Product[]=[];
  const cards = groups.map(group => '<section class="query-group"><h3>' + escape(group.query) + '</h3><div class="product-rail" tabindex="0" role="region" aria-label="' + tr('Products for ','Sản phẩm cho ') + escape(group.query) + '">' +
    (group.products.map(product=>{products.push(product);return productCard(product,'detail-'+products.length)}).join('') || '<p class="empty">' + escape(group.unavailable ? tr(group.unavailable,'Chưa tải được nguồn sản phẩm. Chọn lại danh mục để thử lại.') : tr('No products returned. Send a new message to search again.','Không có kết quả. Bỏ bộ lọc hoặc chọn danh mục khác.')) + '</p>') + '</div></section>').join('');
  const details = products.map((product,index)=>productDetail(product,'detail-'+(index+1),disabled)).join('');
  const empty = !messages.length;
  const off = available ? '' : ' disabled';
  const navigation = (history?.conversations.length ? '<ul>' + history.conversations.map(item => '<li><a href="/?c=' + escape(item.id) + '"' + (item.id === history.selected ? ' aria-current="page"' : '') + '>' + escape(item.title || tr('New chat','Trò chuyện mới')) + '</a></li>').join('') + '</ul>' : '<p class="muted">' + tr('No saved conversations yet.','Chưa có cuộc trò chuyện nào.') + '</p>');
  const content = (empty ? onboarding() : '<h1 class="sr">' + tr('ShowMeOut shopping assistant','Trợ lý mua sắm ShowMeOut') + '</h1>') + '<section id="transcript" aria-label="' + tr('Conversation','Trò chuyện') + '">' +
    messages.map(message => '<article class="message ' + (message.role === 'user' ? 'user' : 'assistant') + '"><span class="speaker">' + (message.role === 'user' ? tr('You','Bạn') : 'SMO') +
      '</span><div class="message-body">' + (message.role === 'model' ? catalogActivity(message.results ?? []) : '') + '<p>' + escape(message.text) + '</p>' + (message.results && message.results!==latest ? previousResults(message.results) : '') + '</div></article>').join('') + typingIndicator() + '</section>' +
    '<section id="shop-block" aria-label="' + tr('Shopping results','Kết quả mua sắm') + '"' + (groups.length ? '' : ' hidden') + '><div id="shop-list">' + cards + '</div>' + details + '</section>';
  const examples = (empty ? '<div class="suggestions" role="group" aria-label="' + tr('Try one of these','Thử một gợi ý') + '">' + suggestions().map(text => '<button type="button" data-suggestion' + off + '>' + escape(text) + '</button>').join('') + '</div>' : '');
  return { navigation, content, examples, empty };
}

export function renderShoppingPage(messages: ChatMessage[], csrf: string | undefined, pending: boolean, available: boolean, state?: ShoppingState, history?: ConversationList, theme: Theme = 'auto') {
  const images = new Map(catalogGroups(messages.flatMap(message => message.results ?? [])).flatMap(group => group.products).flatMap(product => product.variants).map(variant => [variant.id, variant.image]));
  const { cartButton, commerce, disabled, notices } = renderCartPanel(csrf, pending, state, images);
  const { navigation, content, examples, empty } = renderConversation(messages, history, available && !!csrf, disabled);
  const sidebar = '<aside id="sidebar" class="sidebar"><a class="brand" href="/"><span>SMO</span>ShowMeOut</a><details id="sidebar-box" open><summary>' + tr('Chats','Trò chuyện') + '</summary><div class="sidebar-body">' +
    (csrf ? '<form class="new-chat" method="post" action="/conversations"><input type="hidden" name="csrf" value="' + escape(csrf) + '"><button type="submit">' + tr('+ New chat','+ Trò chuyện mới') + '</button></form>' : '') +
    '<nav aria-label="' + tr('Saved conversations','Các cuộc trò chuyện đã lưu') + '">' + navigation +
    '</nav><p class="muted guest-note">' + tr('Chats and cart are cleared after ','Trò chuyện và giỏ hàng sẽ bị xóa sau ') + guestIdleMinutes() + tr(' minutes without activity.',' phút không hoạt động.') + '</p></div></details></aside>';
  const off = !available || !csrf ? ' disabled' : '';
  return '<!doctype html>' + htmlTag(theme) + '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + tr('ShowMeOut · shopping assistant','ShowMeOut · Trợ lý mua sắm') + '</title><style>' + shoppingStyles +
    '</style><script src="/assets/shopping.js" defer></script></head><body><a class="skip" href="#content">' + tr('Skip to content','Đến nội dung') + '</a><div class="app-shell">' + sidebar + '<main id="content" tabindex="-1"' + (empty ? ' class="empty"' : '') + '><header>' + themeButton('dark') + themeButton('light') + cartButton + '</header>' +
    '<div id="chat-scroll" role="region" aria-label="' + tr('Conversation and shopping results','Trò chuyện và kết quả tìm kiếm') + '" tabindex="0"><div class="column"><div id="conversation-view">' + content + '</div>' +
    '<div id="cart-notices">' + notices + '</div>' +
    (!csrf ? '<p class="notice"><a href="/">'+tr('Start a new session','Bắt đầu phiên mới')+'</a></p>' :
      !available ? '<p class="notice" id="browse-only">'+tr('Chat is unavailable. Choose a category to browse products.','Chat đang tắt. Chọn danh mục để xem sản phẩm.')+'</p>' : '') +
    '</div></div><form id="composer" method="post" action="/chat"' + (history?.selected ? ' data-conversation="' + escape(history.selected) + '"' : '') + '><input type="hidden" name="csrf" value="' + escape(csrf) + '"><label for="prompt" class="sr">' + tr('What are you looking for?','Bạn muốn tìm gì?') + '</label>' +
    '<div class="composer-box"><textarea id="prompt" name="prompt" maxlength="1000" rows="1" placeholder="' + tr('A blue shirt and a pair of jeans…','Áo sơ mi xanh và quần jeans…') + '" required' + off +
    '></textarea><div class="composer-tools">' + categoryPicker(Boolean(csrf)) + '<button type="submit" class="send-button" aria-label="' + tr('Send message','Gửi tin nhắn') + '"' + off + '>' + sendIcon + '</button></div></div><p id="chat-status" role="status" aria-live="polite"></p>' +
    examples +
    '<p class="fine-print">' + tr('Demo shop: ratings are simulated. Nothing is paid online. ','Bản demo: đánh giá là mô phỏng, không thu tiền online. ') + policyButton() + '</p></form><div id="toast" class="toast" role="status" hidden><span></span><button type="button" class="link" data-cart-open>' + tr('View cart','Xem giỏ') + '</button></div></main>' + commerce + '<div id="cart-scrim" class="cart-scrim" data-cart-close></div>' + policyDialog() + '</div></body></html>';
}
export function renderCartPanel(csrf: string | undefined, pending: boolean, state?: ShoppingState, images = new Map<string, string>()) {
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

  // The cart button always opens the drawer, also when the cart is empty. Its badge is the number of items; a dot says that an
  // order still waits for the shopper (or that the cart needs a look), because the drawer that explains it is closed.
  const attention = waiting > 0 || pending || Boolean(state?.unavailable);
  const cartButton = '<button type="button" id="cart-button" class="cart-button" aria-expanded="false" aria-controls="cart-drawer" aria-label="' + tr('Cart, ','Giỏ hàng, ') +
    (count ? count + (count === 1 ? tr(' item',' sản phẩm') : tr(' items',' sản phẩm')) : tr('empty','trống')) + (waiting ? ', ' + waiting + (waiting === 1 ? tr(' order',' đơn') : tr(' orders',' đơn')) + tr(' waiting for your confirmation',' chờ bạn xác nhận') : attention ? tr(', needs attention',', cần kiểm tra') : '') + '">' + bagIcon +
    '<span class="cart-word">' + tr('Cart','Giỏ hàng') + '</span>' + (count ? '<span class="cart-badge">' + count + '</span>' : '') + (attention ? '<span class="cart-dot"></span>' : '') + '</button>';
  // The drawer: a header with the item count, the checkouts waiting for confirmation (one per shop, each with its own retailer page),
  // then one block per shop with its items, the total and the checkout button.
  const open = checkouts.filter(checkout => checkout.body.status === 'requires_escalation'), together = open.length > 1 && open.every(checkout => waitsForOrderPage(checkout.body));
  const commerce = '<aside id="cart-drawer" class="cart-drawer" aria-label="' + tr('Cart','Giỏ hàng') + '"><section id="shopping-state" class="cart-card" aria-labelledby="cart-title" data-csrf="' + escape(csrf) + '" data-revision="' + escape(revision) + '"' + (disabled ? ' data-blocked' : '') + '>' +
    '<div class="cart-head"><div class="cart-heading"><h2 id="cart-title" tabindex="-1">' + tr('Your cart','Giỏ hàng của bạn') + '</h2>' +
    (count ? '<p>' + count + (count === 1 ? tr(' item',' sản phẩm') : tr(' items',' sản phẩm')) + (shopCount > 1 ? tr(' from ',' từ ') + shopCount + tr(' shops',' shop') : '') + '</p>' : '') +
    '</div><button type="button" class="icon-button" data-cart-close aria-label="' + tr('Close cart','Đóng giỏ') + '">' + closeIcon + '</button></div><div class="cart-scroll">' +
    (count ? '<p class="cart-note">'+tr('Cart clears after ','Giỏ sẽ bị xóa sau ')+guestIdleMinutes()+tr(tr(' minutes without activity.',' phút không hoạt động.'),' phút không hoạt động.')+'</p>' : '') +
    (state?.summary && !routineSummary(state.summary, checkouts) ? '<p class="cart-note" role="status">' + escape(summaryText(state.summary)) + '</p>' : '') +
    (sessionEnded ? '<p class="cart-alert" role="alert">' + tr('Your guest shopping session ended after ','Phiên khách đã kết thúc sau ') +
      guestIdleMinutes() + tr(' minutes without activity, so its cart was cleared. Refresh the page to start a new session.',' phút không hoạt động. Giỏ đã được xóa. Tải lại để bắt đầu phiên mới.') + '</p>' :
      state?.unavailable ? '<p class="cart-alert" role="alert">' + tr('Current shopping state is unavailable. Changes are disabled. Refresh to review confirmed state.','Chưa tải được giỏ. Tải lại để kiểm tra trước khi thay đổi.') +
      (failure ? ' ' + escape(failure + failureStatus) + '.' : '') + '</p>' : '') +
    // After "Check out only <shop>", the drawer shows that shop's checkout alone (see the script): its page, or back to the cart or the shop.
    '<div class="focus-bar" hidden><p class="focus-note"></p><div class="commerce-buttons"><button type="button" class="secondary" data-focus-cart>' + tr('Back to cart','Quay lại giỏ') + '</button><button type="button" class="link" data-focus-shop>' + tr('Back to shop','Tiếp tục mua') + '</button></div></div>' +
    '<p id="commerce-status" role="status" aria-live="polite">' + (pending ? tr('Outcome pending. Recover the original request before another change.','Chưa rõ kết quả. Kiểm tra thao tác trước khi thay đổi giỏ.') : '') + '</p>' +
    '<button id="recover-shopping" class="primary" data-key="' + escape(state?.pending?.key) + '"' + (pending ? '' : ' hidden') + '>' + tr('Recover original request','Kiểm tra thao tác trước') + '</button>' +
    (checkouts.length ? '<div class="checkouts">' + (checkouts.length > 1 ? '<h3 class="split-note">' + tr('Your order is split into ','Đơn được chia thành ') + checkouts.length +
      (together ? tr(' parts, one per shop. You fill in your address once, on one page.',' phần, mỗi shop một đơn. Bạn chỉ điền địa chỉ một lần, trên một trang.') :
      tr(' parts, one confirmation page per shop. Confirm each page in turn.',' phần. Hãy xác nhận lần lượt trên trang của từng shop.')) + '</h3>' : '') +
      checkouts.map(checkout => shoppingResource(checkout, 'checkout', disabled, images, together)).join('') + grandTotal(checkouts) +
      (together ? handoff(open[0]!.body.id, tr('Open the order page','Mở trang đặt hàng')) : '') +
      (items.length ? '<p class="remaining-note">' + tr('The rest is still in your cart. ','Các sản phẩm còn lại vẫn ở trong giỏ. ') + '<a class="remaining-cart" href="#cart-remaining">' + tr('View remaining cart','Xem phần còn lại') + '</a></p>' : '') + '</div>' : '') +
    (shopCount > 1 ? '<p class="cart-note cart-split">' + tr('Each shop confirms its own order. Check out one shop, or all of them at once.','Mỗi shop có một đơn riêng. Bạn có thể đặt từng shop hoặc tất cả cùng lúc.') + '</p>' : '') +
    (state?.cart && items.length ? shoppingResource(state.cart, 'cart', disabled, images) : checkouts.length || state?.unavailable ? '' :
      '<div class="cart-empty"><span aria-hidden="true">' + bagIcon + '</span><p><strong>' + tr('Your cart is empty','Giỏ hàng đang trống') + '</strong></p><p>' + tr('Open a product, choose your options, then press Add to cart.','Mở sản phẩm, chọn phân loại rồi nhấn Thêm vào giỏ.') + '</p><button type="button" class="secondary" data-cart-close>' + tr('Keep shopping','Tiếp tục mua sắm') + '</button></div>') +
    '</div></section></aside>';
  const notices =
    (pending ? '<p class="notice" role="status">' + tr('A shopping request is pending. ','Có thao tác đang chờ xử lý. ') + '<button type="button" class="link" data-cart-open>' + tr('Recover the original request','Kiểm tra thao tác trước') + '</button>.</p>' : '') +
    (sessionEnded ? '<p class="notice" role="status">' + tr('You were away for a while, so your guest session and cart were cleared. ','Phiên khách đã hết hạn và giỏ đã được xóa. ') + '<a href="/">' + tr('Start again','Bắt đầu lại') + '</a></p>' :
      !pending&&state?.unavailable ? '<p class="notice" role="status">' + tr('Your cart could not be loaded, so adding products is paused. ','Chưa tải được giỏ nên chưa thể thêm hàng. ') + '<a href="/">' + tr('Try again','Tải lại giỏ') + '</a></p>' : '');
  return { cartButton, commerce, disabled, notices };
}
// What the drawer already shows needs no sentence about it: the items themselves, or the checkout card of the order.
function previousResults(results:NonNullable<ChatMessage['results']>){
  const rows=catalogGroups(results).flatMap(group=>group.products).map(product=>
    '<li>'+escape(product.title)+' · '+escape(money(product.variants[0]?.price))+'</li>');
  return rows.length?'<details><summary>'+tr('Review earlier results','Xem lại kết quả')+'</summary><p>'+
    tr('Earlier prices. Search again to check stock and price before buying.','Giá ở lượt tìm cũ. Tìm lại để kiểm tra giá và tồn kho trước khi mua.')+'</p><ul>'+rows.join('')+'</ul></details>':'';
}
// Why a shop takes no order, in words. The API only gives the code.
const refusals:Record<string,[en:string,vi:string]>={shop_checkout_not_ready:['This shop takes no orders at the moment.','Shop hiện chưa nhận đơn.'],shop_suspended:['This shop is suspended and takes no new orders.','Shop đang bị tạm ngưng nên không nhận đơn mới.'],
  new_orders_closed:['ShowMeOut takes no new orders at the moment.','ShowMeOut đang tạm ngưng nhận đơn mới.'],buy_at_shop:['Buy this item on the shop’s own website.','Sản phẩm này mua trên web của shop.']};
function summaryText(text:string){
  if(buyerLanguage()==='en')return Object.entries(refusals).find(([code])=>text.startsWith('Request rejected')&&text.includes(code))?.[1][0]??text;
  if(text.startsWith('Outcome pending'))return 'Chưa rõ kết quả. Kiểm tra thao tác trước khi tiếp tục.';
  if(text.startsWith('Checkout canceled'))return 'Đã hủy đặt hàng. Chưa thu tiền.'+(text.includes('back in your cart')?' Sản phẩm đã trở lại giỏ.':'');
  if(text.startsWith('Checkout expired'))return 'Phiên đặt hàng đã hết hạn hoặc chưa hoàn tất. Chưa thu tiền.';
  for(const [code,said] of Object.entries(refusals))if(text.startsWith('Request rejected')&&text.includes(code))return said[1];
  if(text.startsWith('Request rejected'))return 'Yêu cầu bị từ chối. Kiểm tra lại giỏ và các đơn đã tạo trước khi thử lại.';
  if(text.startsWith('Request key conflicts'))return 'Kiểm tra thao tác trước khi gửi yêu cầu khác.';
  return text;
}
function routineSummary(summary: string, checkouts: NonNullable<ShoppingState['cart']>[]) {
  return ['Added to the retailer cart.', 'Cart updated.', 'Cart canceled.'].includes(summary) ||
    checkouts.length > 0 && /^(Checkout created;|Created a checkout for each)/.test(summary) ||
    checkouts.some(checkout => checkout.body.status === 'completed') && ['Order placed. No payment was collected.', 'Request sent to the shop. You pay on delivery.'].includes(summary);
}

type Product = ReturnType<typeof catalogGroups>[number]['products'][number];
type Variant = Product['variants'][number];
const colorOption = /^(color|colour|mau|màu)$/i, sizeOption = /^(size|cỡ|kích cỡ|kich_co)$/i;
const sizeOf=(v:Variant)=>v.options.find(o=>sizeOption.test(o.name))?.label??'';
const colorOf=(v:Variant)=>v.options.find(o=>colorOption.test(o.name))?.label??'';
const firstOffer=(p:Product)=>p.variants.find(v=>v.selectable)??p.variants[0];
const photoAlt=(p:Product,v?:Variant)=>(v?.photo?tr('Photograph of ','Ảnh '):tr('Synthetic illustration of ','Ảnh minh họa '))+p.title;
const offerPrice=(v?:Variant)=>v?.price&&v.snapshotFresh!==false?money(v.price):tr('Check price','Kiểm tra giá');
const days = (variant: Variant) => variant.delivery ? tr('Delivery ','Giao trong ') + variant.delivery.minDays + '–' + variant.delivery.maxDays + tr(' days',' ngày') +
  (variant.delivery.feeMinor === null ? tr(' · fee undetermined',' · chưa rõ phí') : variant.delivery.feeMinor === 0 ? tr(' · free',' · miễn phí') : variant.price ? tr(' · fee ',' · phí ') + money({ amount: variant.delivery.feeMinor, currency: variant.price.currency }) : '') : '';
function ratingText(v?:Variant){
  const rating=freshRating(v?.rating);
  if(!rating)return '';
  return '★ '+rating.score.toFixed(1)+' · '+rating.count.toLocaleString(buyerLanguage()==='vi'?'vi-VN':'en-US')+
    tr(' reviews',' đánh giá');
}
function productCard(product:Product,id:string){
  const offer=firstOffer(product);
  const shops=new Set(product.variants.map(v=>v.sellerId||v.seller).filter(Boolean));
  const seller=offer?.seller??tr('Seller not supplied','Chưa rõ shop');
  const more=shops.size>1?' + '+(shops.size-1)+tr(' more',' shop khác'):'';
  const colors=new Set(product.variants.map(colorOf).filter(Boolean));
  const subtitle=offer?.selectable?[colorOf(offer),colors.size>1?'+'+(colors.size-1):''].filter(Boolean).join(' '):offer?stockLabel(offer):tr('Unavailable','Chưa có hàng');
  return `<button type="button" class="product-card" data-open="${id}" aria-haspopup="dialog" aria-controls="${id}">
    <span class="card-photo${offer?.studio?' studio':''}"><img src="${escape(offer?.image??'/assets/product-placeholder.svg')}" loading="lazy" alt="${escape(photoAlt(product,offer))}"></span>
    <span class="card-copy"><strong>${escape(product.title)}</strong><small>${escape(subtitle)}</small>
    <span class="card-price">${escape(offerPrice(offer))}</span><small>${escape(seller+more)}</small>${ratingText(offer)?'<small class="card-rating">'+escape(ratingText(offer))+'</small>':''}</span></button>`;
}

function productDetail(product:Product,id:string,disabled:boolean){
  const first=firstOffer(product);
  const choices=(axis:'size'|'color',name:string,get:(v:Variant)=>string)=>{
    const labels=[...new Set(product.variants.map(get))];
    if(!labels.some(Boolean))return '';
    const buttons=labels.map(label=>{
      const thumbnail=axis==='color'?product.variants.find(v=>colorOf(v)===label&&v.photo):undefined;
      return `<button type="button" data-axis="${axis}" data-value="${escape(label)}" aria-pressed="${!!first&&get(first)===label}">${thumbnail?`<img src="${escape(thumbnail.image)}" loading="lazy" alt="">`:''}${escape(label||tr('Unspecified','Chưa rõ'))}</button>`;
    });
    return `<fieldset class="variant-options"><legend>${name}</legend>${buttons.join('')}</fieldset>`;
  };
  // Each row represents one catalog offer. The picker only exposes rows matching both selected options.
  const rows=product.variants.map(v=>{
    const seller=v.seller||tr('Seller not supplied','Chưa rõ shop');
    const description=[ratingText(v),!v.selectable?stockLabel(v):'',days(v),!sizeOf(v)&&!colorOf(v)?v.title:''].filter(Boolean).join(' · ');
    return `<button type="button" class="shop-row" data-size="${escape(sizeOf(v))}" data-color="${escape(colorOf(v))}"
      data-seller="${escape(v.sellerId||seller)}" data-variant="${escape(v.id)}" data-title="${escape(v.title)}"
      data-image="${escape(v.image)}" data-note="${escape(atShopText(v))}" data-alt="${escape(photoAlt(product,v))}" data-stock="${escape(stockLabel(v))}"${v.buyAtShop?` data-shop-page="${escape(v.shopPage)}"`:''}
      aria-pressed="${v===first}"${v.selectable||v.shopPage?'':' disabled'}${first&&sizeOf(v)===sizeOf(first)&&colorOf(v)===colorOf(first)?'':' hidden'}>
      <span class="shop-avatar" aria-hidden="true">${escape([...seller][0]?.toUpperCase())}</span>
      <span class="shop-info"><strong>${escape(seller)}</strong>${description?`<small>${escape(description)}</small>`:''}</span>
      <span class="shop-price">${escape(offerPrice(v))}</span></button>`;
  }).join('');
  return `<dialog class="product-detail" id="${id}" aria-labelledby="${id}-title">
    <div class="detail-top"><strong id="${id}-title">${escape(product.title)}</strong>
    <button type="button" class="icon-button" data-back autofocus aria-label="${tr('Close product details','Đóng chi tiết sản phẩm')}">${closeIcon}</button></div>
    <div class="detail-layout"><img class="detail-image" src="${escape(first?.image??'/assets/product-placeholder.svg')}" alt="${escape(photoAlt(product,first))}">
    <div class="detail-options"><div aria-live="polite"><strong class="detail-price">${escape(offerPrice(first))}</strong>
    <span class="stock-label">${first?stockLabel(first):tr('Unavailable','Chưa có hàng')}</span></div>
    ${choices('size',tr('Size','Kích cỡ'),sizeOf)}${choices('color',tr('Color','Màu sắc'),colorOf)}
    ${rows?`<fieldset class="seller-options"><legend>${tr('Seller','Shop bán')}</legend>${rows}</fieldset>`:''}
    ${product.description&&product.description!==product.title?`<p>${escape(product.description)}</p>`:''}
    <small>${tr('Delivery fees are separate. Stock is not reserved.','Phí giao hàng tính riêng. Sản phẩm chưa được giữ chỗ.')}</small></div></div>
    <div class="detail-actions"><div class="quantity"${first?.buyAtShop?' hidden':''}><button type="button" data-adjust="-1" aria-label="${tr('Decrease quantity','Giảm số lượng')}">−</button>
    <input name="quantity" aria-label="${tr('Quantity','Số lượng')}" type="number" min="1" max="20" required value="1">
    <button type="button" data-adjust="1" aria-label="${tr('Increase quantity','Tăng số lượng')}">+</button></div>
    <a class="shop-link" target="_blank" rel="noopener"${first?.shopPage?` href="${escape(first.shopPage)}"`:' hidden'}>${tr('Go to the shop’s page','Mua tại cửa hàng')}</a>
    <button class="add-button"${first?.buyAtShop?' hidden':''} data-variant="${escape(first?.id)}" data-title="${escape(first?.title)}" data-key="${randomUUID()}"${disabled?' data-blocked':''}${disabled||!first?.selectable||first.buyAtShop?' disabled':''}>${tr('Add to cart','Thêm vào giỏ')}</button>
    <span class="selection-status" role="status">${escape(atShopText(first))}</span></div></dialog>`;
}
// Said beside the link: the order is made on the shop's page, where the shopper checks what they picked here.
function atShopText(v?:Variant){
  if(v?.saleBlocked==='checkout_not_ready')return tr('This shop takes no orders at the moment.','Shop hiện chưa nhận đơn.');
  if(!v?.buyAtShop)return '';
  const shop=v.seller??tr('the shop','cửa hàng');
  if(v.saleBlocked==='website_unverified')return tr('This item is sold on the website of '+shop+', which ShowMeOut has not verified yet.','Sản phẩm này bán trên web của '+shop+', ShowMeOut chưa xác minh web này.');
  if(!v.shopPage)return tr('This item is sold on the website of '+shop+', but the shop gave no valid link to it.','Sản phẩm này bán trên web của '+shop+', nhưng shop chưa có đường dẫn hợp lệ.');
  const picked=[colorOf(v)&&tr('colour ','màu ')+colorOf(v),sizeOf(v)&&tr('size ','cỡ ')+sizeOf(v)].filter(Boolean).join(', ');
  return tr('You order on the page of '+shop+'.','Bạn đặt hàng trên trang của '+shop+'.')+(picked?tr(' Check '+picked+' there before you order.',' Kiểm tra lại '+picked+' trước khi đặt.'):'');
}
function stockLabel(variant:Variant){
  if(variant.snapshotFresh===false||!variant.price)return tr('Check price again','Cần kiểm tra lại giá');
  if(variant.selectable||variant.saleBlocked&&variant.availability==='in_stock')return tr('In stock','Còn hàng');
  return variant.availability==='out_of_stock'?tr('Out of stock','Hết hàng'):tr('Availability unknown','Chưa rõ tồn kho');
}
const statusLabels = ():Record<string,string> => ({ requires_escalation: tr('Waiting for your confirmation','Chờ bạn xác nhận'), completed: tr('Order placed','Đã đặt đơn mô phỏng'), incomplete: tr('Expired','Hết hạn'), canceled: tr('Canceled','Đã hủy') });
const totalLabels = ():Record<string,string> => ({ subtotal: tr('Subtotal','Tạm tính'), discount: tr('Discount','Giảm giá'), items_discount: tr('Lowered by the shop','Shop đã giảm'), fulfillment: tr('Delivery fee','Phí giao'), total: tr('Total','Tổng cộng') });
// A drawn arrow, not the "↑" character: a glyph sits wherever its font puts it inside the line, so it never looks centred in a circle.
const sendIcon = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg>';
const bagIcon ='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/></svg>';
const closeIcon = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const trashIcon = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';
const openStages = codStages.filter(stage => !endedStages.includes(stage));
function commerceMessage(message:{code?:string;content:string}){
  if(buyerLanguage()==='en')return message.content;
  const said=[codReview,...Object.values(stageInChat).map(stage=>stage.about)].find(([en])=>en===message.content);
  if(said)return said[1];
  switch(message.code){
    case 'buyer_review_required':return 'Xác nhận đơn mô phỏng trên trang của shop. Không thu tiền.';
    case 'checkout_expired':return 'Phiên đặt hàng đã hết hạn. Hãy tạo giỏ mới.';
    case 'order_placed_unpaid':return 'Đã đặt đơn mô phỏng. Chưa thu tiền.';
    case 'items_returned_to_cart':return 'Sản phẩm đã trở lại giỏ.';
    case 'discount_code_not_applied':{
      const code=/^Discount code (.+) was rejected by the retailer[.]$/.exec(message.content)?.[1];
      return code?'Shop không áp dụng mã '+code+'.':'Mã giảm giá không được áp dụng.';
    }
    case 'cart_canceled':case 'cart_completed':case 'cart_expired':return 'Giỏ này đã đóng. Hãy tạo giỏ mới để tiếp tục.';
    default:return message.content;
  }
}
// A checkout that ends in an order paid on delivery. All of them share ShowMeOut's own order page.
const waitsForOrderPage = (body: any) => body.status === 'requires_escalation' && !!body.continue_url && (body.messages ?? []).some((message: any) => message.content === codReview[0]);
const handoff = (id: string, label: string) => '<p class="handoff"><a href="/shopping/handoff/' + escape(id) + '" class="cta-link" target="_blank" rel="noopener noreferrer">' + label + '<span class="sr">' + tr(' (new tab)',' (tab mới)') + '</span> <span aria-hidden="true">↗</span></a><small>' +
  tr('Opens in a new tab. Come back here after you confirm: the status updates by itself. ','Mở trong tab mới. Quay lại đây sau khi xác nhận để xem trạng thái tự cập nhật. ') + '<a href="/" data-check-status>' + tr('Check now','Kiểm tra ngay') + '</a></small></p>';
// together: the cards share one link, which stands below them.
function shoppingResource(resource: NonNullable<ShoppingState['cart']>, kind: 'cart'|'checkout', disabled: boolean, images: Map<string, string>, together = false) {
  const body = resource.body;
  const cart = kind === 'cart';
  const editable = cart || body.status === 'requires_escalation';
  const stage = cart ? undefined : orderStage(body);
  const pill = !stage ? body.status : lostStages.includes(stage) ? 'canceled' : endedStages.includes(stage) ? 'completed' : 'open';
  const amount = (value: number) => escape(money({amount:value,currency:body.currency}));
  const messages = (body.messages ?? []).map((message: any) => '<p class="cart-msg">' + escape(commerceMessage(message)) + '</p>').join('');
  // One product card per line: picture, name, unit price, a quantity stepper and Remove. A quantity change saves itself (see the script).
  const line = (line: any) => { const image = images.get(line.item.id); return '<div class="cart-line"><img src="' + escape(image ?? '/assets/product-placeholder.svg') + '" data-image-for="' + escape(line.item.id) + '" alt="" loading="lazy">' +
    '<div class="line-info"><span class="line-title">' + escape(line.item.title) + '</span><span class="line-unit">' + amount(line.item.price) + tr(' each',' mỗi sản phẩm') + '</span>' +
    (cart ? '<span class="stepper"><button type="button" data-step="-1" aria-label="' + tr('One less ','Giảm một ') + escape(line.item.title) + '"' + (line.quantity <= 1 ? ' disabled' : '') + '>−</button>' +
      '<input class="line-qty" name="quantity_' + escape(line.item.id) + '" aria-label="' + tr('Quantity for ','Số lượng ') + escape(line.item.title) + '" type="number" min="0" max="20" value="' + line.quantity + '" required>' +
      '<button type="button" data-step="1" aria-label="' + tr('One more ','Tăng một ') + escape(line.item.title) + '"' + (line.quantity >= 20 ? ' disabled' : '') + '>+</button></span>' :
      '<span class="line-qty-read">× ' + escape(line.quantity) + '</span>') + '</div>' +
    '<div class="line-side"><span class="line-total">' + amount(line.item.price * line.quantity) + '</span>' +
    (cart ? '<button type="button" class="line-remove" data-remove="' + escape(line.item.id) + '" aria-label="' + tr('Remove ','Xóa ') + escape(line.item.title) + '">' + trashIcon + tr('Remove','Xóa') + '</button>' : '') + '</div></div>'; };
  // The bill is split per shop (seller): one block per shop; with several shops in the cart each block has its own checkout.
  const shops = sellerGroups(body.line_items);
  function shopVoucher(id?:string){
    const code=process.env.SHOP_DEMO_MODE&&profiles.find(p=>p.code===id)?.voucher;
    if(!code)return '';
    const selected=body.discounts?.codes?.includes(code);
    const saved=body.discounts?.applied?.find((v:any)=>v.code===code)?.amount;
    return '<button type="button" class="link" data-shop-voucher="'+code+'" aria-pressed="'+Boolean(selected)+'">'+
      (selected?tr('Remove ','Bỏ mã '):tr('Apply ','Áp mã '))+code+' · '+(saved?'−'+amount(saved):tr('10% from ₫100,000','Giảm 10% từ 100.000đ'))+'</button>';
  }
  const shop = shops.length === 1 && shops[0]!.name ? shops[0]!.name : undefined;
  // A checkout is one shop already (named in its head), so its lines are listed without a shop block.
  const groups = !cart ? '<div class="checkout-lines">' + body.line_items.map(line).join('') + '</div>' : shops.map(group => '<section class="shop-group"' + (group.id ? ' data-seller="' + escape(group.id) + '" data-shop="' + escape(group.name ?? tr('this shop','shop này')) + '"' : '') + '><div class="shop-head"><span class="shop-mark" aria-hidden="true">' +
    escape([...(group.name ?? 'Shop').trim()][0]?.toUpperCase() ?? 'S') + '</span><h4>' + escape(group.name ?? tr('Retailer','Shop')) + '</h4>' +
    (shops.length > 1 ? '<span class="shop-subtotal">' + tr('Shop subtotal: ','Tạm tính tại shop · ') + amount(group.lines.reduce((sum: number, entry: any) => sum + entry.item.price * entry.quantity, 0)) + '</span>' : '') +
    '</div>' + group.lines.map(line).join('') + shopVoucher(group.id) +
    (cart && shops.length > 1 && group.id ? '<button class="primary shop-checkout" name="action" value="checkout:' + escape(group.id) + '">' + tr('Check out only ','Chỉ đặt tại ') + escape(group.name ?? tr('this shop','shop này')) + '</button>' : '') +
    '</section>').join('');
  const total = (body.totals ?? []).find((entry: any) => entry.type === 'total')?.amount;
  const totals = '<dl class="cart-totals">' + (body.totals ?? []).map((entry: any) => '<div class="total-' + escape(entry.type) + '"><dt>' + escape(totalLabels()[entry.type] ?? entry.type) +
    '</dt><dd>' + amount(entry.amount) + '</dd></div>').join('') + '</dl>';
  const codes = escape((body.discounts?.codes ?? []).join(','));
  const head = cart ? '' : '<div class="checkout-head"><h4>' + tr('Checkout','Đặt hàng') + (shop ? ' · ' + escape(shop) : '') + '</h4><span class="pill pill-' + escape(pill) + '">' +
    escape(stage ? tr(...stageInChat[stage].label) : statusLabels()[body.status] ?? body.status) + '</span></div>';
  const sellerId = !cart && shops.length === 1 ? shops[0]!.id : undefined;
  return '<article class="owned-resource ' + (cart ? 'cart-body" id="cart-remaining' : 'checkout-card"' + (sellerId ? ' data-seller="' + escape(sellerId) + '" data-shop="' + escape(shop ?? tr('this shop','shop này')) + '"' : '') +
    ' data-status="' + escape(liveStatus(body)) + '" data-id="' + escape(body.id)) + '">' + head + messages +
    '<form class="commerce-form" id="form-' + escape(body.id) + '" data-kind="' + kind + '" data-id="' + escape(body.id) + '" data-revision="' + escape(responseRevision(resource)) + '" data-key="' + randomUUID() + '"><fieldset' + (disabled || !editable ? ' disabled' : '') + '><legend class="sr">' + tr('Retailer-confirmed items','Sản phẩm shop đã xác nhận') + (cart && shop ? tr(' from ',' từ ') + escape(shop) : '') + '</legend>' +
    groups +
    (cart ? '<details class="voucher"' + (codes ? ' open' : '') + '><summary>' + tr('Discount code','Mã giảm giá') + '</summary><div class="voucher-row"><input id="codes-' + escape(body.id) + '" name="codes" aria-label="' + tr('Discount codes, separated by commas','Mã giảm giá, cách nhau bằng dấu phẩy') + '" maxlength="400" value="' + codes + '" placeholder="SAVE10"><button class="secondary" name="action" value="update">' + tr('Apply','Áp dụng') + '</button>' +
        (codes ? '<button type="button" class="link" data-clear-vouchers>' + tr('Remove','Xóa') + '</button>' : '') + '</div></details>' +
      '<button class="link danger empty-cart" name="action" value="cancel">' + tr('Empty cart','Xóa hết giỏ') + '</button><div class="cart-pay">' + totals +
      (shops.length <= 1 ? '<button class="primary" name="action" value="checkout">' + tr('Check out','Đặt hàng') + (total !== undefined ? ' · ' + amount(total) : '') + '</button>' :
        shops.every(group => group.id) ? '<button class="primary" name="action" value="checkout_all">' + tr('Check out all ','Đặt tại cả ') + shops.length + tr(' shops',' shop') + (total !== undefined ? ' · ' + amount(total) : '') + '</button>' : '') +
      '<p class="pay-note">' + tr('Next: enter your details and see the delivery fee on the order page.','Bước tiếp theo, điền thông tin và xem phí giao ở trang đặt hàng.') + '</p></div>' :
      totals + '<input type="hidden" name="codes" value="' + codes + '">') +
    '</fieldset></form>' +
    (!together && kind === 'checkout' && body.status === 'requires_escalation' && body.continue_url ? handoff(body.id, waitsForOrderPage(body) ? tr('Open the order page','Mở trang đặt hàng') : tr('Confirm on ','Xác nhận tại ') + (shop ? escape(shop) + tr('’s','') : tr('the shop’s','shop')) + tr(' page','')) : '') +
    // Cancelling belongs to the same form as its items, and sits after the page link because it is the rarer choice.
    (!cart && editable ? '<button class="link danger" form="form-' + escape(body.id) + '" name="action" value="cancel"' + (disabled ? ' disabled' : '') + '>' + tr('Cancel checkout','Hủy đặt hàng') + '</button>' : '') +
    (body.status === 'completed' && body.order && !stage ? '<p class="order-done" role="status">' + tr('Order placed: ','Đã đặt đơn mô phỏng · ') + escape(body.order.id) + tr('. No payment was collected.','. Chưa thu tiền.') + '</p>' : '') +
    (stage && body.order?.label ? '<p class="order-done" role="status">' + tr('Order ','Mã đơn ') + '<strong>' + escape(body.order.label) + '</strong>' + tr('. Its link is in your email.','. Link theo dõi nằm trong email của bạn.') + '</p>' : '') +
    '</article>';
}

// Shown the moment a message is sent: the shopper's own line appears at once (their message was received) and this bubble says the
// assistant is working on the answer. The dots are decoration; the sentence inside is what a screen reader announces.
const typingIndicator = () => '<article class="message assistant typing" id="typing-indicator" hidden><span class="speaker">SMO</span>' +
  '<div class="message-body"><p class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></p>' +
  '<p class="sr" role="status" aria-live="polite">' + tr('Your message was received. The assistant is replying.','Đã nhận tin nhắn. Trợ lý đang trả lời.') + '</p></div></article>';

// The shop's categories, as the retailer feed names them (the catalog matches these words whole). The Category button opens a
// popup of checkboxes; Apply shows that category's products at once (POST /catalog/browse) and keeps the filter on later chat
// searches until Clear. The picker works without the model, so it stays usable while chat is unavailable.
export const shopCategories = shopCategoryNames.map(name => [name, shopCategoryLabels[name]] as const);
function categoryPicker(enabled: boolean) {
  return '<div class="category-tools"><button type="button" id="category-button" class="category-button" aria-haspopup="dialog" aria-expanded="false" aria-controls="category-popup"' + (enabled ? '' : ' disabled') + '>' + tr('Category','Danh mục') + '</button>' +
    '<span id="category-chips" class="category-chips" aria-live="polite"></span>' +
    '<div id="category-popup" class="category-popup" role="dialog" aria-label="' + tr('Choose categories','Chọn danh mục') + '" hidden><p class="category-title">' + tr('Show only','Chỉ hiển thị') + '</p><div class="category-list">' +
    shopCategories.map(([value, label]) => '<label class="category-option"><input type="checkbox" name="category" value="' + value + '"> ' + tr(label,categoryVi[value]??label) + '</label>').join('') +
    '</div><div class="commerce-buttons"><button type="button" class="link" data-category-clear>' + tr('Clear','Bỏ lọc') + '</button><button type="button" class="primary" data-category-apply>' + tr('Apply','Áp dụng') + '</button></div><p class="category-status" role="status"></p></div></div>';
}

// Opens ShowMeOut's terms. A shop's own terms are not here: they are on that shop's checkout page, next to the order it covers.
const policyButton = () => '<button type="button" class="link policy-button" data-policies aria-haspopup="dialog">' + tr('ShowMeOut terms','Điều khoản ShowMeOut') + '</button>';
// ShowMeOut's own terms, written in the repository and rendered here: no shop's text and no network read. Each shop's delivery,
// returns and contact terms belong to that shop and appear on its checkout page, where the buyer confirms the order.
const policyDialog = () => '<dialog id="policy-dialog" class="policy-sheet" aria-labelledby="policy-title">' +
  '<div class="policy-head"><span class="policy-mark" aria-hidden="true">' + bagIcon + '</span>' +
  '<div class="policy-heading"><h2 id="policy-title">' + escape(tr(platformPolicyTitle,'Điều khoản ShowMeOut')) + '</h2><p class="policy-shop">' + escape(tr(platformPolicyLead,'Trách nhiệm của ShowMeOut và từng shop.')) + '</p></div>' +
  '<button type="button" class="policy-close" data-policy-close aria-label="' + tr('Close the terms','Đóng điều khoản') + '">×</button></div>' +
  '<div class="policy-body">' +
  (buyerLanguage()==='vi'?platformPolicyVi:platformPolicy).map(section => '<section><h3>' + escape(section.title) + '</h3>' +
    section.lines.map(line => '<p>' + escape(line) + '</p>').join('') + '</section>').join('') +
  '<p class="policy-foot">'+tr('ShowMeOut terms of ','Điều khoản ShowMeOut ngày ')+escape(platformPolicyVersion)+
  tr(". Each shop sets its own delivery, returns and contact terms; you read them on that shop's checkout page before you confirm.",'. Xem chính sách giao hàng, đổi trả và liên hệ trên trang của từng shop trước khi xác nhận.')+'</p>' +
  '</div></dialog>';

// One total across the shops' checkouts (same currency only; otherwise each card's own total stands alone).
function grandTotal(checkouts: NonNullable<ShoppingState['cart']>[]) {
  if (checkouts.length < 2 || new Set(checkouts.map(checkout => checkout.body.currency)).size !== 1) return '';
  const sum = checkouts.reduce((total, checkout) => total + Number((checkout.body.totals ?? []).find((entry: any) => entry.type === 'total')?.amount ?? 0), 0);
  return '<dl class="cart-totals grand-total"><div class="total-total"><dt>' + tr('Grand total','Tổng các đơn') + '</dt><dd>' + escape(money({ amount: sum, currency: checkouts[0]!.body.currency })) + '</dd></div></dl>';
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

const compactSidebarQuery = '(max-width:1024px)';
const shoppingStyles = `
${shoppingTheme}
*{box-sizing:border-box}
body{margin:0;height:100vh;height:100dvh;overflow:hidden;background:var(--paper);color:var(--ink);font:16px/1.5 "Segoe UI",system-ui,sans-serif;overflow-wrap:anywhere}
a{color:inherit}button,input,textarea{font:inherit}::placeholder{color:var(--placeholder);opacity:1}button{cursor:pointer}button:disabled,input:disabled{cursor:not-allowed;opacity:.5}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}#cart-title:focus,#content:focus{outline:none}
.app-shell{height:100%;display:flex}.brand{white-space:nowrap;display:flex;align-items:center;gap:10px;text-decoration:none;font-weight:650}.brand span,.welcome-mark span{background:var(--yellow);color:var(--on-yellow);padding:6px 8px;font-size:12px;line-height:1.2;border-radius:6px;font-weight:650}
.sidebar{flex:none;width:clamp(212px,19vw,260px);overflow-y:auto;background:var(--side);border-right:1px solid var(--line);padding:18px 14px}.sidebar .brand{padding:0 8px 14px}.sidebar summary{display:none}.sidebar ul{list-style:none;margin:14px 0 0;padding:0}.sidebar li a{display:block;padding:8px 10px;border-radius:8px;font-size:14px;text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sidebar li a:hover{background:var(--hover)}.sidebar li a[aria-current=page]{background:var(--current);font-weight:600}.new-chat{margin:0}.new-chat button{width:100%;text-align:left;background:var(--card)}.new-chat button:hover{border-color:var(--ink)}.sidebar p{font-size:12px;padding:0 10px}.product-rail,.cart-scroll,#chat-scroll{scrollbar-width:thin;scrollbar-color:var(--scroll) transparent}
main{--column:clamp(1000px,76vw,1240px);position:relative;flex:1;min-width:0;min-height:0;display:flex;flex-direction:column}header{flex:none;display:flex;justify-content:flex-end;gap:10px;padding:14px 20px 8px}
.column,#composer{width:min(100% - 40px,var(--column));margin:0 auto}#chat-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior-y:contain;scrollbar-gutter:stable both-edges;padding:8px 0}
/* The first screen: the question and the composer stand together in the middle of the page. */
main.empty{--column:760px;justify-content:center}main.empty header{position:absolute;top:0;right:0}main.empty #chat-scroll{flex:0 1 auto}main.empty #composer{margin-bottom:9vh}.onboarding{text-align:center;padding:8px 0 20px}.welcome-mark{display:inline-flex;align-items:center;gap:10px;margin:0;color:var(--muted);font-size:15px}.onboarding>p:last-child{margin:0;color:var(--muted)}main:not(.empty) .onboarding,main:not(.empty) .suggestions{display:none}
h1{font-size:clamp(28px,3.4vw,42px);line-height:1.17;font-weight:500;letter-spacing:-.03em;margin:16px 0 10px;text-wrap:balance}h2{font-weight:550;line-height:1.3}h3{font-size:14px;margin:20px 0 10px;font-weight:600}h4{font-size:15px;line-height:1.3;margin:0}
.muted,small{color:var(--muted)}.message{margin:18px 0;scroll-margin-top:12px;display:flex;gap:12px;align-items:flex-start}.message-body{min-width:0;max-width:96ch}.message p{margin:0;white-space:pre-wrap}.speaker{font-size:10px;flex:none;background:var(--yellow);color:var(--on-yellow);padding:7px 4px;border-radius:50%;width:32px;text-align:center}
.catalog-activity{margin-bottom:4px;font-size:13px}.catalog-activity summary{width:fit-content;cursor:pointer;padding:6px 0;color:var(--muted)}.activity-count{margin-left:8px;font-variant-numeric:tabular-nums}.catalog-activity ul{list-style:none;margin:0;padding:0 0 6px;max-height:12rem;overflow-y:auto}.activity-row{display:flex;flex-wrap:wrap;gap:4px 10px;padding:7px 0;border-top:1px solid var(--line);align-items:baseline}.activity-kind{font-weight:600;min-width:6.5em}.activity-label{flex:1;min-width:6em}.activity-result{color:var(--muted);white-space:nowrap}
.user{justify-content:flex-end}.user .message-body{max-width:min(92%,72ch)}.user .speaker{display:none}.user p{background:var(--soft);padding:12px 18px;border-radius:18px 18px 3px 18px}
/* The photographs have this grey in their own pixels, so their tile keeps it in both themes. */
button{border:1px solid var(--line);border-radius:8px;padding:8px 12px;background:var(--card);color:var(--ink)}
${shoppingProductStyles}
.product-detail{width:min(860px,94vw);max-width:none;max-height:92dvh;padding:0;background:var(--card);color:var(--ink);border:0;border-radius:22px;overflow:hidden;box-shadow:0 24px 80px #0003}
.product-detail[open]{display:flex;flex-direction:column}
.product-detail::backdrop{background:rgba(12,16,21,.52)}
.detail-top,.detail-actions{display:flex;align-items:center;gap:12px;padding:14px 22px;flex:none}
.detail-top{justify-content:space-between;font-size:19px;line-height:1.25}
.detail-top strong{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.detail-top button{background:var(--soft);flex:none}
.detail-layout{display:grid;grid-template-columns:1fr 1fr;gap:26px;padding:4px 22px 22px;overflow:auto;overscroll-behavior:contain;align-items:start;min-height:0}
.detail-image{border-radius:15px;aspect-ratio:1;position:sticky;top:0;max-height:55dvh}
.detail-options{min-width:0;font-size:14px}
.detail-price{display:block;font-size:25px;letter-spacing:-.5px}
.stock-label{font-size:13px;color:var(--muted)}
.product-detail fieldset{padding:0;min-width:0;margin:18px 0 0;border:0;display:flex;flex-wrap:wrap;gap:8px}
.product-detail legend{padding:0 0 8px;font-weight:650;font-size:14px}
.variant-options button{min-height:42px;min-width:46px;border-radius:10px;text-transform:capitalize}
.variant-options button:has(img){display:inline-flex;align-items:center;gap:8px;padding:4px 12px 4px 4px}
.variant-options img{width:38px;height:36px;object-fit:contain;border-radius:7px;background:#f2f2ef}
.variant-options button[aria-pressed=true]{background:var(--ink);color:var(--on-ink);border-color:var(--ink)}
.detail-options p{margin:16px 0 8px;color:var(--body-text)}
.detail-options>small{margin-top:14px}
.detail-actions{border-top:1px solid var(--line);flex-wrap:wrap;padding-bottom:max(16px,env(safe-area-inset-bottom))}
.detail-actions [hidden]{display:none!important}
.detail-actions .quantity{display:flex;border:1px solid var(--line);border-radius:12px;align-items:center;height:48px}
.quantity input,.quantity button{width:40px;text-align:center;padding:0;background:transparent;border:none;color:inherit;height:42px}
.quantity input{appearance:textfield;font-weight:600}.quantity button{font-size:21px}
.quantity input::-webkit-inner-spin-button,.quantity input::-webkit-outer-spin-button{appearance:none}
.selection-status:not(:empty){width:100%;font-size:13px}.selection-status:empty{display:none}
@media(max-width:700px){
 .product-detail{width:100%;margin:auto 0 0;max-height:94dvh;border-radius:22px 22px 0 0}
 .detail-top,.detail-actions{padding-inline:16px}.detail-layout{grid-template-columns:minmax(0,1fr);gap:14px;padding:0 16px 18px}
 .detail-image{position:static;max-height:36dvh}.detail-actions{gap:8px}.quantity input,.quantity button{width:35px}
}
.focus-bar{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid var(--ink);border-radius:14px;background:var(--tint)}.focus-note{margin:0;font-size:13px}#shopping-state.focus-one .cart-body,#shopping-state.focus-one .cart-note,#shopping-state.focus-one .split-note,#shopping-state.focus-one .grand-total,#shopping-state.focus-one .remaining-note,#shopping-state.focus-one .checkout-card:not(.focused){display:none}
#composer{flex:none;padding:8px 0 10px;z-index:3}.composer-box{display:flex;flex-direction:column;gap:6px;background:var(--card);border:1px solid var(--field);border-radius:20px;padding:14px 12px 10px;box-shadow:0 2px 14px rgba(34,38,36,.06)}
/* The whole rounded box is the focus ring: an outline around the bare textarea drew a square inside the rounded border. */
.composer-box:focus-within{border-color:var(--focus);box-shadow:0 0 0 3px var(--focus-glow)}.composer-box textarea:focus-visible{outline:none}
.composer-box textarea{width:100%;min-width:0;resize:none;border:0;background:transparent;min-height:34px;max-height:min(180px,22dvh);padding:4px 6px;field-sizing:content}
/* Grid centring, not the text baseline, puts the arrow in the middle of the circle. */
.send-button{display:grid;place-items:center;background:var(--ink);color:var(--on-ink);flex:none;width:38px;height:38px;padding:0;border-radius:50%;line-height:1}#chat-status{font-size:13px;margin:8px 0;min-height:1.5em}#chat-status:empty{min-height:0;margin:0}.send-failure{font-size:14px;margin-top:6px}.notice{padding:12px 14px;background:var(--notice);font-size:14px;border-radius:10px}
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
@media(min-width:1800px){body{font-size:17px}main.empty{--column:820px}.product-card{flex-basis:260px}.cart-drawer{width:460px;margin-right:-460px}}
@media(max-width:1199px){.cart-drawer{position:fixed;inset:0 0 0 auto;z-index:8;width:min(440px,100%);margin:0;transform:translateX(100%);box-shadow:0 0 40px rgba(34,38,36,.18)}.cart-drawer.open{transform:none}.cart-drawer.open+.cart-scrim{display:block;position:fixed;inset:0;z-index:7;background:var(--scrim)}}
/* Small screens: brand, chats and cart share one bar on top; the chat list drops down from it. */
@media${compactSidebarQuery}{.app-shell{flex-direction:column}.sidebar{width:auto;display:flex;align-items:center;gap:14px;height:58px;padding:0 122px 0 14px;overflow:visible;border:0;border-bottom:1px solid var(--line)}.sidebar .brand{padding:0}.sidebar details{margin-left:auto}.sidebar summary{display:block;cursor:pointer;font-size:14px;padding:8px}.sidebar-body{position:absolute;z-index:6;top:58px;left:0;right:0;max-height:60vh;overflow-y:auto;padding:14px;background:var(--side);border-bottom:1px solid var(--line);box-shadow:0 12px 24px rgba(34,38,36,.12)}main header,main.empty header{position:fixed;z-index:5;top:0;right:0;gap:8px;padding:8px 12px}.cart-word{display:none}.cart-button{padding:0 11px}.cart-badge{position:absolute;top:-5px;right:-5px}.cart-dot{right:auto;left:0}.column,#composer{width:calc(100% - 28px)}main.empty #composer{margin-bottom:4vh}.toast{top:10px;right:14px}}
@media(max-width:600px){
 #chat-scroll{scrollbar-gutter:auto}
 .column,#composer{width:calc(100% - 24px)}
 .message{gap:8px;margin:12px 0}.user p{padding:9px 12px}
 .product-rail{gap:10px}
}
@media(max-height:740px),(max-width:600px){
 #chat-scroll{padding-block:0}
 #composer{padding-block:4px 6px}.composer-box{padding:8px 10px;gap:2px}
 .fine-print{margin-top:4px;line-height:1.3}
}
@media(max-width:400px){.sidebar .brand{font-size:0;gap:0}}

@media(prefers-reduced-motion:no-preference){.cart-drawer{transition:margin-right .24s ease,transform .24s ease,visibility .24s}.cart-drawer.open{transition:margin-right .24s ease,transform .24s ease,visibility 0s}.cart-drawer.instant{transition:none}.cart-badge.bump{animation:bump .4s ease}@keyframes bump{40%{transform:scale(1.35)}}}
`;

export const shoppingScript = `'use strict';
const tr=(en,vi)=>document.documentElement?.lang==='vi'?vi:en;
const composer=document.getElementById('composer');
const sidebarBox=document.getElementById('sidebar-box');
const compactSidebar=typeof window!=='undefined'&&window.matchMedia?window.matchMedia('${compactSidebarQuery}'):null;
function syncSidebar(){if(sidebarBox)sidebarBox.open=!compactSidebar?.matches;}
syncSidebar();
compactSidebar?.addEventListener?.('change',syncSidebar);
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
const chatScroll=document.getElementById('chat-scroll'),IMAGES='shopping-images';
const toLatest=()=>{if(!chatScroll)return;
 const node=[...document.querySelectorAll('#transcript .message.user')].pop();
 if(node&&node.scrollIntoView)node.scrollIntoView({block:'start'});else chatScroll.scrollTop=0;};
if(chatScroll){

 toLatest();if(typeof window!=='undefined')window.addEventListener('load',toLatest);
}
function restoreImages(){
 try{const seen=JSON.parse(sessionStorage.getItem(IMAGES)||'{}');document.querySelectorAll('[data-image-for]').forEach(img=>{const src=seen[img.dataset.imageFor];if(typeof src==='string'&&src.startsWith('/assets/'))img.src=src;});}catch{}
}
restoreImages();
const status=document.getElementById('chat-status');

let shop=document.getElementById('shopping-state'),commerceStatus=document.getElementById('commerce-status'),recover=document.getElementById('recover-shopping');let commerceBusy=false;let chatBusy=false;let original;
try{const saved=JSON.parse(sessionStorage.getItem('shopping-request')||'null');if(saved?.csrf===shop?.dataset.csrf)original=saved.input;else sessionStorage.removeItem('shopping-request');}catch{}
function blockChanges(){document.querySelectorAll('.add-button,.commerce-form button').forEach(button=>button.disabled=true);document.querySelectorAll('.commerce-form input').forEach(input=>input.disabled=true);}
async function refreshPanel(checkout=false,canApply=()=>true){
 const response=await fetch('/shopping/panel',{headers:{accept:'application/json'}});
 if(!response.ok)throw new Error('cart unavailable');
 const panel=await response.json();
 if(!canApply())return;
 const template=document.createElement('template');
 template.innerHTML=panel.cartButton+panel.commerce;
 const next=template.content.querySelector('#shopping-state'),button=template.content.querySelector('#cart-button');
 if(!next||next.dataset.csrf!==shop.dataset.csrf||!button)throw new Error('shopping session changed');
 const top=shop.querySelector('.cart-scroll').scrollTop;
 const images=new Map([...document.querySelectorAll('[data-image-for]')].map(img=>[img.dataset.imageFor,img.getAttribute('src')]));
 next.querySelectorAll('[data-image-for]').forEach(img=>{const src=images.get(img.dataset.imageFor);if(src)img.src=src;});
 const active=shop.contains(document.activeElement)?document.activeElement:null;
 const field=active?.name;
 shop.replaceWith(next);shop=next;
 commerceStatus=shop.querySelector('#commerce-status');recover=shop.querySelector('#recover-shopping');
 cartButton.replaceChildren(...button.childNodes);
 cartButton.setAttribute('aria-label',button.getAttribute('aria-label'));
 document.getElementById('cart-notices').innerHTML=panel.notices;
 document.querySelectorAll('.add-button').forEach(add=>{
  const detail=add.closest('.product-detail');
  add.toggleAttribute('data-blocked',panel.disabled);
  add.disabled=panel.disabled||!detail.querySelector('.shop-row[aria-pressed=true]:enabled:not([data-shop-page])');
  add.textContent=tr('Add to cart','Thêm vào giỏ');
  detail.querySelector('.selection-status').textContent=detail.querySelector('.shop-row[aria-pressed=true]')?.dataset.note||'';
 });
 restoreImages();bindCart();
 if(!checkout)shop.querySelector('.cart-scroll').scrollTop=top;
 if(cartOpen()&&(active||checkout)){
  const target=!checkout&&field&&[...shop.querySelectorAll('input')].find(input=>input.name===field);
  (target||shop.querySelector('#cart-title')).focus({preventScroll:true});
 }
}
function panelFailed(){
 shop.setAttribute('data-blocked','');
 blockChanges();recover.hidden=true;
 document.querySelectorAll('.add-button').forEach(add=>add.setAttribute('data-blocked',''));
 commerceStatus.textContent=tr('Could not refresh the cart. Reload the page to check it before making changes.','Chưa tải được giỏ. Tải lại trang để kiểm tra trước khi thay đổi.');
 openCart();
}
if(original||recover?.dataset.key){blockChanges();recover.hidden=false;if(!commerceStatus.textContent)commerceStatus.textContent=tr('A prior request needs recovery before another change.','Kiểm tra thao tác trước khi thay đổi giỏ.');}
async function change(input,recovery=false){
 if(commerceBusy)return;commerceBusy=true;blockChanges();const adding=input.action==='add';
 commerceStatus.textContent=recovery?tr('Checking the previous request…','Đang kiểm tra thao tác trước…'):adding?tr('Adding to your cart…','Đang thêm vào giỏ…'):String(input.action).startsWith('checkout')?tr('Preparing your order…','Đang chuẩn bị đơn…'):tr('Updating your cart…','Đang lưu giỏ…');
 if(!recovery){original=input;try{sessionStorage.setItem('shopping-request',JSON.stringify({csrf:shop.dataset.csrf,input}));}catch{}}
 try{const response=await fetch(recovery?'/commerce/recover':'/commerce/action',{method:'POST',headers:{'content-type':'application/json','x-shopping-action':'json'},body:JSON.stringify({...input,csrf:shop.dataset.csrf})});const result=await response.json();
 commerceStatus.textContent=result.summary||tr('Request failed. Return to shop and review current state.','Yêu cầu gặp lỗi. Hãy kiểm tra lại giỏ.');
 if(result.state==='confirmed'||result.state==='rejected'){
  try{sessionStorage.removeItem('shopping-request');}catch{}original=null;
  try{await refreshPanel(String(input.action).startsWith('checkout')&&result.state==='confirmed');}
  catch{panelFailed();return;}
  if(adding&&!cartOpen()){
   showToast(result.state==='confirmed'?tr('Added to your cart','Đã thêm vào giỏ'):tr(result.summary,'Chưa thêm được hàng. Kiểm tra lại giỏ.'));
   document.querySelector('.cart-badge')?.classList.add('bump');
  }else if(result.state==='rejected'&&!commerceStatus.textContent)commerceStatus.textContent=tr(result.summary,'Thao tác không thành công. Kiểm tra lại giỏ.');
 }
 else{commerceStatus.textContent=(document.documentElement?.lang==='vi'?null:result.summary)||tr('Outcome pending. Recover the original request before another change.','Chưa rõ kết quả. Kiểm tra thao tác trước khi thay đổi giỏ.');recover.hidden=false;openCart();}
 }catch{commerceStatus.textContent=tr('Connection interrupted. Outcome pending. Recover the original request before another change.','Mất kết nối. Kiểm tra thao tác trước khi thay đổi giỏ.');recover.hidden=false;openCart();}
 finally{commerceBusy=false;recover.disabled=false;}
}
const DRAFT='shopping-draft';const FOCUS='shopping-focus';
let pollTimer,reads=0,checking=false;
function bindCart(){
recover?.addEventListener('click',()=>{if(original)change(original);else if(recover.dataset.key)change({key:recover.dataset.key},true);});
// Each shop of a multi-shop cart is checked out on its own: unsaved quantity edits only block the checkout of the shop they belong
// to (or every checkout when the voucher codes changed). Another shop's unsaved edits are kept as a draft.
// One shop's checkout on its own: the cart and the other shops' checkouts step aside until the shopper goes back.
try{const focus=JSON.parse(sessionStorage.getItem(FOCUS)||'null');
 const card=focus&&shop&&focus.csrf===shop.dataset.csrf?[...document.querySelectorAll('.checkout-card')].find(node=>node.dataset.seller===focus.seller&&node.dataset.status==='requires_escalation'):undefined;
 if(card){const bar=shop.querySelector('.focus-bar');card.classList.add('focused');shop.classList.add('focus-one');bar.hidden=false;bar.querySelector('.focus-note').textContent=tr('Checking out ','Chỉ đặt tại ')+(card.dataset.shop||tr('this shop','shop này'))+tr(' only. Open its page to confirm the order, or go back to the cart or the shop.','. Mở trang của shop để xác nhận, hoặc quay lại giỏ hay tiếp tục mua.');}
 else if(focus)sessionStorage.removeItem(FOCUS);}catch{}
document.querySelectorAll('.commerce-form').forEach(form=>{
 try{const draft=JSON.parse(sessionStorage.getItem(DRAFT)||'null');if(draft?.csrf===shop?.dataset.csrf&&draft.cart===form.dataset.id){sessionStorage.removeItem(DRAFT);
  for(const [variantId,value] of Object.entries(draft.quantities||{})){const input=form.querySelector('[name="quantity_'+CSS.escape(variantId)+'"]');if(input&&input.value!==String(value)){input.value=String(value);form.dataset.dirty='true';const group=input.closest('.shop-group');if(group)group.dataset.dirty='true';}}
  if(form.dataset.dirty)commerceStatus.textContent=tr('Your unsaved quantity changes are kept. Press Enter in a quantity to save them.','Số lượng mới chưa lưu. Nhấn Enter trong ô số lượng để lưu.');}}catch{}
 // Enter in a quantity or voucher field saves the cart; it never checks out (the first submit button of a multi-shop cart is a shop's checkout).
 form.addEventListener('keydown',event=>{if(event.key!=='Enter'||!event.target.matches?.('input'))return;event.preventDefault();const update=form.querySelector('[value=update]');if(update)form.requestSubmit(update);});
 // A changed quantity saves itself shortly after the last tap.
 let saving;const saveSoon=()=>{clearTimeout(saving);saving=setTimeout(()=>{const update=form.querySelector('[value=update]');if(form.isConnected&&update&&!commerceBusy&&!original)form.requestSubmit(update);},700);};
 form.addEventListener('change',event=>{if(event.target.matches?.('.line-qty'))saveSoon();});
 form.querySelectorAll('[data-step]').forEach(button=>button.addEventListener('click',()=>{const input=button.parentElement.querySelector('.line-qty');const next=Math.min(20,Math.max(1,Number(input.value)+Number(button.dataset.step)));if(next===Number(input.value))return;
  input.value=String(next);button.parentElement.querySelector('[data-step="-1"]').disabled=next<=1;button.parentElement.querySelector('[data-step="1"]').disabled=next>=20;input.dispatchEvent(new Event('input',{bubbles:true}));saveSoon();}));
 form.addEventListener('input',event=>{form.dataset.dirty='true';const group=event.target.closest?.('.shop-group');if(group)group.dataset.dirty='true';else if(event.target.name==='codes')form.dataset.codesDirty='true';});
 form.addEventListener('submit',event=>{event.preventDefault();clearTimeout(saving);if(commerceBusy||original||recover.dataset.key)return;const action=event.submitter?.value;if(!action||!form.reportValidity())return;
 const seller=action.startsWith('checkout:')?action.slice(9):undefined;
 const group=seller?[...form.querySelectorAll('.shop-group')].find(node=>node.dataset.seller===seller):undefined;
 if((action==='checkout'||action==='checkout_all')&&form.dataset.dirty){form.requestSubmit(form.querySelector('[value=update]'));commerceStatus.textContent=tr('Saving your changes first. Then press Check out again.','Đang lưu giỏ. Kiểm tra lại tổng rồi bấm Đặt hàng.');return;}
 if(seller&&(group?.dataset.dirty||form.dataset.codesDirty)){form.requestSubmit(form.querySelector('[value=update]'));commerceStatus.textContent=tr('Saving your changes first. Then press Check out again.','Đang lưu giỏ. Kiểm tra lại tổng rồi bấm Đặt hàng.');return;}
 // Emptying the cart takes a second press, because it cannot be undone.
 if(action==='cancel'&&form.dataset.kind==='cart'&&!event.submitter.dataset.sure){event.submitter.dataset.sure='true';event.submitter.textContent=tr('Press again to remove everything','Bấm lại để xóa tất cả');return;}
 // Checking out one shop shows that shop's checkout alone; checking out all shops lists every shop.
 try{if(seller)sessionStorage.setItem(FOCUS,JSON.stringify({csrf:shop.dataset.csrf,seller}));else if(action.startsWith('checkout'))sessionStorage.removeItem(FOCUS);}catch{}
 if(seller){const quantities={};form.querySelectorAll('.shop-group').forEach(node=>{if(node!==group&&node.dataset.dirty)node.querySelectorAll('[name^=quantity_]').forEach(input=>{quantities[input.name.slice(9)]=input.value;});});
  try{if(Object.keys(quantities).length)sessionStorage.setItem(DRAFT,JSON.stringify({csrf:shop.dataset.csrf,cart:form.dataset.id,quantities}));}catch{}}
 change({action:seller?'checkout':action,...(seller?{sellerId:seller}:{}),key:form.dataset.key,kind:form.dataset.kind,id:form.dataset.id,expectedRevision:Number(form.dataset.revision),items:[...form.querySelectorAll('[name^=quantity_]')].map(input=>({variantId:input.name.slice(9),quantity:Number(input.value)})),codes:form.querySelector('[name=codes]').value.split(',').map(code=>code.trim()).filter(Boolean)});
 });
 form.querySelectorAll('[data-remove]').forEach(button=>button.addEventListener('click',()=>{form.querySelector('[name="quantity_'+button.dataset.remove+'"]').value='0';form.requestSubmit(form.querySelector('[value=update]'));}));
 form.querySelectorAll('[data-shop-voucher]').forEach(button=>button.addEventListener('click',()=>{
  const input=form.querySelector('[name=codes]'),code=button.dataset.shopVoucher;
  const codes=new Set(input.value.split(',').map(s=>s.trim().toUpperCase()).filter(Boolean));
  if(codes.has(code))codes.delete(code);else codes.add(code);
  input.value=[...codes].join(',');form.requestSubmit(form.querySelector('[value=update]'));
 }));
 form.querySelector('[data-clear-vouchers]')?.addEventListener('click',()=>{form.querySelector('[name=codes]').value='';form.requestSubmit(form.querySelector('[value=update]'));});
});
 reads=0;
 if(waitingCards().length){
  if(pollTimer===undefined)pollTimer=setInterval(check,4000);
 }else if(pollTimer!==undefined){clearInterval(pollTimer);pollTimer=undefined;}
}
function unfocus(){if(!shop)return;shop.classList.remove('focus-one');document.querySelectorAll('.checkout-card.focused').forEach(node=>node.classList.remove('focused'));const bar=shop.querySelector('.focus-bar');if(bar)bar.hidden=true;try{sessionStorage.removeItem(FOCUS);}catch{}}
// Poll while a retailer confirmation is outstanding or an order paid on delivery goes on. Discard reads superseded by a cart change.
const waitingCards=()=>[...document.querySelectorAll('.checkout-card')].filter(card=>/^(requires_escalation|completed:(${openStages.join('|')}))$/.test(card.dataset.status));
const quiet=manual=>!commerceBusy&&!original&&!recover?.dataset.key&&(manual||!document.getElementById('prompt')?.value.trim())&&!chatBusy&&!document.querySelector('.commerce-form[data-dirty]');
async function check(manual=false){
 if(checking||document.hidden||!waitingCards().length||(!manual&&reads>=225)||!quiet(manual))return;
 checking=true;reads++;
 const current=shop,canApply=()=>current===shop&&quiet(manual);
 try{
  const response=await fetch('/shopping/status',{headers:{accept:'application/json'}});if(!response.ok)return;
  const known=Object.fromEntries(((await response.json()).checkouts||[]).map(entry=>[entry.id,entry.status]));
  const changed=[...document.querySelectorAll('.checkout-card')].some(card=>known[card.dataset.id]&&known[card.dataset.id]!==card.dataset.status);
  if(changed&&canApply())await refreshPanel(false,canApply);
 }catch{}finally{checking=false;}
}
bindCart();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)check();});
// Select only an actual offer. Keep the other option and seller when possible.
function chooseOffer(panel,button){
 const rows=[...panel.querySelectorAll('.shop-row')];
 let selected=button;
 if(button.dataset.axis){
  if(button.getAttribute('aria-pressed')==='true')return;
  const axis=button.dataset.axis,other=axis==='size'?'color':'size';
  const current=rows.find(row=>row.getAttribute('aria-pressed')==='true');
  const matches=rows.filter(row=>row.dataset[axis]===button.dataset.value);
  const score=row=>(row.disabled?0:4)+(current?.dataset[other]===row.dataset[other]?2:0)+(current?.dataset.seller===row.dataset.seller?1:0);
  selected=matches.sort((a,b)=>score(b)-score(a))[0];
 }
 if(!selected)return;
 const offer=selected.dataset;
 panel.querySelectorAll('[data-axis]').forEach(choice=>choice.setAttribute('aria-pressed',String(choice.dataset.value===offer[choice.dataset.axis])));
 rows.forEach(row=>{
  row.hidden=row.dataset.size!==offer.size||row.dataset.color!==offer.color;
  row.setAttribute('aria-pressed',String(row===selected));
 });
 const image=panel.querySelector('.detail-image');
 if(image.getAttribute('src')!==offer.image){delete image.dataset.fallback;image.src=offer.image;}
 image.alt=offer.alt;
 panel.querySelector('.detail-price').textContent=selected.querySelector('.shop-price').textContent;
 panel.querySelector('.stock-label').textContent=offer.stock;
 const add=panel.querySelector('.add-button');
 add.dataset.variant=offer.variant;
 add.dataset.title=offer.title;
 // A shop that sells on its own website: the link to that exact product replaces the cart.
 const away=offer.shopPage!==undefined,link=panel.querySelector('.shop-link');
 add.disabled=away||selected.disabled||add.hasAttribute('data-blocked')||commerceBusy||!!original||!!recover?.dataset.key;
 add.hidden=away;panel.querySelector('.quantity').hidden=away;
 link.hidden=!offer.shopPage;
 if(offer.shopPage)link.href=offer.shopPage;else link.removeAttribute('href');
 panel.querySelector('.selection-status').textContent=offer.note||'';
}
function fallback(img){if(img instanceof HTMLImageElement&&!img.dataset.fallback){img.dataset.fallback='true';img.src='/assets/product-placeholder.svg';}}
document.addEventListener('error',event=>fallback(event.target),true);
document.querySelectorAll('img').forEach(img=>{if(img.complete&&img.naturalWidth===0)fallback(img);});
document.addEventListener('focusin',event=>{
 if(event.target.matches('.product-rail .product-card'))requestAnimationFrame(()=>{if(document.activeElement===event.target)event.target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});});
});

document.addEventListener('click',event=>{
 // A click on the dialog's backdrop (the dialog element itself, outside its content) closes the shop policies.
 if(policyDialog&&event.target===policyDialog&&policyDialog.open){closePolicies();return;}
 // A click outside the category picker closes it (its own buttons are handled by the picker).
 if(categoryPopup&&!categoryPopup.hidden&&!event.target.closest?.('.category-tools'))toggleCategories(false);
 if(event.target.matches?.('dialog.product-detail')){event.target.close();return;}
 if(event.target.closest?.('[data-cart-close]')){closeCart();return;}
 if(event.target.closest?.('[data-check-status]')){event.preventDefault();check(true);return;}
 const button=event.target.closest('button');if(!button)return;
 if(button.hasAttribute('data-cart-open')){openCart();return;}
 if(button.hasAttribute('data-suggestion')){const prompt=document.getElementById('prompt');if(prompt&&composer&&!chatBusy){prompt.value=button.textContent;composer.requestSubmit();}return;}
 if(button.hasAttribute('data-policies')){openPolicies(button);return;}
 if(button.hasAttribute('data-policy-close')){closePolicies();return;}
 if(button.dataset.open){
  const panel=document.getElementById(button.dataset.open);
  panel.showModal();
  return;
 }
 if(button.hasAttribute('data-back')){button.closest('dialog').close();return;}
 if(button.dataset.axis||button.classList.contains('shop-row')){
  chooseOffer(button.closest('.product-detail'),button);return;
 }
 if(button.dataset.adjust){
  const input=button.parentElement.querySelector('input');
  if(button.dataset.adjust==='1')input.stepUp();else input.stepDown();
  return;
 }
 if(button.hasAttribute('data-focus-cart')){unfocus();document.getElementById('cart-remaining')?.scrollIntoView({block:'start'});}
 if(button.hasAttribute('data-focus-shop')){unfocus();closeCart();document.getElementById('shop-block')?.scrollIntoView({block:'start'});}
 if(button.classList.contains('add-button')&&button.dataset.variant&&!button.disabled&&!commerceBusy&&!original&&!recover.dataset.key){const panel=button.closest('.product-detail');const qty=panel?.querySelector('[name=quantity]');const note=panel?.querySelector('.selection-status');
 if(qty&&!qty.checkValidity()){qty.focus();note.textContent=tr('Choose a quantity from 1 to 20.','Chọn số lượng từ 1 đến 20.');return;}
 const selection={variantId:button.dataset.variant,quantity:qty?Number(qty.value):1};document.dispatchEvent(new CustomEvent('shopping:selection',{detail:selection}));if(note)note.textContent=tr('Adding ','Đang thêm ')+selection.quantity+' × '+button.dataset.title+tr(' to the cart…',' vào giỏ…');button.textContent=tr('Adding…','Đang thêm…');
 try{const picture=panel?.querySelector('.detail-image');const seen=JSON.parse(sessionStorage.getItem(IMAGES)||'{}');if(picture){seen[selection.variantId]=picture.getAttribute('src');sessionStorage.setItem(IMAGES,JSON.stringify(seen));}}catch{}
 panel?.close();
 if(!cartOpen())showToast(tr('Adding to your cart…','Đang thêm vào giỏ…'));
 const key=button.dataset.key;button.dataset.key=crypto.randomUUID();
 change({action:'add',key,items:[selection],...(shop.dataset.revision?{expectedRevision:Number(shop.dataset.revision)}:{})});}
});
const chatHeaders={'content-type':'application/json','x-chat-view':'html'};
const newChat=document.querySelector?.('.new-chat');
function displayConversation({conversationId,view}){
 if(!view||!conversationId)throw new Error('missing conversation');
 const current=composer.dataset.conversation;
 if(current!==conversationId){
  const url='/?c='+encodeURIComponent(conversationId);
  if(current)history.pushState(null,'',url);else history.replaceState(null,'',url);
  composer.dataset.conversation=conversationId;
 }
 const failed=current===conversationId?[...document.querySelectorAll('.send-failure')].map(node=>node.closest('.message')):[];
 document.getElementById('conversation-view').innerHTML=view.content;
 if(failed.length)document.getElementById('transcript').prepend(...failed);
 document.querySelector('#sidebar nav').innerHTML=view.navigation;
 document.getElementById('content').classList.toggle('empty',view.empty);
 composer.querySelector('.suggestions')?.remove();
 if(view.examples)status.insertAdjacentHTML('afterend',view.examples);
 if(shop.hasAttribute('data-blocked')||original||recover.dataset.key||commerceBusy){
  document.querySelectorAll('.add-button').forEach(add=>{add.disabled=true;add.setAttribute('data-blocked','');});
 }
 plainStatus('');showFilterMiss();toLatest();
}
if(newChat){
 window.addEventListener('popstate',()=>{
  if((new URL(location.href).searchParams.get('c')||undefined)!==composer.dataset.conversation)location.reload();
 });
 newChat.addEventListener('submit',async event=>{
  event.preventDefault();
  if(chatBusy||commerceBusy){plainStatus(tr('Please wait for the current request.','Vui lòng đợi thao tác hiện tại hoàn tất.'));return;}
  chatBusy=true;
  const button=newChat.querySelector('button'),prompt=document.getElementById('prompt');
  button.disabled=true;
  const draft=prompt.value;
  try{
   const response=await fetch('/conversations',{method:'POST',headers:chatHeaders,body:JSON.stringify({csrf:newChat.querySelector('[name=csrf]').value})});
   if(!response.ok)throw new Error();
   displayConversation(await response.json());
   clearCategories();
   if(prompt.value===draft)prompt.value='';
   if(categoryPopup&&!categoryPopup.hidden)toggleCategories(false);
   if(compactSidebar?.matches)sidebarBox.open=false;
   prompt.focus({preventScroll:true});
   const current=shop;
   if(!original&&!recover.dataset.key&&!document.querySelector('.commerce-form[data-dirty]')&&document.querySelector('.checkout-card,.cart-note')){
    refreshPanel(false,()=>current===shop&&!commerceBusy&&!original&&!document.querySelector('.commerce-form[data-dirty]')).catch(()=>{});
   }
  }catch{plainStatus(tr('Could not start a chat. Try again.','Chưa mở được cuộc trò chuyện. Vui lòng thử lại.'));}
  finally{chatBusy=false;button.disabled=false;}
 });
}
// The status line while a request runs: the words pulse and a small bar travels, so the page is visibly alive. Plain text again
// as soon as there is something to say, and the message itself is what a screen reader announces.
function busyStatus(text){
 if(!status)return;status.textContent='';status.className='working';
 const label=document.createElement('span');label.className='pulse';label.textContent=text+'\\u2026';
 status.append(label);
}
function plainStatus(text){if(!status)return;status.className='';status.textContent=text;}
function showTyping(text){
 const transcript=document.getElementById('transcript'),typing=document.getElementById('typing-indicator');
 if(!transcript)return()=>{};let added;
 if(text){const article=document.createElement('article');article.className='message user';
  const speaker=document.createElement('span');speaker.className='speaker';speaker.textContent=tr('You','Bạn');
  const body=document.createElement('div');body.className='message-body';const line=document.createElement('p');line.textContent=text;body.append(line);
  article.append(speaker,body);transcript.append(article);added=article;}
 if(typing){transcript.append(typing);typing.hidden=false;}
 const last=added||typing;if(last&&last.scrollIntoView)last.scrollIntoView({block:'start'});
 return error=>{
  if(typing)typing.hidden=true;
  if(!error||!added)return;
  const failure=document.createElement('div');failure.className='send-failure';failure.setAttribute('role','alert');
  const retry=document.createElement('button');retry.type='button';retry.className='link';retry.textContent=tr('Retry','Gửi lại');
  retry.addEventListener('click',()=>{
   if(chatBusy)return;
   added.remove();sendMessage(text);
  });
  failure.append(error,' ',retry);added.querySelector('.message-body').append(failure);
 };
}
// The page follows the language the shopper writes in. The reply already comes back in it; the rest of the page needs a reload.
${writtenLanguageSource}
let written=null;
function followLanguage(text){
 const language=writtenLanguage(text);if(!language)return;written=language;
 document.cookie='${languageCookie}='+language+'; Path=/; Secure; SameSite=Lax; Max-Age=31536000';
}
// A new message is a new search over the whole shop, so the category filter of the last one is dropped first.
async function sendMessage(sent){
 if(chosenCategories().length)clearCategories();
 followLanguage(sent);
 const send=composer.querySelector('.send-button');
 document.getElementById('content').classList.remove('empty');
 send.disabled=true;chatBusy=true;busyStatus(tr('Working on your message','Đang xử lý tin nhắn'));
 const finish=showTyping(sent);
 try{
  const response=await fetch('/chat',{method:'POST',headers:chatHeaders,body:JSON.stringify({prompt:sent,csrf:composer.querySelector('[name=csrf]').value,...(composer.dataset.conversation?{conversationId:composer.dataset.conversation}:{})})});
  const saved=await response.json().catch(()=>({}));
  if(response.ok){
   displayConversation(saved);
   if(written&&document.documentElement&&document.documentElement.lang!==written&&!composer.querySelector('[name=prompt]').value)location.reload();
   return;
  }
  plainStatus('');
  finish(response.status===409?tr('A reply is still in progress.','Đang chờ phản hồi trước.'):
   response.status===401||response.status===403||response.status===404?tr('Session expired. Start a new chat.','Phiên đã hết hạn. Hãy mở cuộc trò chuyện mới.'):
   tr(saved.error||'Could not send this message.','Chưa nhận được phản hồi.'));
 }catch{plainStatus('');finish(tr('Connection interrupted.','Kết nối bị gián đoạn.'));}
 finally{send.disabled=false;chatBusy=false;}
}
if(composer)composer.addEventListener('submit',event=>{
 event.preventDefault();
 if(chatBusy){plainStatus(tr('Wait for the current reply before sending.','Đợi phản hồi trước khi gửi tiếp.'));return;}
 const prompt=composer.querySelector('[name=prompt]');
 if(composer.querySelector('.send-button').disabled||!prompt.reportValidity())return;
 const sent=prompt.value.trim();if(!sent)return;
 prompt.value='';sendMessage(sent);
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!policyDialog?.open&&cartOpen())closeCart();});
document.getElementById('prompt')?.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&event.keyCode!==229){event.preventDefault();if(!event.repeat)composer.requestSubmit();}});
// Category picker: the chosen categories live in sessionStorage (per guest, keyed by the csrf) so they survive the reload that shows
// the results. A chat message drops them. Apply browses the categories at once; Clear drops the filter.
const CATEGORIES='shopping-categories';const categoryButton=document.getElementById('category-button'),categoryPopup=document.getElementById('category-popup'),categoryChips=document.getElementById('category-chips');
const categoryBoxes=()=>categoryPopup?[...categoryPopup.querySelectorAll('input[name=category]')]:[];
function chosenCategories(){try{const saved=JSON.parse(sessionStorage.getItem(CATEGORIES)||'null');if(saved&&saved.csrf===composer?.querySelector('[name=csrf]')?.value&&Array.isArray(saved.categories))return saved.categories.filter(value=>typeof value==='string').slice(0,6);}catch{}return [];}
function saveCategories(values){try{if(values.length)sessionStorage.setItem(CATEGORIES,JSON.stringify({csrf:composer.querySelector('[name=csrf]').value,categories:values}));else sessionStorage.removeItem(CATEGORIES);}catch{}}
function clearCategories(){
 saveCategories([]);
 categoryBoxes().forEach(box=>{box.checked=false;});
 if(categoryPopup)categoryPopup.querySelector('.category-status').textContent='';
 showCategories();showFilterMiss();
}
function showCategories(){if(!categoryChips)return;const values=chosenCategories();categoryChips.textContent='';if(!values.length)return;
 const labels=values.map(value=>{const box=categoryBoxes().find(input=>input.value===value);return box?box.parentElement.textContent.trim():value;});
 categoryChips.append(tr('Only: ','Đang lọc · ')+labels.join(', '));const clear=document.createElement('button');clear.type='button';clear.textContent='\\u00d7';clear.setAttribute('aria-label',tr('Clear category filter','Bỏ lọc danh mục'));clear.dataset.categoryClear='';categoryChips.append(clear);
 categoryBoxes().forEach(box=>{box.checked=values.includes(box.value);});}
function toggleCategories(open){if(!categoryPopup||!categoryButton)return;categoryPopup.hidden=!open;categoryButton.setAttribute('aria-expanded',String(open));if(open){categoryBoxes().forEach(box=>{box.checked=chosenCategories().includes(box.value);});(categoryBoxes()[0]||categoryButton).focus();}else categoryButton.focus();}
async function applyCategories(){
 const values=categoryBoxes().filter(box=>box.checked).map(box=>box.value);const note=categoryPopup.querySelector('.category-status');
 if(!values.length){note.textContent=tr('Choose at least one category, or Clear to show everything.','Chọn ít nhất một danh mục hoặc bỏ lọc.');return;}
 if(chatBusy||commerceBusy)return;saveCategories(values);showCategories();note.textContent=tr('Loading ','Đang tải ')+values.length+(values.length===1?tr(' category',' danh mục'):tr(' categories',' danh mục'))+'\\u2026';chatBusy=true;
 const hideTyping=showTyping('');
 try{const response=await fetch('/catalog/browse',{method:'POST',headers:chatHeaders,body:JSON.stringify({categories:values,csrf:composer.querySelector('[name=csrf]').value,...(composer.dataset.conversation?{conversationId:composer.dataset.conversation}:{})})});
  if(response.ok){displayConversation(await response.json());note.textContent='';toggleCategories(false);return;}
  const value=await response.json().catch(()=>({}));hideTyping();note.textContent=(document.documentElement?.lang==='vi'?null:value.error)||tr('The catalog could not be read right now.','Chưa tải được danh mục. Bấm Áp dụng để thử lại.');}
 catch{hideTyping();note.textContent=tr('Connection interrupted. Try again.','Mất kết nối. Vui lòng thử lại.');}finally{chatBusy=false;}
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
 note.append(tr('Nothing matched in ','Không có kết quả trong ')+labels.join(' and ')+tr('. The shop may carry it under another kind.','. Hãy thử danh mục khác.'));
 const clear=document.createElement('button');clear.type='button';clear.className='link';clear.textContent=tr('Search all categories','Tìm trong mọi danh mục');
 clear.addEventListener('click',()=>{clearCategories();if(document.getElementById("browse-only"))toggleCategories(true);else if(composer)composer.requestSubmit();});
 note.append(' ');note.append(clear);
 block.insertBefore(note,list);
}
showFilterMiss();
if(document.getElementById('browse-only')&&document.getElementById('shop-block')?.hidden&&!original&&!recover?.dataset.key)toggleCategories(true);
categoryButton?.addEventListener('click',()=>toggleCategories(categoryPopup.hidden));
categoryPopup?.addEventListener('click',event=>{const button=event.target.closest?.('button');if(!button)return;
 if(button.hasAttribute('data-category-apply'))applyCategories();
 else if(button.hasAttribute('data-category-clear')){clearCategories();toggleCategories(false);}});
categoryChips?.addEventListener('click',event=>{if(event.target.closest?.('[data-category-clear]')){clearCategories();}});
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
