// Catalog search matching. A term matches the start of a word of the normalized text (accents and case already removed), so
// "ao" finds "ao thun" but not the "ao" inside "tiem-ao-pho" (a seller code in a retailer variant id) or inside "cao" or "giao".
// Words are separated by whitespace; hyphenated ids stay one word, so an id is found by its beginning ("shirt-01").
// A short term (up to three characters: "ao", "den", "be") must be a whole word, so "den" finds a black item but not "denim".
export const searchTerms = (normalizedQuery: string) => normalizedQuery.split(/\s+/).filter(Boolean);
const shortTerm = 3;
export const matchesSearch = (normalizedText: string, terms: readonly string[]) => {
  const words = normalizedText.split(/\s+/).filter(Boolean);
  return terms.every(term => words.some(word => term.length <= shortTerm ? word === term : word.startsWith(term)));
};
// The same rule for SQL: the stored text is searched between spaces, so a pattern can anchor on the start (or the whole) of a word.
export const wordStartPattern = (term: string) => {
  const escaped = term.replace(/[\\%_]/g, '\\$&');
  return term.length <= shortTerm ? `% ${escaped} %` : `% ${escaped}%`;
};

// A price condition typed into the query ("ao tren 200k", "quan duoi 300 nghin", "tu 100k den 250k") is a bound, not a word the
// product must contain. The query is already normalized (lowercase, no accents, d for đ); VND has no fractional unit.
export type PriceQuery = { text: string; min?: number; max?: number };
const unitFactor: Record<string, number> = { k: 1e3, nghin: 1e3, ngan: 1e3, tr: 1e6, trieu: 1e6, vnd: 1, dong: 1, d: 1 };
const amount = String.raw`(\d{1,3}(?:\.\d{3})+|\d+(?:[.,]\d+)?)\s*(k|nghin|ngan|trieu|tr|vnd|dong|d)?(?:\s*(?:dong|vnd|d))?(?![a-z0-9])`;
const start = String.raw`(?:^|\s)(?:gia\s+)?(?:khoang\s+|tam\s+)?`;
const pattern = (source: string) => new RegExp(source);
const rangeFrom = pattern(String.raw`${start}tu\s+${amount}\s*(?:den|toi|-)\s*${amount}`);
const rangeDash = pattern(String.raw`(?:^|\s)${amount}\s*-\s*${amount}`);
const minBefore = pattern(String.raw`${start}(?:tren|lon hon|dat hon|cao hon|nhieu hon|it nhat|toi thieu|tu|hon)\s+${amount}`);
const minAfter = pattern(String.raw`(?:^|\s)${amount}\s*(?:tro len|tro nen)`);
const maxBefore = pattern(String.raw`${start}(?:duoi|re hon|it hon|nho hon|thap hon|khong qua|toi da)\s+${amount}`);
const maxAfter = pattern(String.raw`(?:^|\s)${amount}\s*tro xuong`);
function toVnd(digits: string, unit: string | undefined, fallbackUnit?: string) {
  const grouped = /^\d{1,3}(\.\d{3})+$/.test(digits);
  const value = Number(grouped ? digits.replaceAll('.', '') : digits.replace(',', '.'));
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
  // Comparatives first: "re hon 200k" must not be read as the bare "hon 200k" (a minimum).
  take(maxBefore, match => { max = toVnd(match[1]!, match[2]); return true; });
  take(maxAfter, match => { max = toVnd(match[1]!, match[2]); return true; });
  take(minBefore, match => { min = toVnd(match[1]!, match[2]); return true; });
  take(minAfter, match => { min = toVnd(match[1]!, match[2]); return true; });
  // Filler around a colour or a price is not a product word: "quan mau den", "gia tren 200k".
  text = text.replace(/\s(?:mau)(?=\s)/g, ' ');
  if (min !== undefined || max !== undefined) text = text.replace(/\sgia(?=\s)/g, ' ');
  return { text: text.replace(/\s+/g, ' ').trim(), ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) };
}
// Both bounds a search is held to: the ones typed into the query and the ones passed as arguments or UCP filters.
export function mergeBounds(parsed: PriceQuery, explicit: { min?: number; max?: number } = {}) {
  const mins = [parsed.min, explicit.min].filter((value): value is number => value !== undefined);
  const maxs = [parsed.max, explicit.max].filter((value): value is number => value !== undefined);
  return { ...(mins.length ? { min: Math.max(...mins) } : {}), ...(maxs.length ? { max: Math.min(...maxs) } : {}) };
}
