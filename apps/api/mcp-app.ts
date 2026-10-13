import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { AppError } from '../../packages/contracts/errors.ts';
import { mcpAppHtml } from './mcp-app-view.ts';

// MCP Apps layer: one ui:// view shared by catalog, cart and checkout results. The existing tools keep their JSON text
// (the fallback for hosts without Apps support); structuredContent adds a small display-only copy for the view.
// Nothing here carries a shopping proof or ownership credential, and no view code can reach the retailer or the database.
export const MCP_APP_URI = 'ui://showmeout/shop.html';
export const MCP_APP_MIME = 'text/html;profile=mcp-app';
// The flat key is the deprecated spelling some hosts still read.
export const appToolMeta = { ui: { resourceUri: MCP_APP_URI }, 'ui/resourceUri': MCP_APP_URI };

export function registerMcpApp(server: McpServer) {
  const ui = { prefersBorder: true, csp: { connectDomains: [], resourceDomains: [] } };
  server.registerResource('showmeout-shop-view', MCP_APP_URI, {
    title: 'ShowMeOut shopping view',
    description: 'Product cards, cart and checkout handoff for the synthetic ShowMeOut retailer.',
    mimeType: MCP_APP_MIME, _meta: { ui },
  }, async uri => ({ contents: [{ uri: uri.href, mimeType: MCP_APP_MIME, text: mcpAppHtml, _meta: { ui } }] }));
}

type View = Record<string, unknown>;

// Every tool returns its full result as JSON text: that is what the model reads and what hosts without Apps show.
// structuredContent is the display-only copy for the view (MCP Apps keeps it out of model context). Failures carry
// only an error code; onError lets the request log record it without the arguments.
export const toolResult = (fallback: string, onError?: (code: string) => void) =>
  async <T>(run: () => Promise<T>, view?: (value: T) => View | Promise<View>) => {
    try { const value = await run(); return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], ...(view ? { structuredContent: await view(value) } : {}) }; }
    catch (error) {
      const code = error instanceof AppError ? error.code : fallback; onError?.(code);
      return { isError: true, content: [{ type: 'text' as const, text: code }] };
    }
  };

// Declared outputSchema of every tool linked to the view: the union of the view kinds below. The SDK checks each
// successful structuredContent against it, so a builder drifting from this contract fails loudly instead of rendering wrong.
// Offer facts are optional: productId groups the offers (size, colour, seller) of one product into one card.
const itemOutput = z.object({ id: z.string(), title: z.string(), priceMinor: z.number().nullable(), currency: z.string(),
  availability: z.string(), snapshotFresh: z.boolean(), productId: z.string().optional(), productTitle: z.string().optional(),
  options: z.object({ size: z.string().optional(), color: z.string().optional() }).optional(),
  seller: z.object({ id: z.string(), name: z.string() }).optional(),
  delivery: z.object({ feeMinor: z.number().nullable(), minDays: z.number(), maxDays: z.number() }).optional() });
const cartOutput = z.object({ id: z.string(), status: z.string(), revision: z.number(), currency: z.string(),
  subtotal: z.number(), discount: z.number(), total: z.number(),
  // catalogId is the canonical catalog id the view needs to send replace_cart; absent when it could not be resolved.
  items: z.array(z.object({ variantId: z.string(), catalogId: z.string().optional(), title: z.string(), quantity: z.number(), unitPrice: z.number() })),
  vouchers: z.array(z.object({ code: z.string(), status: z.string() })),
  // Automatic bundle promotions the retailer applied; they are part of discount.
  promotions: z.array(z.object({ code: z.string(), title: z.string(), amount: z.number() })).optional() });
export const viewOutputSchema = z.object({
  v: z.literal(1), kind: z.enum(['products', 'product', 'cart', 'checkout', 'status']),
  items: z.array(itemOutput).optional(),
  // A multi-query search: items holds each product once, groups list them per query in result order.
  groups: z.array(z.object({ query: z.string(), itemIds: z.array(z.string()) })).optional(),
  item: itemOutput.optional(),
  // kind 'cart' without cart: the session has no open cart (get_active_cart).
  cart: cartOutput.optional(),
  checkout: z.object({ id: z.string(), status: z.string(), total: z.number(), currency: z.string(), expiresAt: z.string(),
    continueUrl: z.string().optional() }).optional(),
  order: z.object({ id: z.string() }).optional(), state: z.string().optional(), error: z.string().optional(),
});
export const viewTool = { outputSchema: viewOutputSchema, _meta: appToolMeta };
type ItemLike = { id: string; title: string; priceMinor: number | null; currency: string; availability: string; snapshotFresh: boolean;
  productId?: string; productTitle?: string; options?: { size?: string; color?: string }; seller?: { id: string; name: string };
  delivery?: { feeMinor: number | null; minDays: number; maxDays: number } };
type CartLike = { id: string; status: string; revision: number; currency: string; subtotal: number; discount: number; total: number;
  items: { variantId: string; title: string; quantity: number; unitPrice: number }[]; vouchers: { code: string; status: string }[];
  promotions?: { code: string; title: string; amount: number }[] };
type CheckoutLike = { id: string; status: string; total: number; currency: string; expiresAt: string; continueUrl?: string; orderId?: string };

const item = (value: ItemLike) => ({ id: value.id, title: value.title, priceMinor: value.priceMinor, currency: value.currency,
  availability: value.availability, snapshotFresh: value.snapshotFresh,
  ...(value.productId ? { productId: value.productId } : {}), ...(value.productTitle ? { productTitle: value.productTitle } : {}),
  ...(value.options ? { options: { ...(value.options.size ? { size: value.options.size } : {}), ...(value.options.color ? { color: value.options.color } : {}) } } : {}),
  ...(value.seller ? { seller: { id: value.seller.id, name: value.seller.name } } : {}),
  ...(value.delivery ? { delivery: { feeMinor: value.delivery.feeMinor, minDays: value.delivery.minDays, maxDays: value.delivery.maxDays } } : {}) });
const cart = (value: CartLike, catalogIds?: ReadonlyMap<string, string>) => ({ id: value.id, status: value.status, revision: value.revision, currency: value.currency,
  subtotal: value.subtotal, discount: value.discount, total: value.total,
  items: value.items.map(line => ({ variantId: line.variantId, ...(catalogIds?.has(line.variantId) ? { catalogId: catalogIds.get(line.variantId)! } : {}),
    title: line.title, quantity: line.quantity, unitPrice: line.unitPrice })),
  vouchers: value.vouchers.map(voucher => ({ code: voucher.code, status: voucher.status })),
  ...(value.promotions?.length ? { promotions: value.promotions.map(promotion => ({ code: promotion.code, title: promotion.title, amount: promotion.amount })) } : {}) });

export const productsView = (value: readonly ItemLike[] | { groups: { query: string; items: ItemLike[] }[] }): View => {
  if (!('groups' in value)) return { v: 1, kind: 'products', items: value.map(item) };
  const unique = new Map<string, ItemLike>();
  const groups = value.groups.map(group => ({ query: group.query,
    itemIds: group.items.map(entry => { if (!unique.has(entry.id)) unique.set(entry.id, entry); return entry.id; }) }));
  return { v: 1, kind: 'products', items: [...unique.values()].map(item), groups };
};
export const productView = (value: ItemLike): View => ({ v: 1, kind: 'product', item: item(value) });
// The core returns validated retailer records typed as plain objects; these builders narrow them (and copy only the shown fields).
export const cartView = (raw: unknown, catalogIds?: ReadonlyMap<string, string>): View => ({ v: 1, kind: 'cart', cart: cart(raw as CartLike, catalogIds) });
export const checkoutView = (raw: unknown): View => {
  const value = raw as { checkout: CheckoutLike; order?: { id: string } };
  return { v: 1, kind: 'checkout',
    checkout: { id: value.checkout.id, status: value.checkout.status, total: value.checkout.total, currency: value.checkout.currency,
      expiresAt: value.checkout.expiresAt, ...(value.checkout.continueUrl ? { continueUrl: value.checkout.continueUrl } : {}) },
    ...(value.order ? { order: { id: String(value.order.id) } } : {}) };
};
// Mutation and recovery results: show the cart or checkout when the retailer confirmed one, otherwise a short state line.
export const operationView = (value: { state?: string; outcome?: unknown }, catalogIds?: ReadonlyMap<string, string>): View => {
  const outcome = value.outcome as { status?: string; error?: string; cart?: CartLike; checkout?: CheckoutLike & { cart?: CartLike } } | null | undefined;
  if (outcome?.status === 'succeeded' && outcome.cart) return cartView(outcome.cart, catalogIds);
  if (outcome?.status === 'succeeded' && outcome.checkout) return checkoutView({ checkout: outcome.checkout });
  return { v: 1, kind: 'status', state: value.state ?? 'unknown', ...(outcome?.error ? { error: outcome.error } : {}) };
};

// Cart lines carry the retailer's variant id, while replace_cart takes canonical catalog ids. These builders resolve the
// mapping so the view can edit quantities directly. A failed lookup only drops catalogId: the cart still renders and the
// view falls back to asking the model for edits.
export type CatalogIdLookup = (retailerIds: string[]) => Promise<ReadonlyMap<string, string>>;
export const enrichedViews = (lookup: CatalogIdLookup) => {
  const idsFor = async (value: CartLike | undefined) => {
    if (!value?.items?.length) return undefined;
    try { return await lookup(value.items.map(line => line.variantId)); } catch { return undefined; }
  };
  return {
    cartView: async (raw: unknown): Promise<View> => cartView(raw, await idsFor(raw as CartLike)),
    operationView: async (value: { state?: string; outcome?: unknown }): Promise<View> =>
      operationView(value, await idsFor((value.outcome as { cart?: CartLike } | null | undefined)?.cart)),
  };
};
