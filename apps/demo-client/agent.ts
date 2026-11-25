import { catalogCall } from './ucp.ts';
import { runShoppingTurn } from './chat.ts';
import { shoppingSystemInstruction } from './shopping-prompt.ts';
import { ModelUnavailableError, dailyQuotaSpent, retryAfter } from './model-availability.ts';

const overloaded = new Set([500, 502, 503, 504]);
// How long one model call may take in total, retries and backoff included. Read per call, so a test can shorten
// it without having to control the order modules are imported in.
const modelBudgetMs = () => Number(process.env.GEMINI_BUDGET_MS) || 40_000;

type Part = { text?: string; thought?: boolean; thoughtSignature?: string; functionCall?: { id?: string; name: string; args?: unknown }; functionResponse?: unknown; [key: string]: unknown };
export type Content = { role: 'user' | 'model'; parts: Part[] };
export type ModelReply = { candidates?: { content?: Content }[] };
const tools = [{ functionDeclarations: [
  { name: 'search_catalog', description: 'Search the live ShowMeOut UCP product catalog by Vietnamese or English terms. Optional categories keep only products of those categories or types, and must be names list_categories returned in this turn; categories alone browse a whole category.',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, queries: { type: 'ARRAY', items: { type: 'STRING' }, maxItems: 5 },
      categories: { type: 'ARRAY', items: { type: 'STRING' }, maxItems: 6 } } } },
  { name: 'list_categories', description: 'List the categories this shop really has right now, with how many products each holds, the specific types inside them (sandals, hoodie, dress) and the occasions its products suit (beach, party, winter). Call it before any search that uses categories, and whenever the shopper describes a need, an occasion, the weather or a kind of product; then choose only from what it lists.',
    parameters: { type: 'OBJECT', properties: {} } },
  { name: 'get_product', description: 'Get live details for a product or variant ID returned by search_catalog.',
    parameters: { type: 'OBJECT', properties: { id: { type: 'STRING' } }, required: ['id'] } },
  { name: 'get_showmeout_policy', description: 'Read ShowMeOut\'s own terms: what the platform does, orders and payment, prices, delivery and returns (who is responsible), data, the assistant and complaints. Call it when the shopper asks about delivery, returns, payment, privacy or who to contact. Each shop\'s own delivery fee, return window and contact appear on that shop\'s checkout page, not here.',
    parameters: { type: 'OBJECT', properties: {} } },
] }];

export async function runAgent(prompt: string, model: (contents: Content[], forced: boolean) => Promise<ModelReply>,
  catalog: (path: 'search' | 'product', body: unknown) => Promise<unknown>) {
  const { answer, calls } = await runShoppingTurn(prompt, [], model, catalog, true);
  return { answer, calls };
}

export async function gemini(contents: Content[], forced: boolean): Promise<ModelReply> {
  const key = process.env.GEMINI_API_KEY;
  const name = process.env.GEMINI_MODEL?.trim();
  if (!key || !name) throw new Error('GEMINI_API_KEY and an explicitly configured GEMINI_MODEL are required');
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) throw new Error('invalid_gemini_model');
  // A demand spike or a one-minute burst limit is a passing condition, so the same turn tries again instead of
  // dying on it; a spent daily allowance is not, and says so rather than retrying into the same wall.
  // Every attempt shares one budget, because a model slow enough to time out would otherwise keep the shopper
  // watching the indicator for the sum of all of them; past the budget it says it is busy instead.
  const deadline = Date.now() + modelBudgetMs();
  let busy: ModelUnavailableError | undefined;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt) {
      // Checked before the wait as well as after it, so a spent budget is not paid for one more backoff.
      if (Date.now() >= deadline) break;
      await new Promise(resolve => setTimeout(resolve, attempt * 900));
    }
    const left = deadline - Date.now();
    if (left <= 0) break;
    let response: Response;
    try {
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${name}:generateContent`, {
        method: 'POST', signal: AbortSignal.timeout(Math.min(25000, left)),
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents, systemInstruction: { parts: [{ text: shoppingSystemInstruction }] },
          tools, toolConfig: { functionCallingConfig: { mode: forced ? 'ANY' : 'AUTO' } } }),
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') { console.error(`gemini ${name}: no answer before the time budget (attempt ${attempt + 1})`); busy = new ModelUnavailableError('busy'); continue; }
      throw error;
    }
    if (response.ok) {
      const body = await response.text();
      if (body.length > 1_000_000) throw new Error('gemini_response_too_large');
      return JSON.parse(body) as ModelReply;
    }
    const detail = await response.text().catch(() => '');
    // The shopper only reads "busy" or "quota"; the operator's terminal says which model answered what, so a wrong
    // model name, a spent minute or an overloaded model can be told apart. Google's error body carries no key.
    console.error(`gemini ${name}: HTTP ${response.status} (attempt ${attempt + 1}) ${detail.replace(/\s+/g, ' ').slice(0, 300)}`);
    if (response.status === 429 && dailyQuotaSpent(detail)) throw new ModelUnavailableError('quota', retryAfter(detail));
    if (response.status === 429 || overloaded.has(response.status)) { busy = new ModelUnavailableError('busy', response.status === 429 ? retryAfter(detail) : busy?.retryAfter); continue; }
    throw new Error(`gemini_http_${response.status}`);
  }
  throw busy ?? new ModelUnavailableError('busy');
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replaceAll('\\', '/')}`).href) {
  const businessProfileUrl = process.env.BUSINESS_PROFILE_URL?.trim();
  const platformProfileUrl = process.env.UCP_PLATFORM_PROFILE_URL?.trim();
  if (!businessProfileUrl || !platformProfileUrl) throw new Error('BUSINESS_PROFILE_URL and UCP_PLATFORM_PROFILE_URL are required');
  const prompt = process.argv.slice(2).join(' ');
  const result = await runAgent(prompt, gemini, async (path, body) => {
    const call = await catalogCall({ businessProfileUrl, platformProfileUrl }, path, body);
    console.error(`UCP ${call.trace.method} ${call.trace.path} → ${call.trace.status} (${call.trace.requestId})`);
    return call.result;
  });
  console.log(result.answer);
}
