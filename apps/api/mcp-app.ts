import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { AppError } from '../../packages/contracts/errors.ts';
import { freshRating, ratingSchema } from '../../packages/contracts/catalog.ts';
import { productPhotos, studioPhotos } from '../../packages/contracts/product-photos.ts';
import { photoNameOf } from '../../packages/contracts/retailer-fixture.ts';
import { mcpAppHtml } from './mcp-app-view.ts';

// MCP Apps layer: one ui:// view shared by catalog, cart and checkout results. The existing tools keep their JSON text
// (the fallback for hosts without Apps support); structuredContent adds a small display-only copy for the view.
// Nothing here carries a shopping proof or ownership credential, and no view code can reach the retailer or the database.
// The URI names the view's content: hosts cache a ui:// resource by URI, so a changed view gets a new URI and is fetched again.
export const MCP_APP_VERSION = createHash('sha256').update(mcpAppHtml).digest('hex').slice(0, 12);
export const MCP_APP_URI = `ui://showmeout/shop-${MCP_APP_VERSION}.html`;
export const MCP_APP_MIME = 'text/html;profile=mcp-app';
// The flat key is the deprecated spelling some hosts still read.
export const appToolMeta = { ui: { resourceUri: MCP_APP_URI }, 'ui/resourceUri': MCP_APP_URI };

export function registerMcpApp(server: McpServer, imageOrigins?: () => Promise<string[]>) {
  const ui = (origins: string[]) => ({ prefersBorder: true, csp: { connectDomains: [], resourceDomains: origins } });
  // Keep the two previously advertised Claude resource URLs readable across connector refreshes.
  const views = new Set([MCP_APP_URI, 'ui://showmeout/shop-c4a32ac313d8.html', 'ui://showmeout/shop-5e9c25de9d1c.html', 'ui://showmeout/shop-026207f92dca.html']);
  for (const address of views) server.registerResource(address === MCP_APP_URI ? 'showmeout-shop-view' : address, address, {
    title: 'ShowMeOut shopping view',
    description: 'Product cards, cart and checkout handoff for the synthetic ShowMeOut retailer.',
    mimeType: MCP_APP_MIME, _meta: { ui: ui([]) },
  }, async uri => {
    let origins: string[] = [];
    try { origins = imageOrigins ? await imageOrigins() : []; } catch { origins = []; }
    return { contents: [{ uri: uri.href, mimeType: MCP_APP_MIME, text: mcpAppHtml, _meta: { ui: ui(origins) } }] };
  });
}

type View = z.infer<typeof viewOutputSchema>;
// Some tools return structured categories or policy text without a shopping view.
type StructuredResult = Record<string, unknown> & Partial<View>;

// Every tool returns its full result as JSON text: that is what the model reads and what hosts without Apps show.
// structuredContent is the display-only copy for the view (MCP Apps keeps it out of model context). Failures carry
// only an error code; onError lets the request log record it without the arguments.
// hint: an optional second text block for the model (never shown by the view), used to say what to do next, e.g. after an empty search.
export const toolResult = (fallback: string, onError?: (code: string) => void) =>
  async <T>(run: () => Promise<T>, view?: (value: T) => StructuredResult | Promise<StructuredResult>, hint?: (value: T) => string | undefined) => {
    try {
      const value = await run(); const note = hint?.(value);
      const structuredContent = await view?.(value);
      return { content: [{ type: 'text' as const, text: JSON.stringify(value) }, ...(note ? [{ type: 'text' as const, text: note }] : [])],
        ...(structuredContent ? { structuredContent } : {}) };
    }
    catch (error) {
      const code = error instanceof AppError ? error.code : fallback; onError?.(code);
      return { isError: true, content: [{ type: 'text' as const, text: code }] };
    }
  };

// Declared outputSchema of every tool linked to the view: the union of the view kinds below. The SDK checks each
// successful structuredContent against it, so a builder drifting from this contract fails loudly instead of rendering wrong.
// Offer facts are optional: productId groups the offers (size, colour, seller) of one product into one card.
const lookFields = { productTitle: z.string().optional(), category: z.string().optional(),
  imageUrl: z.string().optional(), photo: z.string().optional(),
  options: z.object({ size: z.string().optional(), color: z.string().optional() }).optional(),
  seller: z.object({ id: z.string(), name: z.string() }).optional(),
  delivery: z.object({ feeMinor: z.number().nullable(), minDays: z.number(), maxDays: z.number() }).optional() };
const itemOutput = z.object({ id: z.string(), title: z.string(), priceMinor: z.number().nullable(), currency: z.string(),
  availability: z.string(), snapshotFresh: z.boolean(), productId: z.string().optional(),
  rating: ratingSchema.optional(), studio: z.boolean().optional(),
  // Only when the price is not current: the shop's own page, where the shopper reads it.
  retailerUrl: z.string().optional(),
  // This shop sells on its own website: no cart here, and shopPage is the exact product page there.
  buyAtShop: z.boolean().optional(), shopPage: z.string().optional(),
  // Shown, but not for sale at the moment, and why.
  saleBlocked: z.string().optional(), ...lookFields });
const cartOutput = z.object({ id: z.string(), status: z.string(), revision: z.number(), currency: z.string(),
  subtotal: z.number(), discount: z.number(), total: z.number(),
  // catalogId is the canonical catalog id the view needs to send replace_cart; absent when it could not be resolved.
  items: z.array(z.object({ variantId: z.string(), catalogId: z.string().optional(), title: z.string(), quantity: z.number(), unitPrice: z.number(),
    productId: z.string().optional(), ...lookFields })),
  vouchers: z.array(z.object({ code: z.string(), status: z.string() })),
  // Automatic bundle promotions the retailer applied; they are part of discount.
  promotions: z.array(z.object({ code: z.string(), title: z.string(), amount: z.number() })).optional() });
const checkoutOutput = z.object({ id: z.string(), status: z.string(), total: z.number(), currency: z.string(), expiresAt: z.string(),
  continueUrl: z.string().optional(), seller: z.object({ id: z.string(), name: z.string() }).optional(),
  // The buyer pays on delivery: that page sends the shop a request, and the order then has a stage.
  payOnDelivery: z.boolean().optional() });
export const viewOutputSchema = z.object({
  v: z.literal(1), kind: z.enum(['products', 'product', 'cart', 'checkout', 'checkouts', 'status']),
  items: z.array(itemOutput).optional(),
  // A multi-query search: items holds each product once, groups list them per query in result order.
  groups: z.array(z.object({ query: z.string(), itemIds: z.array(z.string()) })).optional(),
  item: itemOutput.optional(),
  // kind 'cart' without cart: the session has no open cart (get_active_cart).
  cart: cartOutput.optional(),
  // kind 'checkout' may carry cart: the lines of that checkout (one seller's lines), and seller: whose retailer page confirms it.
  checkout: checkoutOutput.optional(),
  // The bill split per seller (kind 'checkout' carrying more than one, or the view's own 'checkouts'): one checkout and its lines per
  // seller; error names a step that could not be done.
  checkouts: z.array(z.object({ checkout: checkoutOutput, cart: cartOutput.optional() })).optional(),
  order: z.object({ id: z.string(), stage: z.string().optional(), code: z.string().optional(), shippingFee: z.number().optional(), total: z.number().optional() }).optional(), state: z.string().optional(), error: z.string().optional(),
  // Said to the model after an empty search, in the part of the result hosts do pass on (the view ignores it).
  notice: z.string().optional(),
});
export const dataTool = { outputSchema: viewOutputSchema };
export const viewTool = { ...dataTool, _meta: appToolMeta };
type Look = { productTitle?: string; category?: string; imageUrl?: string; options?: { size?: string; color?: string };
  seller?: { id: string; name: string }; delivery?: { feeMinor: number | null; minDays: number; maxDays: number } };
type ItemLike = Look & { id: string; title: string; priceMinor: number | null; currency: string; availability: string; snapshotFresh: boolean;
  productId?: string; retailerUrl?: string; buyAtShop?: boolean; shopPage?: string; saleBlocked?: string; rating?: z.infer<typeof ratingSchema> };
// What the catalog knows about a cart line (see catalogLinesByRetailerVariant); structurally a CatalogLine.
export type LineInfo = Look & { id: string; productId?: string };
type CartLike = { id: string; status: string; revision: number; currency: string; subtotal: number; discount: number; total: number;
  items: { variantId: string; title: string; quantity: number; unitPrice: number }[]; vouchers: { code: string; status: string }[];
  promotions?: { code: string; title: string; amount: number }[] };
type CheckoutLike = { id: string; status: string; total: number; currency: string; expiresAt: string; continueUrl?: string; orderId?: string;
  payOnDelivery?: true; seller?: { id: string; name: string }; cart?: CartLike };

// Display-only copy of the offer facts: only https pictures are passed on, and nothing here is a credential.
function picture(url?: string): { imageUrl?: string; photo?: string } {
  if (typeof url !== 'string' || !url.startsWith('https://') || url.length > 2048) return {};
  const key = photoNameOf(url);
  return { imageUrl: url, ...(key && productPhotos.has(key) ? { photo: key } : {}) };
}
const look = (value: Look) => ({
  ...(value.productTitle ? { productTitle: value.productTitle } : {}), ...(value.category ? { category: value.category } : {}),
  ...picture(value.imageUrl),
  ...(value.options ? { options: { ...(value.options.size ? { size: value.options.size } : {}), ...(value.options.color ? { color: value.options.color } : {}) } } : {}),
  ...(value.seller ? { seller: { id: value.seller.id, name: value.seller.name } } : {}),
  ...(value.delivery ? { delivery: { feeMinor: value.delivery.feeMinor, minDays: value.delivery.minDays, maxDays: value.delivery.maxDays } } : {}) });
const item = (value: ItemLike) => {
  const facts = look(value);
  const photo = facts.photo;
  const rating = freshRating(value.rating);
  return { id: value.id, title: value.title, priceMinor: value.snapshotFresh ? value.priceMinor : null, currency: value.currency,
    availability: value.availability, snapshotFresh: value.snapshotFresh, ...(value.productId ? { productId: value.productId } : {}),
    ...(rating ? { rating } : {}), ...(photo && studioPhotos.has(photo) ? { studio: true } : {}),
    ...(!value.snapshotFresh && !value.buyAtShop && value.retailerUrl?.startsWith('https://') && value.retailerUrl.length <= 2048 ? { retailerUrl: value.retailerUrl } : {}),
    ...(value.buyAtShop ? { buyAtShop: true, ...(value.shopPage ? { shopPage: value.shopPage } : {}) } : {}), ...(value.saleBlocked ? { saleBlocked: value.saleBlocked } : {}), ...facts };
};
const cart = (value: CartLike, lines?: ReadonlyMap<string, LineInfo>) => ({ id: value.id, status: value.status, revision: value.revision, currency: value.currency,
  subtotal: value.subtotal, discount: value.discount, total: value.total,
  items: value.items.map(line => { const info = lines?.get(line.variantId);
    return { variantId: line.variantId, ...(info ? { catalogId: info.id, ...(info.productId ? { productId: info.productId } : {}), ...look(info) } : {}),
      title: line.title, quantity: line.quantity, unitPrice: line.unitPrice }; }),
  vouchers: value.vouchers.map(voucher => ({ code: voucher.code, status: voucher.status })),
  ...(value.promotions?.length ? { promotions: value.promotions.map(promotion => ({ code: promotion.code, title: promotion.title, amount: promotion.amount })) } : {}) });

// After a search that finds nothing the model must report it, not retry: every retry would add another card to the chat.
export const NO_MATCH_NOTICE = 'No product matched. This shop does not sell it. Tell the shopper that and stop: do not search again with other words or synonyms and do not suggest other products unless the shopper asks. The shopping card has its own search box.';
// A search with a price bound that finds nothing: the shop may well sell the item, only not in that price range.
export const NO_PRICE_MATCH_NOTICE = 'No product matched that price. The shop may sell the item at other prices. Tell the shopper that nothing was found in that price range and stop: do not search again with other words, and offer another price range only if the shopper asks.';
export const productsView = (value: readonly ItemLike[] | { groups: { query: string; items: ItemLike[] }[]; notice?: string }): View => {
  if (!('groups' in value)) return { v: 1, kind: 'products', items: value.map(item), ...(value.length ? {} : { notice: NO_MATCH_NOTICE }) };
  const unique = new Map<string, ItemLike>();
  const groups = value.groups.map(group => ({ query: group.query,
    itemIds: group.items.map(entry => { if (!unique.has(entry.id)) unique.set(entry.id, entry); return entry.id; }) }));
  return { v: 1, kind: 'products', items: [...unique.values()].map(item), groups, ...(unique.size ? {} : { notice: value.notice ?? NO_MATCH_NOTICE }) };
};
export const productView = (value: ItemLike): View => ({ v: 1, kind: 'product', item: item(value) });
// The core returns validated retailer records typed as plain objects; these builders narrow them (and copy only the shown fields).
export const cartView = (raw: unknown, lines?: ReadonlyMap<string, LineInfo>): View => ({ v: 1, kind: 'cart', cart: cart(raw as CartLike, lines) });
export const checkoutView = (raw: unknown, lines?: ReadonlyMap<string, LineInfo>): View => {
  const value = raw as { checkout: CheckoutLike; order?: { id: string; stage?: string; code?: string; shippingFee?: number; total?: number } };
  const seller = value.checkout.seller;
  return { v: 1, kind: 'checkout',
    checkout: { id: value.checkout.id, status: value.checkout.status, total: value.checkout.total, currency: value.checkout.currency,
      expiresAt: value.checkout.expiresAt, ...(value.checkout.continueUrl ? { continueUrl: value.checkout.continueUrl } : {}),
      ...(value.checkout.payOnDelivery ? { payOnDelivery: true } : {}),
      ...(seller ? { seller: { id: seller.id, name: seller.name } } : {}) },
    ...(value.checkout.cart ? { cart: cart(value.checkout.cart, lines) } : {}),
    ...(value.order ? { order: { id: String(value.order.id), ...(value.order.stage ? { stage: value.order.stage } : {}),
      ...(value.order.code ? { code: value.order.code } : {}), ...(value.order.shippingFee === undefined ? {} : { shippingFee: value.order.shippingFee }),
        // The shop may have lowered it since the checkout.
        ...(value.order.total === undefined ? {} : { total: value.order.total }) } } : {}) };
};
// Mutation and recovery results: show the cart or checkout when the retailer confirmed one, otherwise a short state line.
type OperationLike = { state?: string; outcome?: unknown; more?: { state?: string; outcome?: unknown }[] };
export const operationView = (value: OperationLike, lines?: ReadonlyMap<string, LineInfo>): View => {
  const outcome = value.outcome as { status?: string; error?: string; cart?: CartLike; checkout?: CheckoutLike & { cart?: CartLike } } | null | undefined;
  if (outcome?.status === 'succeeded' && outcome.checkout && value.more?.length) {
    const all = [value, ...value.more];
    const done = all.map(entry => entry.outcome as { status?: string; error?: string; checkout?: CheckoutLike & { cart?: CartLike } } | null | undefined)
      .filter(entry => entry?.status === 'succeeded' && entry.checkout);
    const failed = all.find(entry => entry.state !== 'succeeded');
    const error = failed ? (failed.outcome as { error?: string } | null)?.error ?? failed.state : undefined;
    // Still kind 'checkout' (the first seller), so any copy of the view a host has cached can show it; checkouts adds every seller.
    const views = done.map(entry => checkoutView({ checkout: entry!.checkout! }, lines) as { checkout: unknown; cart?: unknown });
    return { ...views[0]!, checkouts: views.map(view => ({ checkout: view.checkout, ...(view.cart ? { cart: view.cart } : {}) })),
      ...(error ? { error } : {}) } as View;
  }
  if (outcome?.status === 'succeeded' && outcome.cart) return cartView(outcome.cart, lines);
  if (outcome?.status === 'succeeded' && outcome.checkout) return checkoutView({ checkout: outcome.checkout }, lines);
  return { v: 1, kind: 'status', state: value.state ?? 'unknown', ...(outcome?.error ? { error: outcome.error } : {}) };
};

// Cart lines carry the retailer's variant id, while replace_cart takes canonical catalog ids. These builders resolve the
// mapping (and the offer facts that draw each line) so the view can edit quantities directly. A failed lookup only drops
// them: the cart still renders and the view falls back to asking the model for edits.
export type CatalogLineLookup = (retailerIds: string[]) => Promise<ReadonlyMap<string, LineInfo>>;
export const enrichedViews = (lookup: CatalogLineLookup) => {
  const idsFor = async (value: CartLike | undefined) => {
    if (!value?.items?.length) return undefined;
    try { return await lookup(value.items.map(line => line.variantId)); } catch { return undefined; }
  };
  return {
    cartView: async (raw: unknown): Promise<View> => cartView(raw, await idsFor(raw as CartLike)),
    operationView: async (value: OperationLike): Promise<View> => {
      const carts = [value, ...(value.more ?? [])].map(entry => {
        const outcome = entry.outcome as { cart?: CartLike; checkout?: { cart?: CartLike } } | null | undefined;
        return outcome?.cart ?? outcome?.checkout?.cart; }).filter((cart): cart is CartLike => Boolean(cart));
      return operationView(value, await idsFor(carts.length ? { ...carts[0]!, items: carts.flatMap(cart => cart.items) } : undefined));
    },
    checkoutView: async (raw: unknown): Promise<View> => checkoutView(raw, await idsFor((raw as { checkout: CheckoutLike }).checkout.cart)),
  };
};
