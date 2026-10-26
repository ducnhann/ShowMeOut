import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesSearch, mergeBounds, parsePriceQuery, searchTerms, wordStartPattern, wordStartRegex } from '../packages/contracts/search.ts';

const found = (text: string, query: string) => matchesSearch(text, searchTerms(query));

test('search matches the start of a word, so a seller code inside a variant id is not a product match', () => {
  assert(found('basic polo shirt white m polo-03-white-m~street-style', 'polo'));
  // A trousers offer from the seller "street-style": "style" occurs only inside its variant id.
  assert(!found('joggers black m jogger-01-black-m~street-style', 'style'));
  assert(!found('steel blue cap m', 'tee'));
  assert(!found('free delivery', 'live'));
});

test('every term must start a word, in any order; ids are found by their beginning', () => {
  assert(found('blue tee m shirt-01-m', 'tee blue'));
  assert(found('blue tee m shirt-01-m', 'shirt'));
  assert(!found('blue tee m shirt-01-m', 'tee red'));
  assert(found('blue tee m shirt-01-m', 'shirt-01'));
  assert(!found('blue tee m shirt-01-m', '01'));
  assert(found('anything at all', ''));
});

test('the SQL pattern anchors on a word start (a whole word when short) and escapes LIKE wildcards', () => {
  assert.equal(wordStartPattern('tee'), '% tee %');
  assert.equal(wordStartPattern('jeans'), '% jeans%');
  assert.equal(wordStartPattern('50%_'), '% 50\\%\\_%');
});

test('a short term is a whole word: "red" is red, not reduced', () => {
  assert(found('reduced price tee m', 'red') === false);
  assert(found('red tee m', 'red'));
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
    // The same bounds in English.
    ['tee over 200k', 'tee', 200000, undefined],
    ['jeans under 300 thousand', 'jeans', undefined, 300000],
    ['tee price above 150,000', 'tee', 150000, undefined],
    ['tee from 100k to 250k', 'tee', 100000, 250000],
    ['tee between 100k and 250k', 'tee', 100000, 250000],
    ['black jeans less than 1.5 million', 'black jeans', undefined, 1500000],
    ['tee at most 200', 'tee', undefined, 200000],
    ['tee 200k or more', 'tee', 200000, undefined],
    ['tee cheaper than 200k', 'tee', undefined, 200000],
    ['jeans colour black', 'jeans black', undefined, undefined],
    ['dress up to 1,200,000 vnd', 'dress', undefined, 1200000],
  ];
  for (const [query, text, min, max] of cases) assert.deepEqual(parsePriceQuery(query), { text, ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) }, query);
  assert.deepEqual(mergeBounds({ text: '', min: 200000 }, { min: 100000, max: 500000 }), { min: 200000, max: 500000 });
});

test('a plural finds the singular, a short word finds an id that starts with it, and a term finds its category', () => {
  assert(found('black skirt m skirt-01-m', 'skirts'));
  assert(found('floral dress m dress-01-m', 'dresses'));
  assert(found('laptop backpack black one size bag-03-black-one-size', 'bags'));
  assert(found('laptop backpack black one size bag-03-black-one-size', 'bag'));
  assert(found('ribbed tank top white s tank-01-white-s cat:tops', 'tops'));
  assert(found('running shoes black 40 shoes-02-black-40 cat:shoes', 'shoe'));
  assert(!found('reduced price tee m', 'reds'));
  assert(!found('blue tee m cat:tops', 'cat'));
  assert(!found('blue tee m cat:tops', 'top'), 'a category is found by its own name only');
});

test('the SQL regular expression has the same alternatives and escapes regex characters', () => {
  assert.equal(wordStartRegex('tee'), ' (?:tee[ -]|cat:tee[ -])');
  assert.equal(wordStartRegex('skirts'), ' (?:skirts|skirt|cat:skirts[ -])');
  assert.equal(wordStartRegex('a.b'), ' (?:a\\.b[ -]|cat:a\\.b[ -])');
  for (const [text, term] of [['blue tee m', 'tee'], ['black skirt m', 'skirts'], ['x bag-03-black', 'bag'], ['x cat:tops', 'tops']] as const)
    assert(new RegExp(wordStartRegex(term)).test(' ' + text + ' '), term);
  assert(!new RegExp(wordStartRegex('red')).test(' reduced price '));
});
