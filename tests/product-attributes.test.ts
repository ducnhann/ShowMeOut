import assert from 'node:assert/strict';
import test from 'node:test';
import { mapItem, searchableText } from '../packages/contracts/catalog.ts';
import { marketplaceRetailerItems } from '../packages/contracts/retailer-fixture.ts';
import { audiences, occasions, productAttributes, seasons } from '../packages/contracts/taxonomy.ts';
import { shopCategoryNames } from '../packages/contracts/product-art.ts';
import { matchesSearch, searchTerms } from '../packages/contracts/search.ts';
import { summarizeShop } from '../apps/demo-client/shop-overview.ts';

const items = marketplaceRetailerItems('https://shop.example/');
const productIds = [...new Set(items.map(item => item.ma_san_pham))];

test('every product the shop sells states its facts, and every fact belongs to a product that exists', () => {
  assert.deepEqual(productIds.filter(id => !productAttributes[id]), [], 'products with no facts');
  assert.deepEqual(Object.keys(productAttributes).filter(id => !productIds.includes(id)), [], 'facts for a product the shop does not sell');
});

test('the facts are drawn from the closed lists and every row of the feed carries them through the mapping', () => {
  for (const [id, facts] of Object.entries(productAttributes)) {
    assert(facts.occasions.length > 0 && facts.occasions.every(value => (occasions as readonly string[]).includes(value)), `${id} occasions`);
    assert((seasons as readonly string[]).includes(facts.season) && (audiences as readonly string[]).includes(facts.audience), `${id} season/audience`);
    assert(facts.description.length >= 20, `${id} description`);
  }
  for (const item of items) {
    const mapped = mapItem(item);
    assert(mapped.attributes, `${item.ma_bien_the} lost its facts`);
    assert((shopCategoryNames as readonly string[]).includes(mapped.category!), `${item.ma_san_pham} has a category the picker does not offer`);
  }
});

test('a need finds the products made for it, and an unrelated word does not', () => {
  const found = (word: string) => new Set(items.filter(item => matchesSearch(searchableText({ ...mapItem(item), variantId: item.ma_bien_the }), searchTerms(word))).map(item => item.ma_san_pham));
  for (const id of ['swim-01', 'shoes-05', 'cap-05', 'bag-06', 'dress-04']) assert(found('beach').has(id), `${id} for the beach`);
  for (const id of ['coat-01', 'jacket-04', 'cap-04', 'gloves-01', 'scarf-01']) assert(found('winter').has(id), `${id} for winter`);
  assert(found('party').has('dress-05') && found('party').has('shoes-04'));
  assert(!found('beach').has('jacket-04') && !found('winter').has('swim-01'), 'a coat is not beachwear and swim shorts are not winter wear');
  // "men" is a short word and must match whole, so asking for men's clothes does not return everything made for women.
  assert(found('men').has('polo-01') && !found('men').has('dress-05'));
});

test('the shop overview counts what exists, drops empty categories and says plainly when there is nothing', () => {
  const page = (type: string, tags: string[], count = 1) => ({ products: [{ categories: [{ value: 'x', taxonomy: 'merchant' }, { value: type, taxonomy: 'showmeout_type' }], tags }], pagination: { total_count: count } });
  const overview = summarizeShop([
    { category: 'shoes', response: page('sandals', ['beach', 'season:hot', 'for:unisex'], 3) },
    { category: 'tops', response: { products: [], pagination: { total_count: 0 } } },
  ]);
  assert.deepEqual(overview.categories, [{ name: 'shoes', products: 3, types: [{ name: 'sandals', products: 1 }] }]);
  assert.deepEqual(overview.occasions, [{ name: 'beach', products: 1 }]);
  assert.equal(overview.total, 3);
  const empty = summarizeShop([{ category: 'tops', response: { products: [] } }]);
  assert.deepEqual(empty.categories, []);
  assert.match(empty.note, /no products/);
});
