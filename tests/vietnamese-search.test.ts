import test from 'node:test';
import assert from 'node:assert/strict';
import { mapItem, searchableText } from '../packages/contracts/catalog.ts';
import { marketplaceRetailerItems } from '../packages/contracts/retailer-fixture.ts';
import { shopData } from '../packages/contracts/shop-demo-data.ts';
import { matchesSearch, parseCatalogQuery } from '../packages/contracts/search.ts';

const texts = marketplaceRetailerItems().map(row => mapItem(row)).map(item => ({ id: item.productId, price: item.priceMinor, text: searchableText(item) }));
const shops = shopData('https://store.example').flatMap(shop => shop.items(1)).map(row => mapItem(row)).map(item => ({ id: item.title, price: item.priceMinor, text: searchableText(item) }));
const find = (query: string, from = texts) => {
  const { terms, min = 0, max = Infinity } = parseCatalogQuery(query);
  return [...new Set(from.filter(row => row.price >= min && row.price <= max && matchesSearch(row.text, terms)).map(row => row.id))].sort();
};

test('a Vietnamese query finds what its English equivalent finds, with or without accents', () => {
  for (const [vietnamese, unaccented, english] of [
    ['áo thun', 'ao thun', 'tee'], ['áo', 'ao', 'tops'], ['quần', 'quan', 'bottoms'], ['giày', 'giay', 'shoes'], ['tất', 'tat', 'socks'],
    ['quần jean đen', 'quan jean den', 'black jeans'], ['chân váy', 'chan vay', 'skirt'], ['áo khoác bò', 'ao khoac bo', 'denim-jacket'],
    ['áo hoodie xám', 'ao hoodie xam', 'grey hoodie'], ['dép', 'dep', 'sandals'], ['ba lô', 'ba lo', 'backpack'], ['kính râm', 'kinh ram', 'sunglasses'],
    ['đồng hồ', 'dong ho', 'watch'], ['áo thun đỏ', 'ao thun do', 'red tee'], ['váy đi biển', 'vay di bien', 'beach dresses'],
    ['áo thun dưới 150k', 'ao thun duoi 150k', 'tee under 150k'], ['áo thun từ 100k đến 200k', 'ao thun tu 100k den 200k', 'tee from 100k to 200k'],
    ['tìm cho tôi áo mưa', 'tim cho toi ao mua', 'raincoat'],
  ] as const) {
    const expected = find(english);
    assert(expected.length > 0, english);
    assert.deepEqual(find(vietnamese), expected, vietnamese);
    assert.deepEqual(find(unaccented), expected, unaccented);
  }
});

test('words that only differ by accents stay different', () => {
  assert.deepEqual(find('đồ đi biển'), find('beach')); // things, not red
  assert.deepEqual(find('áo đẹp'), find('áo')); // pretty, not sandals
  assert.deepEqual(find('áo đẹp cho nữ'), find('áo nữ'));
  assert.notDeepEqual(find('áo đen'), find('áo'));
  assert.deepEqual(find('áo cho bé'), [], 'a child is not beige, and this catalog has nothing for children');
});

test('a shirt is not a tee, a jacket query finds every kind of jacket, and nonsense finds nothing', () => {
  assert.deepEqual(find('áo sơ mi'), ['shirt-08', 'shirt-09', 'shirt-10']);
  assert.deepEqual(find('áo khoác'), ['blazer-01', 'coat-01', 'jacket-01', 'jacket-02', 'jacket-03', 'jacket-04', 'jacket-05']);
  assert.deepEqual(find('tủ lạnh'), []);
});

test('shops that write Vietnamese titles are found by the same words', () => {
  for (const query of ['áo thun', 'áo thun đen', 'áo polo', 'quần short', 'áo sơ mi', 'tai nghe', 'bình giữ nhiệt', 'kem chống nắng', 'bộ chăm sóc da', 'ly cà phê', 'điện thoại', 'bộ đồ ăn trưa', 'bình nước thể thao'])
    assert(find(query, shops).length > 0, query);
});
