import {buyerLocale} from '../../packages/contracts/buyer-locale.ts';
import Fastify, { type FastifyRequest } from 'fastify';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { z, ZodError } from 'zod';
import { guestClientSession, requireGuestClientSession, registerGuestClient } from './guest.ts';
import { catalogCall, platformProfile, type ClientTransport } from './ucp.ts';
import { defaultMapping } from '../../packages/contracts/catalog.ts';
import { CommerceJournal } from './journal.ts';
import { clientSession, registerClientLogin, requireClientSession, type ClientSession, type LoginConfig } from './auth.ts';
import { bootstrapGuest, readCommerce, redactExchange, responseRevision } from './commerce.ts';
import { checkoutStatuses, loadShoppingState, performShoppingAction, recoverShoppingAction, savedState, shoppingActionSchema, shoppingContext, type ShoppingOutcome } from './shopping-controller.ts';
import { gemini, type Content, type ModelReply } from './agent.ts';
import { registerShoppingChat } from './chat.ts';
import { endedConversationPage, htmlTag, renderCartPanel, renderShoppingPage, shoppingScript, themeOf } from './shopping-view.ts';
import { fieldNotesScript } from '../../packages/contracts/field-notes.ts';
import { productArt } from '../../packages/contracts/product-art.ts';
import { photoKeyPattern, productPhotos } from '../../packages/contracts/product-photos.ts';
import { readProductPhoto } from '../../packages/contracts/product-photo-file.ts';
import { guestIdleMinutes } from '../../packages/contracts/guest-session.ts';

export async function demoClient(options: { origin: string; businessProfileUrl: string; guestShopping?: boolean; remote?: ClientTransport; login?: Omit<LoginConfig, 'origin'>; journalPath?: string;
  model?: (contents: Content[], forced: boolean) => Promise<ModelReply> }) {
if (new URL(options.origin).protocol !== 'https:' || new URL(options.businessProfileUrl).protocol !== 'https:') throw new Error('Demo client HTTPS origins are required');
const origin = new URL(options.origin).origin;
const config = { businessProfileUrl: options.businessProfileUrl, platformProfileUrl: `${origin}/.well-known/ucp`, ...options.remote };
const commerce = Boolean(options.guestShopping || options.login);
const getSession = options.guestShopping ? guestClientSession : clientSession;
const requireSession = options.guestShopping ? requireGuestClientSession : requireClientSession;
const journal = commerce ? new CommerceJournal(options.journalPath ?? path.resolve('.cache/ucp-client/journal.sqlite')) : undefined;
journal?.db.exec('DELETE FROM sessions; DELETE FROM logins;');
const app = Fastify({ logger: false, trustProxy: false, bodyLimit: 16384 });
buyerLocale(app);
const productPlaceholder = await readFile(new URL('./product-placeholder.svg', import.meta.url));
const chatAvailable = Boolean(options.model || (process.env.GEMINI_API_KEY && process.env.GEMINI_MODEL));
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const pending = (owner: string) => Boolean(journal?.db.prepare('SELECT 1 FROM requests WHERE owner=? AND response IS NULL').get(owner));
const accountBar = (request: FastifyRequest) => {
  const session = journal ? getSession(journal, request) : undefined;
  if (!commerce) return '';
  if (options.guestShopping) return '<p>Guest shopping · <a href="/shopping">Cart, checkout and recovery</a></p>' + (session && pending(session.owner) ? '<p role="status">Recover your pending request before another change.</p>' : '');
  return session ? '<p>Signed in as ' + escape(session.account) + ' · <a href="/shopping">Cart, checkout and recovery</a></p><form method="post" action="/logout"><input type="hidden" name="csrf" value="' + escape(session.csrf) + '"><button>Sign out</button></form>' + (pending(session.owner) ? '<p role="status">A request is pending. <a href="/shopping">Recover the original request</a> before making another change.</p>' : '') : '<p>Not signed in · <a href="/login">Sign in to shop</a></p>';
};
const page = (title: string, content: string, request: FastifyRequest) => {
  const session = journal ? getSession(journal, request) : undefined;
  if (session && pending(session.owner)) content = content.replace(/(<form method="post" action="\/commerce\/action">)([\s\S]*?)(<\/form>)/g,
    '$1<fieldset disabled aria-label="Shopping changes disabled while a request is pending">$2</fieldset>$3');
  return `<!doctype html>${htmlTag(themeOf(request.headers.cookie))}<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)} · ShowMeOut UCP demo</title><script src="/assets/fields.js" defer></script><style>:root{color-scheme:light dark}:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}body{font:16px system-ui;max-width:850px;margin:2rem auto;padding:0 1rem;line-height:1.5}a{color:light-dark(#0758a8,#8fc1ff)}:focus-visible{outline:3px solid light-dark(#0758a8,#8fc1ff);outline-offset:3px}form{margin:1rem 0}input,button{font:inherit;padding:.5rem}input{max-width:100%}fieldset:disabled{opacity:.6}article,details{border:1px solid #bbb;border-radius:.5rem;padding:1rem;margin:1rem 0}article img{float:right;width:7rem;height:7rem;margin-left:1rem}table{border-collapse:collapse}th,td{border:1px solid #bbb;padding:.35rem;text-align:left}pre{white-space:pre-wrap;overflow-wrap:anywhere}small{color:light-dark(#555,#b3b3b3)}</style></head><body><a href="#content">Skip to content</a><h1>ShowMeOut · UCP demo</h1><p><small>Synthetic retailer · independent UCP HTTP client · public catalog</small></p>${accountBar(request)}<main id="content" tabindex="-1">${content}</main></body></html>`;
};
const inspector = (call: Awaited<ReturnType<typeof catalogCall>>) => `<details><summary>UCP protocol exchange</summary><p>Negotiated capabilities: ${escape(call.negotiated.join(', '))}</p><pre>${escape(JSON.stringify({ businessProfile: call.profile, exchange: call.trace, platformProfile: platformProfile() }, null, 2))}</pre></details>`;
const mappingPreview = `<details><summary>v1 mapping reference</summary><table><thead><tr><th>Canonical field</th><th>Retailer field</th></tr></thead><tbody>${Object.entries(defaultMapping.fields).map(([target, source]) => `<tr><td>${escape(target)}</td><td>${escape(source)}</td></tr>`).join('')}</tbody></table><p><small>Fixed retailer-rest-v1 mapping · VND whole amounts · version ${defaultMapping.version}</small></p></details>`;

app.addHook('onRequest', async (request, reply) => {
  if (request.headers.host !== new URL(origin).host || (request.headers.origin && request.headers.origin !== origin)) return reply.code(403).send('Origin denied');
  reply.header('cache-control', 'no-store').header('x-content-type-options', 'nosniff')
    .header('referrer-policy', 'same-origin')
    .header('content-security-policy', "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
});
if (journal && options.guestShopping) {
  registerGuestClient(app, journal);
  // Pages that do not read the cart (search, product) still count as activity: replaying the guest bootstrap keeps the API's
  // guest session (and cart) alive as long as this guest is (at most one touch per guest a minute, best effort).
  const touched = new Map<string, number>();
  app.addHook('preHandler', async request => {
    if (request.method !== 'GET' || !/^\/(search|product\/)/.test(request.url)) return;
    const session = guestClientSession(journal, request);
    if (!session || Date.now() - (touched.get(session.owner) ?? 0) < 60000) return;
    if (touched.size >= 2000) touched.clear();
    touched.set(session.owner, Date.now());
    await bootstrapGuest(config, session.accessToken).catch(() => undefined);
  });
}
app.get('/.well-known/ucp', async () => platformProfile(commerce));
app.get('/assets/product-placeholder.svg', async (_request, reply) => reply.type('image/svg+xml').send(productPlaceholder));
app.get('/assets/fields.js', async (_request, reply) => reply.type('text/javascript').send(fieldNotesScript));
app.get('/assets/shopping.js', async (_request, reply) => reply.type('text/javascript').send(shoppingScript + fieldNotesScript));
// The photographs this repo ships, served from this client's own origin so the page needs no remote image (its CSP is img-src 'self').
app.get('/assets/photos/:file', async (request, reply) => {
  const parsed = z.object({ file: z.string().max(84).endsWith('.jpg') }).strict().safeParse(request.params);
  const key = parsed.success ? parsed.data.file.slice(0, -4) : '';
  if (!photoKeyPattern.test(key) || !productPhotos.has(key)) return reply.code(404).send({ error: 'not_found' });
  return reply.type('image/jpeg').header('cache-control', 'public, max-age=3600').send(await readProductPhoto(key));
});
app.get('/assets/product-art.svg', async (request, reply) => {
  const input = z.object({ category: z.enum(['tops','bottoms','dresses','socks','shoes','accessories']), color: z.string().max(40).optional() }).strict().parse(request.query);
  return reply.type('image/svg+xml').send(productArt(input));
});
if (journal && options.guestShopping) registerShoppingChat(app, journal, config, options.model ?? gemini, chatAvailable,
  async session => shoppingContext(await loadShoppingState(journal, config, session)));
app.get('/', async (request, reply) => {
  const cart = z.string().uuid().optional().parse((request.query as { cart?: string }).cart);
  if (options.guestShopping && journal && !cart) {
    const session = guestClientSession(journal, request);
    const requested = z.string().uuid().optional().parse((request.query as { c?: string }).c);
    // A chat link from an ended guest (idle too long, or the browser was closed) belongs to nobody now: explain it and start over.
    if (session && requested && !journal.ownsConversation(session.owner, requested)) return reply.code(404).type('text/html').send(endedConversationPage(themeOf(request.headers.cookie)));
    // Reopening a saved conversation only reads the journal; the cart panel is the current shopping state, as on any page load.
    const state = session ? await loadShoppingState(journal, config, session) : undefined;
    const selected = session ? requested ?? journal.latestConversation(session.owner) : undefined;
    return reply.type('text/html').send(renderShoppingPage(session ? journal.chat(session.owner, selected) : [], session?.csrf, Boolean(session && pending(session.owner)), chatAvailable, state,
      { conversations: session ? journal.conversations(session.owner) : [], ...(selected ? { selected } : {}) }, themeOf(request.headers.cookie)));
  }
  return reply.type('text/html').send(page('Search', `<p>${commerce ? '' : 'Commerce disabled: enable the synthetic commerce demo to shop.'}</p>${cart ? '<p>Choose a product to add to your cart.</p>' : ''}<form action="/search" method="get">${cart ? `<input type="hidden" name="cart" value="${cart}">` : ''}<label for="q">Search products</label><br><input id="q" name="q" required maxlength="200" placeholder="blue tee"><button>Search</button></form>${mappingPreview}`, request));
});
app.get('/search', async (request, reply) => {
  const query = String((request.query as { q?: string }).q ?? '').trim();
  const cart = z.string().uuid().optional().parse((request.query as { cart?: string }).cart);
  if (!query || query.length > 200) return reply.code(400).send('Invalid query');
  const call = await catalogCall(config, 'search', { query });
  const products = call.result.products as { title: string; variants: { id: string; title: string; price: { amount: number; currency: string }; availability?: { status?: string } }[] }[];
  const cards = products.map(product => `<article><img src="/assets/product-placeholder.svg" alt="${escape(product.title)}"><h2>${escape(product.title)}</h2>${product.variants.map(variant => `<p><a href="/product/${encodeURIComponent(variant.id)}${cart ? `?cart=${cart}` : ''}">${escape(variant.title)}</a> · ${escape(variant.price.amount.toLocaleString('vi-VN'))} ${escape(variant.price.currency)} · ${escape(variant.availability?.status)}</p>`).join('')}</article>`).join('');
  return reply.type('text/html').send(page('Search results', `<p><a href="/">New search</a></p><h2>Results for ${escape(query)}</h2>${cards || '<p>No products found.</p>'}${inspector(call)}`, request));
});
app.get('/product/:id', async (request, reply) => {
  const productId = String((request.params as { id: string }).id);
  if (productId.length > 120) return reply.code(400).send('Invalid product ID');
  const call = await catalogCall(config, 'product', { id: productId });
  const product = call.result.product as { title: string; variants: { id: string; title: string; sku?: string; price: { amount: number; currency: string }; availability?: { status?: string } }[] };
  const session = journal ? getSession(journal, request) : undefined;
  const cart = z.string().uuid().optional().parse((request.query as { cart?: string }).cart);
  const response = cart && session ? await readCommerce(config, session.accessToken, 'cart', cart) : undefined;
  const current = response?.body as any;
  return reply.type('text/html').send(page(product.title, `<p><a href="/">New search</a> · <a href="/shopping">Shopping</a></p><h2>${escape(product.title)}</h2>${product.variants.map(variant => `<article><img src="/assets/product-placeholder.svg" alt="${escape(variant.title)}"><h3>${escape(variant.title)}</h3><p>Retailer SKU: ${escape(variant.sku)}</p><p>${escape(variant.price.amount.toLocaleString('vi-VN'))} ${escape(variant.price.currency)} · ${escape(variant.availability?.status)}</p>${session ? `<form method="post" action="/commerce/action"><input type="hidden" name="csrf" value="${escape(session.csrf)}"><input type="hidden" name="key" value="${randomUUID()}"><input type="hidden" name="action" value="${cart ? 'update' : 'create'}">${cart ? `<input type="hidden" name="expectedRevision" value="${responseRevision(response ?? {}) ?? ''}"><input type="hidden" name="id" value="${cart}"><input type="hidden" name="kind" value="cart">${(current.line_items as any[]).filter(line => line.item.id !== variant.id).map(line => `<input type="hidden" name="quantity_${escape(line.item.id)}" value="${line.quantity}">`).join('')}` : ''}<label>${cart ? 'Total quantity in cart' : 'Quantity'} <input type="number" name="quantity_${escape(variant.id)}" value="${Math.min(20, (current?.line_items.find((line: any) => line.item.id === variant.id)?.quantity ?? 0) + 1)}" min="1" max="20" required></label><button>${cart ? 'Add to cart' : 'Create cart'}</button></form>` : commerce ? '<a href="/login">Sign in to create a cart</a>' : ''}</article>`).join('')}${inspector(call)}`, request));
});
const commerceInspector = (value: unknown) => `<details><summary>UCP exchange (credentials redacted)</summary><pre>${escape(JSON.stringify(redactExchange(value), null, 2))}</pre></details>`;
if (journal) {
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))));
  if (options.login && !options.guestShopping) registerClientLogin(app, journal, { ...options.login, origin });
  app.addHook('onClose', async () => journal.close());
  if (options.guestShopping) app.get('/shopping/panel', async (request, reply) => {
    const session = requireSession(journal, request);
    const state = await loadShoppingState(journal, config, session);
    return reply.send(renderCartPanel(session.csrf, Boolean(pending(session.owner)), state));
  });
  // Polled by the cart panel while a checkout waits for confirmation on the retailer page; read-only, no state is saved.
  if (options.guestShopping) app.get('/shopping/status', async (request, reply) => {
    z.object({}).strict().parse(request.query ?? {});
    const session = requireSession(journal, request);
    return reply.header('cache-control', 'no-store').send({ checkouts: await checkoutStatuses(journal, config, session) });
  });
  app.get('/shopping', async (request, reply) => {
    const session = requireSession(journal, request);
    const entries = journal.recent(session.owner);
    const rows = entries.map(entry => {
      const kind = entry.path.startsWith('/carts') ? 'cart' : 'checkout';
      const resource = entry.response?.body;
      return `<article><p>${escape(entry.method)} ${escape(entry.path)} · ${entry.response ? `HTTP ${entry.response.status}` : 'Pending — recover the original request before another change'}</p>${resource?.id ? `<a href="/shopping/${kind}/${encodeURIComponent(resource.id)}">Read current ${kind}</a>` : ''}${!entry.response ? `<form method="post" action="/commerce/recover"><input type="hidden" name="csrf" value="${escape(session.csrf)}"><input type="hidden" name="key" value="${entry.key}"><button>Recover original request</button></form>` : ''}${commerceInspector(entry)}</article>`;
    }).join('');
    return reply.type('text/html').send(page('Shopping', `<p><a href="/">Search products</a></p><p>Retailer-confirmed synthetic shopping. No payment is collected or processed.</p>${rows || '<p>No requests yet. Search a product and create a cart.</p>'}`, request));
  });
  app.get('/shopping/:kind/:id', async (request, reply) => {
    const { kind, id } = z.object({ kind: z.enum(['cart','checkout']), id: z.string().uuid() }).parse(request.params);
    const session = requireSession(journal, request);
    const response = await readCommerce(config, session.accessToken, kind, id);
    const resource = response.body as any;
    const items = (resource.line_items as any[]).map(line => `<p>${escape(line.item.title)} · ${escape(line.item.price.toLocaleString('en-US'))} ${escape(resource.currency)} each</p><label>Quantity for ${escape(line.item.title)} (0 removes it) <input name="quantity_${escape(line.item.id)}" type="number" min="0" max="20" value="${line.quantity}" required></label>`).join('');
    const messages = (resource.messages ?? []).map((message: any) => `<p>${escape(message.content)}</p>`).join('');
    const total = resource.totals.find((entry: any) => entry.type === 'total')?.amount;
    const editable = kind === 'cart' ? !(resource.messages ?? []).some((message: any) => ['cart_canceled','cart_checked_out'].includes(message.code)) : resource.status === 'requires_escalation';
    return reply.type('text/html').send(page(kind, `<p><a href="/shopping">Requests and recovery</a> · <a href="/">Search</a>${kind === 'cart' && editable ? ` · <a href="/?cart=${id}">Add another product</a>` : ''}</p><h2>${escape(kind)} ${escape(id)}</h2><p>Status: ${escape(resource.status ?? 'cart')}</p><p>Total: ${escape(total?.toLocaleString('vi-VN'))} ${escape(resource.currency)}</p>${messages}${editable ? `<form method="post" action="/commerce/action"><input type="hidden" name="csrf" value="${escape(session.csrf)}"><input type="hidden" name="key" value="${randomUUID()}"><input type="hidden" name="kind" value="${kind}"><input type="hidden" name="id" value="${id}"><input type="hidden" name="expectedRevision" value="${responseRevision(response) ?? ''}">${items}<button name="action" value="update">Update quantities</button> <button name="action" value="cancel">Cancel ${kind}</button> ${kind === 'cart' ? shopCheckoutButtons(resource.line_items) : '<button name="action" value="complete">Ask checkout to complete</button>'}</form>` : ''}${resource.continue_url ? `<p><a href="/shopping/handoff/${id}" target="_blank" rel="noopener noreferrer">Open retailer page to confirm purchase (new tab)</a><br><small>Close the retailer tab (Ctrl+W) to return here, then refresh retailer status.</small></p>` : ''}${resource.order ? `<p>Order placed: ${escape(resource.order.id)} · <a href="${escape(resource.order.permalink_url)}" target="_blank" rel="noopener noreferrer">Retailer order (new tab)</a><br><small>Close the retailer tab (Ctrl+W) to return here, then refresh retailer status.</small></p>` : ''}<p><a href="/shopping/${kind}/${id}">Refresh retailer status</a></p>${commerceInspector(response)}`, request));
  });
  // One checkout per shop: a cart holding several sellers' lines offers one button per seller.
  const shopCheckoutButtons = (lines: any[] = []) => {
    const sellers = [...new Map(lines.filter(line => typeof line.seller?.id === 'string').map(line => [line.seller.id, String(line.seller.name ?? line.seller.id)])).entries()];
    return sellers.length > 1 ? sellers.map(([id, name]) => `<button name="action" value="checkout:${escape(id)}">Checkout with ${escape(name)}</button>`).join(' ') :
      '<button name="action" value="checkout">Continue to checkout</button>';
  };
  app.get('/shopping/handoff/:id', async (request, reply) => {
    const id = z.string().uuid().parse((request.params as {id:string}).id);
    const session = requireSession(journal, request);
    const response = await readCommerce(config, session.accessToken, 'checkout', id);
    const resource = response.body as {status?:string;continue_url?:string};
    if (resource.status !== 'requires_escalation' || !resource.continue_url) return reply.redirect('/');
    const url = new URL(resource.continue_url);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('invalid_handoff');
    return reply.header('referrer-policy', 'no-referrer').redirect(url.href);
  });
  // The answer to a cart action carries the redrawn cart, so the page does not ask for it in a second request.
  const answer = ({ current, ...result }: ShoppingOutcome, session: ClientSession) => ({ ...result,
    ...(current && options.guestShopping ? { panel: renderCartPanel(session.csrf, pending(session.owner), savedState(journal, session.owner)) } : {}) });
  app.post('/commerce/action', async (request, reply) => {
    const json = request.headers['x-shopping-action'] === 'json';
    let input; let csrf;
    if (json) {
      const body = shoppingActionSchema.safeExtend({csrf:z.string().min(1).max(128)}).parse(request.body);
      ({csrf,...input} = body);
    } else {
      const body = z.record(z.string(), z.string().max(4096)).parse(request.body);
      csrf = body.csrf;
      // A per-shop checkout button submits action "checkout:<sellerId>".
      const seller = body.action?.startsWith('checkout:') ? body.action.slice(9) : undefined;
      input = shoppingActionSchema.parse({action:seller ? 'checkout' : body.action,key:body.key,...(seller ? {sellerId:seller} : {}),
        ...(body.kind ? {kind:body.kind} : {}), ...(body.id ? {id:body.id} : {}),
        ...(body.expectedRevision ? {expectedRevision:Number(body.expectedRevision)} : {}),
        items:Object.entries(body).filter(([name])=>name.startsWith('quantity_')).map(([name,value])=>({variantId:name.slice(9),quantity:Number(value)}))});
    }
    const session = requireSession(journal, request, csrf);
    const result = await performShoppingAction(journal, config, session, input);
    if (json) return reply.code(result.httpStatus >= 400 ? result.httpStatus : 200).send(answer(result, session));
    return reply.code(result.state === 'pending' ? 502 : result.httpStatus >= 400 ? result.httpStatus : 200).type('text/html').send(page('Request result',
      `<h2 role="status">${escape(result.summary)}</h2><p><a href="/">Back to shop</a> · <a href="/shopping">Requests and recovery</a></p>`, request));
  });
  app.post('/commerce/recover', async (request, reply) => {
    const body = z.object({ csrf: z.string(), key: z.string().uuid() }).strict().parse(request.body);
    const session = requireSession(journal, request, body.csrf);
    const result = await recoverShoppingAction(journal, config, session, body.key);
    if (request.headers['x-shopping-action'] === 'json') return reply.send(answer(result, session));
    return reply.redirect('/shopping');
  });
}
app.setErrorHandler((error, request, reply) => {
  const code = error instanceof ZodError ? 'invalid_input' : error instanceof Error && /^[a-z0-9_:]{1,200}$/.test(error.message) ? error.message : 'request_failed';
  const status = ['sign_in_required', 'shopping_session_required'].includes(code) ? 401 : /csrf|denied/.test(code) ? 403 : code === 'invalid_input' ? 400 : code === 'pending_request_recover_first' ? 409 : 502;
  if (request.headers['x-shopping-action'] === 'json') return reply.code(status).send({ state: status >= 500 ? 'pending' : 'rejected',
    summary: status >= 500 ? 'Outcome pending. Recover the original request before another change.' : 'Request rejected. Refresh the shop and review your inputs.', httpStatus: status });
  return reply.code(status).type('text/html').send(page('Request failed', `<h2 role="alert" tabindex="-1" autofocus>Request failed</h2><p>${escape(code)}</p><p>${options.guestShopping ? '' : '<a href="/login">Sign in</a> · '}<a href="/shopping">Requests and recovery</a> · <a href="/">Search</a></p>`, request));
});
return app;
}

export async function startDemoClient() {
  const { CLIENT_ORIGIN, BUSINESS_PROFILE_URL } = process.env;
  guestIdleMinutes(); // A bad GUEST_IDLE_MINUTES fails at startup, not on every guest request.
  if (!CLIENT_ORIGIN || !BUSINESS_PROFILE_URL) throw new Error('Demo client HTTPS origins are required');
  const enabled = process.env.UCP_COMMERCE_DEMO === 'enabled';
  const app = await demoClient({ origin: CLIENT_ORIGIN.trim(), businessProfileUrl: BUSINESS_PROFILE_URL.trim(),
    guestShopping: enabled, journalPath: process.env.CLIENT_JOURNAL_PATH?.trim() || undefined });
  try { await app.listen({ host: '127.0.0.1', port: 3200 }); }
  catch (error) { await app.close(); throw error; }
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = await startDemoClient();
  console.log('ShowMeOut UCP demo client listening on loopback:3200');
  for (const signal of ['SIGINT','SIGTERM'] as const) process.once(signal, () => { void app.close(); });
}
