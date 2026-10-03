// Authored independently from the future server/client translators.
export const handoff = {
  ucp: {
    version: '2026-08-25', status: 'success', payment_handlers: {},
    capabilities: { 'dev.ucp.shopping.checkout': [{ version: '2026-08-25' }] },
  },
  id: 'checkout-synthetic-1', status: 'requires_escalation', currency: 'VND',
  line_items: [{ id: 'line-1', item: { id: 'sku-shirt-m', title: 'Áo thun xanh', price: 150000 }, quantity: 1,
    totals: [{ type: 'subtotal', amount: 150000 }, { type: 'total', amount: 150000 }] }],
  totals: [{ type: 'subtotal', amount: 150000 }, { type: 'total', amount: 150000 }],
  links: [{ type: 'privacy_policy', url: 'https://retailer.example/privacy' }, { type: 'terms_of_service', url: 'https://retailer.example/terms' }],
  continue_url: 'https://retailer.example/checkout/continue',
  expires_at: '2026-09-18T12:30:00Z',
  messages: [{ type: 'error', code: 'buyer_review_required', content: 'Vui lòng xác nhận tại cửa hàng.', severity: 'requires_buyer_review' }],
};
export const completed = {
  ...handoff, status: 'completed', messages: [],
  order: { id: 'order-synthetic-1', permalink_url: 'https://retailer.example/orders/order-synthetic-1' },
};
export const canceled = { ...handoff, status: 'canceled', messages: [] };
export const discountedCart = {
  ucp: { version: '2026-08-25', status: 'success', capabilities: {
    'dev.ucp.shopping.cart': [{ version: '2026-08-25' }], 'dev.ucp.shopping.discount': [{ version: '2026-08-25' }],
  } },
  id: 'cart-independent-1', currency: 'VND',
  line_items: [{ id: 'line-1', item: { id: 'variant-independent-m', title: 'Áo thun xanh M', price: 150000 }, quantity: 1,
    totals: [{ type: 'subtotal', amount: 150000 }, { type: 'total', amount: 150000 }] }],
  totals: [{ type: 'subtotal', amount: 150000 }, { type: 'discount', amount: -15000 }, { type: 'total', amount: 135000 }],
  discounts: { codes: ['SAVE10', 'SALE10'], applied: [{ code: 'SAVE10', title: 'SAVE10', amount: 15000 }] },
  messages: [{ type: 'warning', code: 'discount_code_not_applied', content: 'SALE10 was rejected.' }],
};

const catalogMetadata = (capability: string) => ({
  version: '2026-08-25', status: 'success', capabilities: { [capability]: [{ version: '2026-08-25' }] },
});
const catalogProduct = {
  id: 'product-blue-shirt', title: 'Áo thun xanh', description: { plain: 'Áo thun xanh' },
  price_range: { min: { amount: 150000, currency: 'VND' }, max: { amount: 150000, currency: 'VND' } },
  variants: [{ id: 'variant-blue-shirt-m', sku: 'shirt-01-M', title: 'Áo thun xanh M',
    description: { plain: 'Áo thun xanh M' }, price: { amount: 150000, currency: 'VND' },
    availability: { available: true, status: 'in_stock' } }],
};
export const catalogSearchResponseFixture = {
  ucp: catalogMetadata('dev.ucp.shopping.catalog.search'), products: [catalogProduct],
  pagination: { has_next_page: false, total_count: 1 },
};
export const catalogLookupResponseFixture = {
  ucp: catalogMetadata('dev.ucp.shopping.catalog.lookup'),
  products: [{ ...catalogProduct, variants: [{ ...catalogProduct.variants[0], inputs: [{ id: 'shirt-01-M', match: 'exact' }] }] }],
};
export const catalogProductResponseFixture = {
  ucp: catalogMetadata('dev.ucp.shopping.catalog.lookup'), product: catalogProduct,
};

