import { renderConversation } from './shopping-view.ts';
import {tr} from '../../packages/contracts/buyer-locale.ts';
import {categoryVi} from '../../packages/contracts/product-art.ts';
import { z } from 'zod';
import type { Content, ModelReply } from './agent.ts';
import { validateCatalogResponse, catalogUnavailable, catalogCall, categoriesCall, type ClientTransport } from './ucp.ts';
import type { FastifyInstance } from 'fastify';
import type { CommerceJournal } from './journal.ts';
import { requireGuestClientSession } from './guest.ts';
import { startFreshShoppingPanel } from './shopping-controller.ts';
import { ModelUnavailableError } from './model-availability.ts';
import { summarizeShop } from './shop-overview.ts';
import { CatalogCategoriesSchema } from '../../packages/contracts/catalog-categories.ts';
import { platformPolicy, platformPolicyTitle, platformPolicyVersion } from '../../packages/contracts/platform-policy.ts';
import type { ClientSession } from './auth.ts';

export type AgentTurnResult = { answer: string; calls: number; results: { query: string; response: unknown }[] };
const query = z.string().trim().min(1).max(200);
// The retailer's category words ("tops", "shoes"); the catalog matches them whole. At most six, as the page's category picker offers.
export const categoryName = z.string().trim().min(1).max(40).regex(/^[a-z0-9][a-z0-9 _-]*$/i);
export const categoryList = z.array(categoryName).min(1).max(6);
const searchArgs = z.union([
  z.object({ query, categories: categoryList.optional() }).strict(),
  z.object({ queries: z.array(query).min(1).max(5), categories: categoryList.optional() }).strict(),
  // Categories alone browse a whole category ("show me the shoes") without a word to match.
  z.object({ categories: categoryList }).strict(),
]);
export const searchLabel = (text: string, categories?: readonly string[]) => categories?.length ? (text ? text + ' · ' : '') + 'in ' + categories.join(', ') : text;
// What the model is told when this client will not make a read it asked for. The read does not happen either way; the difference
// is that the model can answer the shopper from the refusal instead of the turn ending in an error.
export const REFUSALS = {
  searched_and_found_nothing: 'No products matched the previous search, so no further search is possible in this turn. Describe only the filters that were used. Never judge the shopper’s budget.',
  read_limit_reached: 'No more catalog reads are possible in this turn. Answer the shopper from what has already been read.',
  categories_not_listed: 'Categories must be names list_categories returned in this turn. Call list_categories first and choose among what it lists; never turn the shopper\'s own words into a category. Or search with words in query instead.',
  unknown_product: 'That product id is not in the results of this conversation, so it was not read. Answer from the products already returned, or search again for the product by name.',
} as const;
const refusal = (call: { id?: string; name: string }, note: string): Content['parts'][number] =>
  ({ functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: { result: { refused: true, note } } } });
const detailArgs = z.object({ id: z.string().min(1).max(120) }).strict();
const contentSchema = z.object({ role: z.literal('model'), parts: z.array(z.object({
  text: z.string().optional(),
  thought: z.boolean().optional(),
  // Opaque provider metadata must stay on its original private replay part.
  thoughtSignature: z.string().min(1).max(1_000_000).optional(),
  functionCall: z.object({ id: z.string().max(120).optional(), name: z.string().max(120), args: z.unknown().optional() }).optional(),
})).min(1).max(20) });
const readHistory = z.object({ name: z.enum(['search_catalog', 'get_product']), response: z.object({ result: z.unknown() }) });
const privateKey = /authorization|token|secret|cookie|shopping.?session|api.?key|buyer|recipient|payment|continuation|^continue_?url$/i;
const responseLimit = 262144;
function publicData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(publicData);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !privateKey.test(key)).map(([key, entry]) => [key, publicData(entry)]));
  return value;
}
async function validatedRead(path: 'search' | 'product', value: unknown) {
  if (JSON.stringify(value)?.length > responseLimit) throw new Error('ucp_response_too_large');
  const response = await validateCatalogResponse(path, publicData(value));
  if ((response.ucp as { status?: string })?.status !== 'success') throw new Error('ucp_invalid_response');
  return response;
}

// What the model reads of a catalog answer. The full UCP answer (every variant with its URLs, snapshot times and repeated
// attributes) stays in `results` for the page's product cards; the model gets one line of facts per product. A grouped
// "summer" search sent whole was over half a million characters, and two of them in a minute spent Gemini's free-tier
// input tokens per minute, so the shopper read "busy" on every try.
const MODEL_PRODUCTS_PER_READ = 12;
type UcpVariant = { id?: string; price?: { amount?: number }; availability?: { available?: boolean };
  options?: { name?: string; label?: string }[]; seller?: { name?: string }; metadata?: { showmeout?: { buyAtShop?: boolean; shopPage?: string } } };
type UcpProduct = { id?: string; title?: string; description?: { plain?: string }; price_range?: { min?: { amount?: number; currency?: string }; max?: { amount?: number } };
  categories?: { value?: string; taxonomy?: string }[]; tags?: string[]; variants?: UcpVariant[] };
const distinct = (values: (string | undefined)[]) => [...new Set(values.filter((value): value is string => Boolean(value)))];
function modelProduct(product: UcpProduct) {
  const variants = product.variants ?? [];
  const option = (name: string) => distinct(variants.flatMap(variant => (variant.options ?? []).filter(entry => entry.name === name).map(entry => entry.label)));
  const taxonomy = (name: string) => product.categories?.find(entry => entry.taxonomy === name)?.value;
  return { id: product.id, title: product.title,
    ...(product.description?.plain && product.description.plain !== product.title ? { description: product.description.plain.slice(0, 200) } : {}),
    ...(taxonomy('showmeout') ? { category: taxonomy('showmeout') } : {}), ...(taxonomy('showmeout_type') ? { type: taxonomy('showmeout_type') } : {}),
    ...(product.tags?.length ? { tags: product.tags } : {}),
    priceVnd: { min: product.price_range?.min?.amount, max: product.price_range?.max?.amount },
    colors: option('color'), sizes: option('size'), sellers: distinct(variants.map(variant => variant.seller?.name)),
    // These sellers sell on their own website: no cart here, the product card links to the exact page.
    ...(variants.some(variant => variant.metadata?.showmeout?.buyAtShop) ? { boughtOnWebsiteOf: distinct(variants.filter(variant => variant.metadata?.showmeout?.buyAtShop).map(variant => variant.seller?.name)) } : {}),
    inStock: variants.some(variant => variant.availability?.available !== false) };
}
export function modelView(response: Record<string, unknown>): Record<string, unknown> {
  const unavailable = catalogUnavailable(response);
  if (unavailable) return { unavailable };
  const { ucp: _ucp, products, product, ...rest } = response;
  const view: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest)) if (key === 'messages') view[key] = value;
  if (Array.isArray(products)) {
    view.products = (products as UcpProduct[]).slice(0, MODEL_PRODUCTS_PER_READ).map(modelProduct);
    if (products.length > MODEL_PRODUCTS_PER_READ) view.moreProducts = products.length - MODEL_PRODUCTS_PER_READ;
  }
  if (product && typeof product === 'object') {
    const detail = product as UcpProduct;
    view.product = { ...modelProduct(detail), variants: (detail.variants ?? []).slice(0, 40).map(variant => ({ id: variant.id, price: variant.price?.amount,
      available: variant.availability?.available !== false, seller: variant.seller?.name,
      ...Object.fromEntries((variant.options ?? []).filter(entry => entry.name && entry.label).map(entry => [entry.name!, entry.label])) })) };
  }
  return view;
}

export async function runShoppingTurn(prompt: string, history: Content[],
  model: (contents: Content[], forced: boolean) => Promise<ModelReply>,
  catalog: (path: 'search' | 'product', body: unknown) => Promise<unknown>, requireRead = false,
  categories?: () => Promise<unknown>, filters: { categories?: string[] } = {}): Promise<AgentTurnResult> {
  if (!prompt.trim() || prompt.length > 1000) throw new Error('invalid_prompt');
  // The category filter the shopper applied on the page holds for every search of this turn unless the model narrows it further.
  const pageCategories = filters.categories?.length ? categoryList.parse(filters.categories) : undefined;
  const known = new Set<string>();
  // Category names the model may filter by: those list_categories returned in this turn, and the ones the shopper picked on the page.
  const listed = new Set<string>((pageCategories ?? []).map(name => name.toLowerCase()));
  const remember = (response: Record<string, unknown>, path: 'search' | 'product') => {
    const products = path === 'search' ? response.products as { id: string; variants?: { id: string }[] }[] :
      [response.product as { id: string; variants?: { id: string }[] }];
    for (const product of products) {
      known.add(product.id);
      for (const variant of product.variants ?? []) known.add(variant.id);
    }
    return products;
  };
  const contents: Content[] = [];
  let historyReads = 0;
  for (const content of history.slice(-40)) {
    const parts: Content['parts'] = [];
    let messageReads = 0;
    for (const part of content.parts) {
      if (typeof part.text === 'string' && part.thought !== true) parts.push({ text: part.text.slice(0, 10000) });
      // Only server tool-response history establishes IDs; model history cannot mint read evidence.
      const parsed = content.role === 'user' ? readHistory.safeParse(part.functionResponse) : undefined;
      if (!parsed?.success) continue;
      const { name, response: { result } } = parsed.data;
      const batch = Array.isArray(result) ? result : [result];
      if (!batch.length || batch.length > (name === 'search_catalog' ? 5 : 1)) throw new Error('agent_history_group_limit');
      historyReads += batch.length;
      messageReads += batch.length;
      if (messageReads > 6 || historyReads > 40 * 6) throw new Error('agent_history_limit');
      const responses = [];
      for (const value of batch) {
        const path = name === 'search_catalog' ? 'search' : 'product';
        const response = await validatedRead(path, value);
        remember(response, path); responses.push(response);
      }
      parts.push({ functionResponse: { name, response: { result: Array.isArray(result) ? responses.map(modelView) : modelView(responses[0]!) } } });
    }
    if (parts.length) contents.push({ role: content.role, parts });
  }
  contents.push({ role: 'user', parts: [{ text: pageCategories ? prompt + '\n\n(The shopper limited the page to these categories: ' + pageCategories.join(', ') + '. Searches are filtered to them.)' : prompt }] });
  const results: AgentTurnResult['results'] = [];
  let calls = 0; let searchStopped: string | undefined;
  for (let turn = 0; turn < 5; turn++) {
    const raw = await model(structuredClone(contents), requireRead && calls === 0);
    if (JSON.stringify(raw)?.length > 1_000_000) throw new Error('gemini_response_too_large');
    const parsed = contentSchema.safeParse(raw?.candidates?.[0]?.content);
    if (!parsed.success) throw new Error('empty_model_reply');
    const content = parsed.data;
    const requested = content.parts.flatMap(part => part.functionCall ? [part.functionCall] : []);
    if (!requested.length) {
      const answer = content.parts.filter(part => part.thought !== true).map(part => part.text ?? '').join('').trim();
      if (requireRead && (!answer || !calls)) throw new Error('agent_did_not_answer_from_ucp');
      // A reply with no words at all (the model stopped on a limit) still ends the turn honestly; the cards it read stay on the page.
      if (!answer && searchStopped && results.every(row => {
        const products = (row.response as Record<string, unknown>).products;
        return Array.isArray(products) && !products.length;
      })) return { answer: searchStopped === REFUSALS.searched_and_found_nothing
        ? 'No products matched your search. You can try different filters.' : searchStopped, calls, results };
      if (!answer) return { answer: calls ? 'Those are the products the shop returned. Ask again for anything you want narrowed down.'
        : 'I did not get an answer together for that. Ask again in a few words, or browse with the Category button.', calls, results };
      if (/<\/?[a-z][^>]*>/i.test(answer)) throw new Error('agent_html_not_allowed');
      return { answer, calls, results };
    }
    contents.push(content);
    const responses: Content['parts'] = [];
    for (const call of requested) {
      if (call.name === 'get_showmeout_policy') {
        // ShowMeOut's own terms ship with the code: no network read, no read budget. Each shop's own terms are on its checkout page.
        z.object({}).strict().parse(call.args ?? {});
        responses.push({ functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: { result: {
          title: platformPolicyTitle, version: platformPolicyVersion, sections: platformPolicy,
          note: 'These are ShowMeOut\'s terms. Each shop sets its own delivery fee, delivery time and return window, shown on that shop\'s checkout page.' } } } });
        continue;
      }
      if (call.name === 'list_categories') {
        // The categories the catalog really has, read in one call, so the model chooses among them before it searches. A shop with
        // nothing in it comes back as an empty list, not as a failure.
        z.object({}).strict().parse(call.args ?? {});
        if (calls + 1 > 6) { responses.push(refusal(call, REFUSALS.read_limit_reached)); continue; }
        let result: unknown;
        try {
          const overview = summarizeShop(CatalogCategoriesSchema.parse(await categories!()), pageCategories);
          for (const entry of overview.categories) { listed.add(entry.name); for (const type of entry.types) listed.add(type.name); }
          result = overview;
        } catch { result = { unavailable: 'The shop\'s categories could not be read right now. Search with words in query instead.' }; }
        calls++;
        responses.push({ functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: { result } } });
        continue;
      }
      const path = call.name === 'search_catalog' ? 'search' : call.name === 'get_product' ? 'product' : undefined;
      if (!path) throw new Error('unknown_agent_tool');
      // A read this client will not make is refused to the model, not thrown: it reads the refusal and answers the shopper
      // instead of the whole turn failing. The read itself still does not happen.
      if (path === 'search' && searchStopped) { responses.push(refusal(call, searchStopped)); continue; }
      if (path === 'search') {
        const requestedCategories = searchArgs.parse(call.args).categories;
        if (requestedCategories?.some(name => !listed.has(name.trim().toLowerCase()))) { responses.push(refusal(call, REFUSALS.categories_not_listed)); continue; }
      }
      const bodies = path === 'search' ? (() => {
        const args = searchArgs.parse(call.args);
        const categories = args.categories ?? pageCategories;
        const texts = 'queries' in args ? args.queries : 'query' in args ? [args.query] : [''];
        return texts.map(text => ({ query: text, ...(categories ? { filters: { categories } } : {}) }));
      })() : [detailArgs.parse(call.args)];
      if (calls + bodies.length > 6) { responses.push(refusal(call, REFUSALS.read_limit_reached)); continue; }
      const batch: unknown[] = [];
      let refused = false;
      for (const body of bodies) {
        if ('id' in body && !known.has(body.id)) { responses.push(refusal(call, REFUSALS.unknown_product)); refused = true; break; }
        const rawResult = await catalog(path, body);
        const response = await validatedRead(path, rawResult);
        const products = remember(response, path);
        if ('id' in body && !products.some(product => product.id === body.id || product.variants?.some(variant => variant.id === body.id))) {
          responses.push(refusal(call, REFUSALS.unknown_product)); refused = true; break;
        }
        if (path === 'search' && products.length === 0) searchStopped = catalogUnavailable(response) ?? searchStopped ?? REFUSALS.searched_and_found_nothing;
        results.push({ query: 'query' in body ? searchLabel(body.query, body.filters?.categories) : body.id, response });
        batch.push(response); calls++;
      }
      if (refused) continue;
      responses.push({ functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name,
        response: { result: batch.length === 1 ? modelView(batch[0] as Record<string, unknown>) : batch.map(entry => modelView(entry as Record<string, unknown>)) } } });
    }
    contents.push({ role: 'user', parts: responses });
  }
  // Five rounds without an answer: say so plainly rather than failing the whole turn. Any products already read stay on the page.
  return { answer: 'I could not finish that request. The results already shown are what the shop returned; ask again in a few words, or browse with the Category button.', calls, results };
}

export function registerShoppingChat(app: FastifyInstance, journal: CommerceJournal,
  config: { businessProfileUrl: string; platformProfileUrl: string } & ClientTransport,
  model: (contents: Content[], forced: boolean) => Promise<ModelReply>, available: boolean,
  currentShopping?: (session: ClientSession) => Promise<string>) {
  const active = new Set<string>();
  const conversationView = (owner: string, conversationId: string) => ({
    conversationId,
    view: renderConversation(journal.chat(owner, conversationId), {
      conversations: journal.conversations(owner), selected: conversationId,
    }, available, false),
  });
  app.post('/conversations', async (request, reply) => {
    const body = z.object({ csrf: z.string().min(1).max(128) }).strict().parse(request.body);
    const session = requireGuestClientSession(journal, request, body.csrf);
    if (active.has(session.owner)) return reply.code(409).send({ error: 'Please wait for the current reply.' });
    startFreshShoppingPanel(journal, session.owner);
    const conversationId = journal.createConversation(session.owner);
    if (request.headers['x-chat-view'] === 'html') return conversationView(session.owner, conversationId);
    return reply.redirect(`/?c=${conversationId}`, 303);
  });
  app.post('/chat', async (request, reply) => {
    const body = z.object({ prompt: z.string().trim().min(1).max(1000), csrf: z.string().min(1).max(128), conversationId: z.string().uuid().optional(),
      categories: categoryList.optional() }).strict().parse(request.body);
    const session = requireGuestClientSession(journal, request, body.csrf);
    if (body.conversationId && !journal.ownsConversation(session.owner, body.conversationId)) return reply.code(404).send({ error: 'Conversation not found.' });
    if (!available) return reply.code(503).send({ error: 'Chat is unavailable. You can still search products and use shopping/recovery.' });
    if (active.has(session.owner)) return reply.code(409).send({ error: 'Please wait for the current reply.' });
    active.add(session.owner);
    try {
      const history: Content[] = [];
      // Model history comes only from the selected conversation; no conversationId starts a new one with empty history.
      // Stored data may begin with a model turn; Gemini history must start with a user turn, so leading model messages are skipped.
      const stored = body.conversationId ? journal.chat(session.owner, body.conversationId) : [];
      const firstUser = stored.findIndex(item => item.role === 'user');
      for (const message of firstUser < 0 ? [] : stored.slice(firstUser)) {
        history.push({ role: message.role, parts: [{ text: message.text }] });
        if (message.results?.length) history.push({ role: 'user', parts: message.results.map(row => ({ functionResponse: {
          name: row.response && typeof row.response === 'object' && 'product' in row.response ? 'get_product' : 'search_catalog', response: { result: row.response },
        } })) });
      }
      if (currentShopping) history.push({ role: 'user', parts: [{ text: await currentShopping(session) }] });
      const result = await runShoppingTurn(body.prompt, history, model, async (path, value) => (await catalogCall(config, path, value)).result, false,
        () => categoriesCall(config), { ...(body.categories ? { categories: body.categories } : {}) });
      const conversationId = body.conversationId ?? journal.createConversation(session.owner);
      journal.appendChat(session.owner, { role: 'user', text: body.prompt }, conversationId);
      journal.appendChat(session.owner, { role: 'model', text: result.answer, results: result.results }, conversationId);
      if (request.headers['x-chat-view'] === 'html') return conversationView(session.owner, conversationId);
      return { answer: result.answer, results: result.results, conversationId };
    } catch (error) {
      // The reason reaches the log, so a turn that failed is diagnosable later instead of vanishing into a bare catch.
      // Only the error's own short message is logged, never the request or any credential.
      console.error(`chat turn failed: ${error instanceof Error ? error.message : 'unknown'}`);
      if (error instanceof ModelUnavailableError) return reply.code(503).send({ error: error.shopperMessage });
      return reply.code(502).send({ error: 'Chat could not finish. Your shopping state is unchanged. Use direct search or try a new message.' });
    } finally { active.delete(session.owner); }
  });
  // The Category button: one validated catalog search by category, no model involved, saved in the conversation like an agent
  // turn so the page shows its product cards and the next chat turn knows what was shown. Works while chat is unavailable too.
  app.post('/catalog/browse', async (request, reply) => {
    const body = z.object({ categories: categoryList, csrf: z.string().min(1).max(128), conversationId: z.string().uuid().optional() }).strict().parse(request.body);
    const session = requireGuestClientSession(journal, request, body.csrf);
    if (body.conversationId && !journal.ownsConversation(session.owner, body.conversationId)) return reply.code(404).send({ error: 'Conversation not found.' });
    if (active.has(session.owner)) return reply.code(409).send({ error: 'Please wait for the current reply.' });
    active.add(session.owner);
    try {
      const response = await validatedRead('search', (await catalogCall(config, 'search', { query: '', filters: { categories: body.categories } })).result);
      const products = response.products as unknown[];
      const label = tr(searchLabel('', body.categories),body.categories.map(key=>categoryVi[key]??key).join(', '));
      const conversationId = body.conversationId ?? journal.createConversation(session.owner);
      journal.appendChat(session.owner, { role: 'user', text: tr('Show me everything ','Xem danh mục ') + label + '.' }, conversationId);
      journal.appendChat(session.owner, { role: 'model', text: tr(products.length ? 'Showing ' + products.length + (products.length === 1 ? ' product ' : ' products ') + label + '. Open a card for sizes, colours and shops.'
        : catalogUnavailable(response) ?? 'No products matched ' + label + '.', products.length?'Tìm thấy '+products.length+' sản phẩm. Chọn sản phẩm để xem kích cỡ, màu và shop.':catalogUnavailable(response)?'Không tải được nguồn. Chọn lại danh mục để thử lại.':'Không có kết quả. Hãy chọn danh mục khác.'), results: [{ query: label, response }] }, conversationId);
      if (request.headers['x-chat-view'] === 'html') return conversationView(session.owner, conversationId);
      return { count: products.length, conversationId };
    } catch {
      return reply.code(502).send({ error: 'The catalog could not be read. Your shopping state is unchanged.' });
    } finally { active.delete(session.owner); }
  });
}
