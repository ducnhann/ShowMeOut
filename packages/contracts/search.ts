import { translateAccented, translatePlain, translatedWords } from './vietnamese-search.ts';

// Catalog search matching. A term matches the start of a word of the normalized text (accents and case already removed), so
// "tee" finds "blue tee" but not the "tee" inside "street-style" (a seller code in a retailer variant id) or inside "steel".
// Words are separated by whitespace; hyphenated ids stay one word, so an id is found by its beginning ("shirt-01").
// A short term (up to three characters: "tee", "red", "cap") must be a whole word, so "red" finds a red item but not "reduced"; it
// still finds an id that begins with it and a hyphen ("bag" finds bag-03).
export const searchTerms = (normalizedQuery: string) => normalizedQuery.split(/\s+/).filter(Boolean);
const shortTerm = 3;
// A plural also finds the singular ("skirts" finds "skirt", "dresses" finds "dress", "bags" finds "bag"), and a term also finds the
// category the retailer gave a product, stored as the word "cat:<category>" ("tops" finds every top, "shoes" every pair of shoes).
type Alternative = { text: string; whole: boolean };
// A translated Vietnamese term ("vi:ao_khoac") stands for its catalog words instead.
export const searchAlternatives = (term: string): Alternative[] => {
  const translated = translatedWords(term);
  if (translated) return translated.map(text => ({ text, whole: true }));
  const stems = [term.length > 4 && term.endsWith('es') ? term.slice(0, -2) : '', term.length > 3 && term.endsWith('s') ? term.slice(0, -1) : '']
    .filter(stem => stem && stem.length >= 3);
  return [...new Set([term, ...stems])].map(text => ({ text, whole: text.length <= shortTerm })).concat({ text: 'cat:' + term, whole: true });
};
export const matchesSearch = (normalizedText: string, terms: readonly string[]) => {
  const text = ` ${normalizedText.split(/\s+/).filter(Boolean).join(' ')} `;
  return terms.every(term => new RegExp(wordStartRegex(term)).test(text));
};
// The same rule for SQL: the stored text is searched between spaces, so a pattern can anchor on the start (or the whole) of a word.
export const wordStartPattern = (term: string) => {
  const escaped = term.replace(/[\\%_]/g, '\\$&');
  return term.length <= shortTerm ? `% ${escaped} %` : `% ${escaped}%`;
};
// The same rule with its alternatives, as one regular expression per term for SQL (matched against ' ' || search_text || ' ').
export const wordStartRegex = (term: string) =>
  ' (?:' + searchAlternatives(term).map(alt => alt.text.replace(/[\\^$.|?*+()[\]{}]/g, '\\$&') + (alt.whole ? '[ -]' : '')).join('|') + ')';

// A price condition typed into the query ("tee over 200k", "jeans under 300k", "from 100k to 250k") is a bound, not a word the
// product must contain. Vietnamese phrasing ("tren 200k", "duoi 300 nghin", "tu 100k den 250k") is understood as well. The query is
// already normalized (lowercase, no accents, the Vietnamese letter d-with-stroke as plain d); VND has no fractional unit.
export type PriceQuery = { text: string; min?: number; max?: number };
const unitFactor: Record<string, number> = { k: 1e3, nghin: 1e3, ngan: 1e3, thousand: 1e3, tr: 1e6, trieu: 1e6, million: 1e6, vnd: 1, dong: 1, d: 1 };
const amount = String.raw`(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|nghin|ngan|thousand|trieu|tr|million|vnd|dong|d)?(?:\s*(?:dong|vnd|d))?(?![a-z0-9])`;
const start = String.raw`(?:^|\s)(?:gia\s+|price\s+|priced\s+)?(?:khoang\s+|tam\s+|around\s+|about\s+)?`;
const pattern = (source: string) => new RegExp(source);
const rangeFrom = pattern(String.raw`${start}(?:tu|from|between)\s+${amount}\s*(?:den|toi|to|and|-)\s*${amount}`);
const rangeDash = pattern(String.raw`(?:^|\s)${amount}\s*-\s*${amount}`);
const minBefore = pattern(String.raw`${start}(?:tren|lon hon|dat hon|cao hon|nhieu hon|it nhat|toi thieu|tu|hon|over|above|more than|at least|from)\s+${amount}`);
const minAfter = pattern(String.raw`(?:^|\s)${amount}\s*(?:tro len|tro nen|or more|and up|and above|\+)`);
const maxBefore = pattern(String.raw`${start}(?:duoi|re hon|it hon|nho hon|thap hon|khong qua|toi da|under|below|less than|cheaper than|at most|up to|no more than)\s+${amount}`);
const maxAfter = pattern(String.raw`(?:^|\s)${amount}\s*(?:tro xuong|or less|and under|and below)`);
function toVnd(digits: string, unit: string | undefined, fallbackUnit?: string) {
  const grouped = /^\d{1,3}([.,]\d{3})+$/.test(digits);
  const value = Number(grouped ? digits.replace(/[.,]/g, '') : digits.replace(',', '.'));
  const factor = unit ? unitFactor[unit]! : fallbackUnit ? unitFactor[fallbackUnit]! : grouped || value >= 1000 ? 1 : 1e3;
  return Math.round(value * factor);
}
export function parsePriceQuery(normalized: string): PriceQuery {
  let text = ` ${normalized} `;
  let min: number | undefined, max: number | undefined;
  const take = (regex: RegExp, use: (match: RegExpMatchArray) => boolean) => {
    const match = text.match(regex);
    if (!match || !use(match)) return;
    text = text.replace(match[0], ' ');
  };
  const range = (match: RegExpMatchArray) => {
    const [, from, fromUnit, to, toUnit] = match;
    const low = toVnd(from!, fromUnit, toUnit), high = toVnd(to!, toUnit, fromUnit);
    [min, max] = low <= high ? [low, high] : [high, low];
    return true;
  };
  take(rangeFrom, range);
  take(rangeDash, match => (match[2] || match[4]) ? range(match) : false);
  // Comparatives first: "re hon 200k" ("cheaper than") must not be read as the bare "hon 200k" (a minimum).
  take(maxBefore, match => { max = toVnd(match[1]!, match[2]); return true; });
  take(maxAfter, match => { max = toVnd(match[1]!, match[2]); return true; });
  take(minBefore, match => { min = toVnd(match[1]!, match[2]); return true; });
  take(minAfter, match => { min = toVnd(match[1]!, match[2]); return true; });
  // Filler around a colour or a price is not a product word: "jeans colour black", "price over 200k" ("mau", "gia" in Vietnamese).
  text = text.replace(/\s(?:mau|colou?r)(?=\s)/g, ' ');
  if (min !== undefined || max !== undefined) text = text.replace(/\s(?:gia|price|priced)(?=\s)/g, ' ');
  return { text: text.replace(/\s+/g, ' ').trim(), ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) };
}
// What a shopper typed, in Vietnamese or English, as search terms and price bounds. Every catalog search starts here.
export function parseCatalogQuery(query: string) {
  const { text, settled } = translateAccented(query);
  const price = parsePriceQuery(text);
  return { ...price, terms: translatePlain(price.text, settled) };
}
// Both bounds a search is held to: the ones typed into the query and the ones passed as arguments or UCP filters.
export function mergeBounds(parsed: PriceQuery, explicit: { min?: number; max?: number } = {}) {
  const mins = [parsed.min, explicit.min].filter((value): value is number => value !== undefined);
  const maxs = [parsed.max, explicit.max].filter((value): value is number => value !== undefined);
  return { ...(mins.length ? { min: Math.max(...mins) } : {}), ...(maxs.length ? { max: Math.min(...maxs) } : {}) };
}
