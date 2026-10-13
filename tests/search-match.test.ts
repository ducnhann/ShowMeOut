import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesSearch, searchTerms, wordStartPattern } from '../packages/contracts/search.ts';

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

test('the SQL pattern anchors on a word start and escapes LIKE wildcards', () => {
  assert.equal(wordStartPattern('ao'), '% ao%');
  assert.equal(wordStartPattern('50%_'), '% 50\\%\\_%');
});
