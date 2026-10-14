import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { catalogGroups, renderShoppingPage, shoppingScript } from '../apps/demo-client/shopping-view.ts';
import { catalogSearchResponseFixture as found, handoff } from '../packages/contracts/ucp/fixtures.ts';

test('hosted handoff preserves the shop with safe announced tab navigation', () => {
  const page = renderShoppingPage([], 'csrf', false, true, {checkout:{body:handoff}});
  const link = page.match(/<a href="\/shopping\/handoff\/[^\"]+"[^>]*>/)?.[0];
  assert(link);assert.match(link,/target="_blank"/);assert.match(link,/rel="noopener noreferrer"/);
  assert.match(page,/new tab/);assert.match(page,/Ctrl\+W/);assert.match(page,/then refresh retailer status/);
  assert(!page.includes(handoff.continue_url));
});

test('script handles already failed and late images with one fallback attempt', () => {
  class Image {
    dataset: Record<string, string> = {};
    assignments: string[] = [];
    constructor(public complete: boolean, public naturalWidth: number) {}
    set src(value: string) { this.assignments.push(value); }
  }
  const early = new Image(true, 0), late = new Image(false, 0), loaded = new Image(true, 160);
  const listeners = new Map<string, (event: { target: Image }) => void>();
  runInNewContext(shoppingScript, { HTMLImageElement: Image, document: {
    getElementById: () => null, querySelectorAll: (selector: string) => selector === 'img' ? [early, late, loaded] : [],
    addEventListener: (name: string, handler: (event: { target: Image }) => void) => listeners.set(name, handler),
  } });
  assert.deepEqual(early.assignments, ['/assets/product-placeholder.svg']);
  assert.deepEqual(late.assignments, []); assert.deepEqual(loaded.assignments, []);
  listeners.get('error')!({ target: late });
  assert.deepEqual(late.assignments, ['/assets/product-placeholder.svg']);
  listeners.get('error')!({ target: early }); listeners.get('error')!({ target: late });
  assert.equal(early.assignments.length, 1); assert.equal(late.assignments.length, 1);
});

export const presentationFixture = () => {
  const product = structuredClone(found.products[0]!);
  product.id = '11111111-1111-4111-8111-111111111111';
  product.title = 'Blue shirt <script>evil()</script>';
  const variants = [
    { ...product.variants[0]!, id: '22222222-2222-4222-8222-222222222222', options: [{ name: 'size', label: 'M' }, { name: 'color', label: 'xanh' }],
      seller: { name: 'Shop A' }, metadata: { showmeout: { category: 'ao', snapshotFresh: true, delivery: { feeMinor: 20000, minDays: 2, maxDays: 4 } } } },
    { ...product.variants[0]!, id: '33333333-3333-4333-8333-333333333333', options: [{ name: 'size', label: 'L' }, { name: 'color', label: 'đen' }],
      seller: { name: 'Shop B' }, availability: { available: false, status: 'out_of_stock' } },
  ];
  return { ...found, products: [{ ...product, variants }] };
};

test('presentation preserves exact variants/options/sellers and keeps estimates separate', () => {
  const groups = catalogGroups([{ query: 'shirt', response: presentationFixture() }]);
  const variants = groups[0]!.products[0]!.variants;
  assert.equal(variants[0]!.id, '22222222-2222-4222-8222-222222222222');
  assert.equal(variants[0]!.price?.amount, 150000);
  assert.equal(variants[0]!.price?.currency, 'VND');
  assert.equal(variants[0]!.seller, 'Shop A');
  assert.deepEqual(variants[0]!.options, [{ name: 'size', label: 'M' }, { name: 'color', label: 'xanh' }]);
  assert.equal(variants[0]!.selectable, true); assert.equal(variants[1]!.selectable, false);
  assert.equal(variants.some(variant => variant.options.some(option => option.label === 'XL')), false);
  assert.deepEqual(variants[0]!.delivery, { feeMinor: 20000, minDays: 2, maxDays: 4 });
});

test('one compact grouped block escapes data, uses local artwork and no private/remote image', () => {
  const response = presentationFixture();
  Object.assign(response, { continue_url: 'PRIVATE_CAPABILITY', buyer: 'PRIVATE_BUYER' });
  Object.assign(response.products[0]!, { media: [{ type: 'image', url: 'https://evil.example/private?token=IMAGE_TOKEN' }] });
  const page = renderShoppingPage([{ role: 'model', text: '<img onerror=evil()>', results: [{ query: 'shirt', response }, { query: 'coat', response }] }], 'csrf-form-value', false, true);
  assert.equal((page.match(/id="shop-block"/g) ?? []).length, 1);
  assert.match(page, /&lt;img/); assert.doesNotMatch(page, /<script>evil|PRIVATE_CAPABILITY|PRIVATE_BUYER|IMAGE_TOKEN/);
  assert.match(page, /\/assets\/product-art.svg/); assert.match(shoppingScript, /product-placeholder.svg/);
  assert.match(page, /name="prompt"/); assert.match(page, /name="csrf"/);
});

test('missing data stays absent and unknown extension metadata is not trusted', () => {
  const product = found.products[0]!;
  const { availability, ...withoutAvailability } = product.variants[0]!;
  const response = { ...found, products: [{ ...product, variants: [{ ...withoutAvailability,
    metadata: { showmeout: { delivery: { feeMinor: 'free', minDays: -1, maxDays: 1 } } } }] }] };
  const variant = catalogGroups([{ query: 'shirt', response }])[0]!.products[0]!.variants[0]!;
  assert.equal(variant.selectable, false); assert.equal(variant.delivery, undefined);
  assert.equal(variant.seller, undefined); assert.deepEqual(variant.options, []);
});
