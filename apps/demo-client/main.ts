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
import { clientSession, registerClientLogin, requireClientSession, type LoginConfig } from './auth.ts';
import { bootstrapGuest, dispatchCommerce, prepareCommerce, readCommerce, redactExchange } from './commerce.ts';
import { gemini, type Content, type ModelReply } from './agent.ts';
import { registerShoppingChat } from './chat.ts';
import { renderShoppingPage, shoppingScript } from './shopping-view.ts';
import { productArt } from '../../packages/contracts/product-art.ts';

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
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)} · ShowMeOut UCP demo</title><style>body{font:16px system-ui;max-width:850px;margin:2rem auto;padding:0 1rem;line-height:1.5}a{color:#0758a8}:focus-visible{outline:3px solid #0758a8;outline-offset:3px}form{margin:1rem 0}input,button{font:inherit;padding:.5rem}input{max-width:100%}fieldset:disabled{opacity:.6}article,details{border:1px solid #bbb;border-radius:.5rem;padding:1rem;margin:1rem 0}article img{float:right;width:7rem;height:7rem;margin-left:1rem}table{border-collapse:collapse}th,td{border:1px solid #bbb;padding:.35rem;text-align:left}pre{white-space:pre-wrap;overflow-wrap:anywhere}small{color:#555}</style></head><body><a href="#content">Skip to content</a><h1>ShowMeOut · UCP demo</h1><p><small>Synthetic retailer · independent UCP HTTP client · public catalog</small></p>${accountBar(request)}<main id="content" tabindex="-1">${content}</main></body></html>`;
};
const inspector = (call: Awaited<ReturnType<typeof catalogCall>>) => `<details><summary>UCP protocol exchange</summary><p>Negotiated capabilities: ${escape(call.negotiated.join(', '))}</p><pre>${escape(JSON.stringify({ businessProfile: call.profile, exchange: call.trace, platformProfile: platformProfile() }, null, 2))}</pre></details>`;
const mappingPreview = `<details><summary>Approved mapping preview</summary><table><thead><tr><th>Canonical field</th><th>Retailer field</th></tr></thead><tbody>${Object.entries(defaultMapping.fields).map(([target, source]) => `<tr><td>${escape(target)}</td><td>${escape(source)}</td></tr>`).join('')}</tbody></table><p><small>Fixed retailer-rest-v1 mapping · VND whole amounts · version ${defaultMapping.version}</small></p></details>`;

app.addHook('onRequest', async (request, reply) => {
  if (request.headers.host !== new URL(origin).host || (request.headers.origin && request.headers.origin !== origin)) return reply.code(403).send('Origin denied');
  reply.header('cache-control', 'no-store').header('x-content-type-options', 'nosniff')
    .header('referrer-policy', 'same-origin')
    .header('content-security-policy', "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
});
if (journal && options.guestShopping) registerGuestClient(app, journal);
app.get('/.well-known/ucp', async () => platformProfile(commerce));
app.get('/assets/product-placeholder.svg', async (_request, reply) => reply.type('image/svg+xml').send(productPlaceholder));
app.get('/assets/shopping.js', async (_request, reply) => reply.type('text/javascript').send(shoppingScript));
app.get('/assets/product-art.svg', async (request, reply) => {
  const input = z.object({ category: z.enum(['ao','quan','vay','vo','phu_kien']), color: z.string().max(40).optional() }).strict().parse(request.query);
  return reply.type('image/svg+xml').send(productArt(input));
});
if (journal && options.guestShopping) registerShoppingChat(app, journal, config, options.model ?? gemini, chatAvailable);
app.get('/', async (request, reply) => {
  const cart = z.string().uuid().optional().parse((request.query as { cart?: string }).cart);
  if (options.guestShopping && journal && !cart) {
    const session = guestClientSession(journal, request);
    return reply.type('text/html').send(renderShoppingPage(session ? journal.chat(session.owner) : [], session?.csrf, Boolean(session && pending(session.owner)), chatAvailable));
  }
  return reply.type('text/html').send(page('Search', `<p>${commerce ? '' : 'Commerce disabled: enable the synthetic commerce demo to shop.'}</p>${cart ? '<p>Choose a product to add to your cart.</p>' : ''}<form action="/search" method="get">${cart ? `<input type="hidden" name="cart" value="${cart}">` : ''}<label for="q">Tìm sản phẩm</label><br><input id="q" name="q" required maxlength="200" placeholder="áo thun"><button>Search</button></form>${mappingPreview}`, request));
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
  const current = cart && session ? (await readCommerce(config, session.accessToken, 'cart', cart)).body as any : undefined;
  return reply.type('text/html').send(page(product.title, `<p><a href="/">New search</a> · <a href="/shopping">Shopping</a></p><h2>${escape(product.title)}</h2>${product.variants.map(variant => `<article><img src="/assets/product-placeholder.svg" alt="${escape(variant.title)}"><h3>${escape(variant.title)}</h3><p>Retailer SKU: ${escape(variant.sku)}</p><p>${escape(variant.price.amount.toLocaleString('vi-VN'))} ${escape(variant.price.currency)} · ${escape(variant.availability?.status)}</p>${session ? `<form method="post" action="/commerce/action"><input type="hidden" name="csrf" value="${escape(session.csrf)}"><input type="hidden" name="key" value="${randomUUID()}"><input type="hidden" name="action" value="${cart ? 'update' : 'create'}">${cart ? `<input type="hidden" name="id" value="${cart}"><input type="hidden" name="kind" value="cart"><input type="hidden" name="codes" value="${escape((current.discounts?.codes ?? []).join(','))}">${(current.line_items as any[]).filter(line => line.item.id !== variant.id).map(line => `<input type="hidden" name="quantity_${escape(line.item.id)}" value="${line.quantity}">`).join('')}` : ''}<label>${cart ? 'Total quantity in cart' : 'Quantity'} <input type="number" name="quantity_${escape(variant.id)}" value="${Math.min(20, (current?.line_items.find((line: any) => line.item.id === variant.id)?.quantity ?? 0) + 1)}" min="1" max="20" required></label><button>${cart ? 'Add to cart' : 'Create cart'}</button></form>` : commerce ? '<a href="/login">Sign in to create a cart</a>' : ''}</article>`).join('')}${inspector(call)}`, request));
});
const commerceInspector = (value: unknown) => `<details><summary>UCP exchange (credentials redacted)</summary><pre>${escape(JSON.stringify(redactExchange(value), null, 2))}</pre></details>`;
if (journal) {
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))));
  if (options.login && !options.guestShopping) registerClientLogin(app, journal, { ...options.login, origin });
  app.addHook('onClose', async () => journal.close());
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
    const items = (resource.line_items as any[]).map(line => `<p>${escape(line.item.title)} · ${escape(line.item.price.toLocaleString('vi-VN'))} ${escape(resource.currency)} each</p><label>Quantity for ${escape(line.item.title)} (0 removes it) <input name="quantity_${escape(line.item.id)}" type="number" min="0" max="20" value="${line.quantity}" required></label>`).join('');
    const messages = (resource.messages ?? []).map((message: any) => `<p>${escape(message.content)}</p>`).join('');
    const total = resource.totals.find((entry: any) => entry.type === 'total')?.amount;
    const editable = kind === 'cart' ? !(resource.messages ?? []).some((message: any) => ['cart_canceled','cart_checked_out'].includes(message.code)) : resource.status === 'requires_escalation';
    return reply.type('text/html').send(page(kind, `<p><a href="/shopping">Requests and recovery</a> · <a href="/">Search</a>${kind === 'cart' && editable ? ` · <a href="/?cart=${id}">Add another product</a>` : ''}</p><h2>${escape(kind)} ${escape(id)}</h2><p>Status: ${escape(resource.status ?? 'cart')}</p><p>Total: ${escape(total?.toLocaleString('vi-VN'))} ${escape(resource.currency)}</p>${messages}${editable ? `<form method="post" action="/commerce/action"><input type="hidden" name="csrf" value="${escape(session.csrf)}"><input type="hidden" name="key" value="${randomUUID()}"><input type="hidden" name="kind" value="${kind}"><input type="hidden" name="id" value="${id}">${items}<p><label>Voucher codes, separated by commas <input name="codes" maxlength="400" value="${escape((resource.discounts?.codes ?? []).join(','))}" placeholder="SAVE10"></label></p><button name="action" value="update">Update quantities and vouchers</button> <button name="action" value="cancel">Cancel ${kind}</button> ${kind === 'cart' ? '<button name="action" value="checkout">Continue to checkout</button>' : '<button name="action" value="complete">Ask checkout to complete</button>'}</form>` : ''}${resource.continue_url ? `<p><a href="${escape(resource.continue_url)}" rel="noreferrer">Open retailer page to confirm purchase</a></p>` : ''}${resource.order ? `<p>Order placed: ${escape(resource.order.id)} · <a href="${escape(resource.order.permalink_url)}" rel="noreferrer">Retailer order</a></p>` : ''}<p><a href="/shopping/${kind}/${id}">Refresh retailer status</a></p>${commerceInspector(response)}`, request));
  });
  app.post('/commerce/action', async (request, reply) => {
    const body = z.record(z.string(), z.string().max(4096)).parse(request.body);
    const session = requireSession(journal, request, body.csrf);
    await bootstrapGuest(config, session.accessToken);
    const key = z.string().uuid().parse(body.key);
    const action = z.enum(['create','update','cancel','checkout','complete']).parse(body.action);
    const kind = action === 'create' ? 'cart' : z.enum(['cart','checkout']).parse(body.kind);
    const id = action === 'create' ? undefined : z.string().uuid().parse(body.id);
    const lineItems = Object.entries(body).filter(([name]) => name.startsWith('quantity_')).map(([name, value]) => ({
      item: { id: z.string().uuid().parse(name.slice(9)) }, quantity: z.coerce.number().int().min(0).max(20).parse(value) })).filter(line => line.quantity > 0);
    const discounts = { codes: (body.codes ?? '').split(',').map(code => code.trim()).filter(Boolean) };
    const base = kind === 'cart' ? '/carts' : '/checkout-sessions';
    const path = action === 'create' ? base : action === 'checkout' ? '/checkout-sessions' : `${base}/${id}${['cancel','complete'].includes(action) ? `/${action}` : ''}`;
    const payload = action === 'complete' ? { payment: {} } : action === 'cancel' ? {} : action === 'checkout' ?
      { cart_id: id, line_items: lineItems } : { line_items: lineItems, discounts };
    if ((action === 'checkout' && kind !== 'cart') || (action === 'complete' && kind !== 'checkout')) throw new Error('invalid_action');
    const entry = await prepareCommerce(journal, config, session.owner, key, action === 'update' ? 'PUT' : 'POST', path, payload);
    const result = await dispatchCommerce(journal, entry, config.platformProfileUrl, session.accessToken, config.transport);
    return reply.code(result.status >= 400 ? result.status : 200).type('text/html').send(page('Request result', `<p>${result.status < 300 ? 'Retailer response received.' : 'Request is not confirmed. Read the outcome below and recover the original request if pending.'}</p><p><a href="/shopping">Requests and recovery</a>${result.status < 300 && result.body.id ? ` · <a href="/shopping/${path.startsWith('/carts') ? 'cart' : 'checkout'}/${encodeURIComponent(result.body.id)}">Read current state</a>` : ''}</p>${commerceInspector(result)}`, request));
  });
  app.post('/commerce/recover', async (request, reply) => {
    const body = z.object({ csrf: z.string(), key: z.string().uuid() }).strict().parse(request.body);
    const session = requireSession(journal, request, body.csrf);
    const entry = journal.get(session.owner, body.key);
    if (!entry) throw new Error('request_not_found');
    // Recovery uses only the durable original HTTP request, never private middleware endpoints.
    await bootstrapGuest(config, session.accessToken);
    await dispatchCommerce(journal, entry, config.platformProfileUrl, session.accessToken, config.transport);
    return reply.redirect('/shopping');
  });
}
app.setErrorHandler((error, request, reply) => {
  const code = error instanceof ZodError ? 'invalid_input' : error instanceof Error && /^[a-z0-9_:]{1,200}$/.test(error.message) ? error.message : 'request_failed';
  const status = ['sign_in_required', 'shopping_session_required'].includes(code) ? 401 : /csrf|denied/.test(code) ? 403 : code === 'invalid_input' ? 400 : code === 'pending_request_recover_first' ? 409 : 502;
  return reply.code(status).type('text/html').send(page('Request failed', `<h2 role="alert" tabindex="-1" autofocus>Request failed</h2><p>${escape(code)}</p><p>${options.guestShopping ? '' : '<a href="/login">Sign in</a> · '}<a href="/shopping">Requests and recovery</a> · <a href="/">Search</a></p>`, request));
});
return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { CLIENT_ORIGIN, BUSINESS_PROFILE_URL } = process.env;
  if (!CLIENT_ORIGIN || !BUSINESS_PROFILE_URL) throw new Error('Demo client HTTPS origins are required');
  const enabled = process.env.UCP_COMMERCE_DEMO === 'enabled';
  const app = await demoClient({ origin: CLIENT_ORIGIN.trim(), businessProfileUrl: BUSINESS_PROFILE_URL.trim(),
    guestShopping: enabled });
  await app.listen({ host: '127.0.0.1', port: 3200 });
  console.log('ShowMeOut UCP demo client listening on loopback:3200');
  for (const signal of ['SIGINT','SIGTERM'] as const) process.once(signal, () => { void app.close(); });
}
