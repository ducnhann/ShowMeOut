import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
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
type ItemLike = { id: string; title: string; priceMinor: number | null; currency: string; availability: string; snapshotFresh: boolean };
type CartLike = { id: string; status: string; revision: number; currency: string; subtotal: number; discount: number; total: number;
  items: { variantId: string; title: string; quantity: number; unitPrice: number }[]; vouchers: { code: string; status: string }[] };
type CheckoutLike = { id: string; status: string; total: number; currency: string; expiresAt: string; continueUrl?: string; orderId?: string };

const item = (value: ItemLike) => ({ id: value.id, title: value.title, priceMinor: value.priceMinor, currency: value.currency,
  availability: value.availability, snapshotFresh: value.snapshotFresh });
const cart = (value: CartLike) => ({ id: value.id, status: value.status, revision: value.revision, currency: value.currency,
  subtotal: value.subtotal, discount: value.discount, total: value.total,
  items: value.items.map(line => ({ variantId: line.variantId, title: line.title, quantity: line.quantity, unitPrice: line.unitPrice })),
  vouchers: value.vouchers.map(voucher => ({ code: voucher.code, status: voucher.status })) });

export const productsView = (items: readonly ItemLike[]): View => ({ v: 1, kind: 'products', items: items.map(item) });
export const productView = (value: ItemLike): View => ({ v: 1, kind: 'product', item: item(value) });
// The core returns validated retailer records typed as plain objects; these builders narrow them (and copy only the shown fields).
export const cartView = (raw: unknown): View => ({ v: 1, kind: 'cart', cart: cart(raw as CartLike) });
export const checkoutView = (raw: unknown): View => {
  const value = raw as { checkout: CheckoutLike; order?: { id: string } };
  return { v: 1, kind: 'checkout',
    checkout: { id: value.checkout.id, status: value.checkout.status, total: value.checkout.total, currency: value.checkout.currency,
      expiresAt: value.checkout.expiresAt, ...(value.checkout.continueUrl ? { continueUrl: value.checkout.continueUrl } : {}) },
    ...(value.order ? { order: { id: String(value.order.id) } } : {}) };
};
// Mutation and recovery results: show the cart or checkout when the retailer confirmed one, otherwise a short state line.
export const operationView = (value: { state?: string; outcome?: unknown }): View => {
  const outcome = value.outcome as { status?: string; error?: string; cart?: CartLike; checkout?: CheckoutLike & { cart?: CartLike } } | null | undefined;
  if (outcome?.status === 'succeeded' && outcome.cart) return cartView(outcome.cart);
  if (outcome?.status === 'succeeded' && outcome.checkout) return checkoutView({ checkout: outcome.checkout });
  return { v: 1, kind: 'status', state: value.state ?? 'unknown', ...(outcome?.error ? { error: outcome.error } : {}) };
};
