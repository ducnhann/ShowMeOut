import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ucpValidator } from '../packages/contracts/ucp/validate.ts';
import { handoff, completed, canceled, discountedCart } from '../packages/contracts/ucp/fixtures.ts';
import { requestSchema } from '../packages/contracts/ucp/commerce.ts';

const ajv = await ucpValidator();
const checkout = ajv.getSchema('https://ucp.dev/schemas/shopping/checkout.json')!;
for (const fixture of [handoff, completed, canceled]) assert(checkout(fixture), JSON.stringify(checkout.errors));
assert(!checkout({ ...handoff, currency: undefined }), 'Missing currency must fail');
assert(!checkout({ ...handoff, status: 'paid' }), 'A private state must not become a UCP status');
assert(!checkout({ ...handoff, totals: [{ type: 'total', amount: 150000 }] }), 'Missing subtotal must fail');
const discounts = ajv.getSchema('https://ucp.dev/schemas/shopping/discount.json#/$defs/dev.ucp.shopping.checkout')!;
assert(ajv.getSchema('https://ucp.dev/schemas/shopping/discount.json#/$defs/dev.ucp.shopping.cart')!(discountedCart));
assert(discounts({ ...handoff, discounts: { codes: ['DEMO'], applied: [{ title: 'Demo', amount: 10000 }] } }), JSON.stringify(discounts.errors));
assert(!discounts({ ...handoff, discounts: { codes: [15] } }), 'Composed extension validates codes');
const lookup = ajv.getSchema('https://ucp.dev/schemas/shopping/catalog_lookup.json#/$defs/get_product_request')!;
assert(lookup, 'Official product request schema exists');
const binding = JSON.parse(await readFile('packages/contracts/ucp/artifacts/services/shopping/rest.openapi.json', 'utf8'));
const required = ['/catalog/search', '/catalog/lookup', '/catalog/product', '/carts', '/carts/{id}', '/carts/{id}/cancel', '/checkout-sessions', '/checkout-sessions/{id}', '/checkout-sessions/{id}/complete', '/checkout-sessions/{id}/cancel'];
for (const route of required) assert(binding.paths[route], `Missing mandatory route ${route}`);
console.log('UCP artifact hashes, hosted-checkout response fixtures, discount composition and REST inventory passed.');
for (const kind of ['cart','checkout'] as const) for (const action of ['create','update','complete'] as const) {
  if (kind === 'cart' && action === 'complete') continue;
  for (const discount of [false,true]) ajv.compile(requestSchema(ajv, kind, action, discount));
}
console.log('Locked mutation request projections compile. Behavioral tests and actual Auth0/UCP browser acceptance are separate checks.');
