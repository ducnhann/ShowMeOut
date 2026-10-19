import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesSearch, mergeBounds, parsePriceQuery, searchTerms, wordStartPattern } from '../packages/contracts/search.ts';

const found = (text: string, query: string) => matchesSearch(text, searchTerms(query));

test('search matches the start of a word, so a seller code inside a variant id is not a product match', () => {
  assert(found('ao polo basic trang m polo-03-trang-m~tiem-ao-pho', 'ao'));
  // A trousers offer from the seller "tiem-ao-pho": "ao" occurs only inside its variant id.
  assert(!found('quan jogger den m jogger-01-den-m~tiem-ao-pho', 'ao'));
  assert(!found('quan jean cao cap m', 'ao'));
  assert(!found('giao hang nhanh', 'ao'));
});

test('every term must start a word, in any order; ids are found by their beginning', () => {
  assert(found('ao thun xanh m shirt-01-m', 'thun xanh'));
  assert(found('ao thun xanh m shirt-01-m', 'xanh ao'));
  assert(!found('ao thun xanh m shirt-01-m', 'thun do'));
  assert(found('ao thun xanh m shirt-01-m', 'shirt-01'));
  assert(!found('ao thun xanh m shirt-01-m', '01'));
  assert(found('anything at all', ''));
});

test('the SQL pattern anchors on a word start (a whole word when short) and escapes LIKE wildcards', () => {
  assert.equal(wordStartPattern('ao'), '% ao %');
  assert.equal(wordStartPattern('quan'), '% quan%');
  assert.equal(wordStartPattern('50%_'), '% 50\\%\\_%');
});

test('a short term is a whole word: "den" is black, not denim', () => {
  assert(found('ao khoac denim xanh denim m', 'den') === false);
  assert(found('quan jean den m', 'den'));
});

test('a price condition in the query becomes a bound, not a search word', () => {
  const cases: [string, string, number | undefined, number | undefined][] = [
    ['ao tren 200k', 'ao', 200000, undefined],
    ['quan duoi 300 nghin', 'quan', undefined, 300000],
    ['ao thun gia tren 150.000', 'ao thun', 150000, undefined],
    ['ao tu 100k den 250k', 'ao', 100000, 250000],
    ['quan den 100-300k', 'quan den', 100000, 300000],
    ['quan den duoi 1,5 trieu', 'quan den', undefined, 1500000],
    ['ao khong qua 200', 'ao', undefined, 200000],
    ['ao 200k tro len', 'ao', 200000, undefined],
    ['ao re hon 200k', 'ao', undefined, 200000],
    ['ao dat hon 200k', 'ao', 200000, undefined],
    ['quan mau den', 'quan den', undefined, undefined],
    ['ao tren 200 nghin dong', 'ao', 200000, undefined],
    ['ao gia khoang tren 200k', 'ao', 200000, undefined],
    ['tu quan ao', 'tu quan ao', undefined, undefined],
    ['ao shirt-01', 'ao shirt-01', undefined, undefined],
  ];
  for (const [query, text, min, max] of cases) assert.deepEqual(parsePriceQuery(query), { text, ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) }, query);
  assert.deepEqual(mergeBounds({ text: '', min: 200000 }, { min: 100000, max: 500000 }), { min: 200000, max: 500000 });
});
