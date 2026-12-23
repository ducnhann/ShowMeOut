// Vietnamese words a shopper uses, mapped to the English words the catalog stores ("áo khoác" finds jackets, "đi biển" finds what
// is tagged beach). It is read while the accents are still there, because removing them merges different words: đỏ (red) with
// đồ (things), đen (black) with đến (to), dép (sandals) with đẹp (pretty). The Vietnamese phrase itself stays an alternative, so
// a shop that writes its titles in Vietnamese ("Áo thun oversize") is found by the same query.
//
// Each row: Vietnamese phrases => catalog words. A catalog word is matched whole; "type:x" is a product type of taxonomy.ts.
const plain = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase();
const rows: [string, string][] = [
  // Kinds of product. A general word means the whole category.
  ['áo', 'cat:tops'], ['quần', 'cat:bottoms'], ['váy, váy đầm, đầm váy', 'cat:dresses'], ['quần áo', 'cat:tops, cat:bottoms, cat:dresses'],
  ['tất, vớ, tất vớ', 'cat:socks'], ['giày, giầy, giày dép', 'cat:shoes'], ['phụ kiện', 'cat:accessories'],
  ['áo thun, áo phông', 'tee, t-shirt'], ['áo sơ mi, sơ mi', 'type:shirt'], ['áo len', 'sweater, cardigan'], ['áo nỉ', 'hoodie, sweater'],
  ['áo khoác, áo ấm', 'jacket, coat, blazer, raincoat, windbreaker'], ['áo khoác gió, áo gió', 'windbreaker'], ['áo phao, áo khoác phao', 'puffer'],
  ['áo mưa', 'raincoat'], ['áo vest, áo khoác vest', 'blazer'], ['áo dạ, áo măng tô', 'coat'], ['áo khoác bò, áo khoác jean, áo bò', 'denim-jacket'],
  ['áo ba lỗ, áo hai dây, áo sát nách', 'tank-top'], ['áo croptop', 'crop-top'],
  ['quần jean, quần jeans, quần bò', 'jeans'], ['quần short, quần đùi, quần soóc, quần ngắn', 'shorts'],
  ['quần dài', 'jeans, trousers, chinos, joggers, cargo-pants, track-pants'], ['quần tây, quần âu', 'trousers, chinos'], ['quần kaki', 'chinos'],
  ['quần thể thao', 'joggers, track-pants, leggings'], ['quần túi hộp', 'cargo-pants'], ['quần ống rộng', 'wide-leg'],
  ['quần bơi, đồ bơi', 'swim-shorts'], ['đầm, váy liền', 'dress, slip-dress, maxi-dress, party-dress'], ['chân váy', 'skirt'],
  ['váy dự tiệc, váy dạ hội, đầm dự tiệc, đầm dạ hội', 'party-dress, slip-dress'], ['váy maxi, đầm maxi', 'maxi-dress'],
  ['giày thể thao', 'sneakers, running-shoes'], ['giày chạy bộ, giày chạy', 'running-shoes'], ['giày tây, giày da, giày lười', 'loafers'],
  ['dép, xăng đan', 'sandals'], ['bốt, giày bốt, ủng', 'boots'],
  ['mũ, nón', 'cap, bucket-hat, beanie, sun-hat'], ['mũ lưỡi trai, nón lưỡi trai, nón kết', 'cap'], ['mũ len, nón len', 'beanie'],
  ['mũ rộng vành, nón rộng vành, mũ cói', 'sun-hat'], ['túi, túi xách, giỏ xách', 'bag, tote, crossbody'], ['túi đeo chéo', 'crossbody'],
  ['ba lô, balo', 'backpack'], ['ví, bóp', 'wallet'], ['thắt lưng, dây nịt, dây lưng', 'belt'], ['khăn, khăn choàng, khăn quàng, khăn quàng cổ', 'scarf'],
  ['găng tay, bao tay', 'gloves'], ['kính, mắt kính, kính râm, kính mát', 'sunglasses'], ['đồng hồ', 'watch'],
  // Colours.
  ['đen', 'black'], ['trắng', 'white'], ['đỏ', 'red'], ['đỏ đô, đỏ rượu', 'burgundy'], ['vàng', 'yellow'], ['hồng', 'pink'], ['nâu', 'brown, tan, camel'],
  ['xám, ghi', 'grey, gray'], ['be', 'beige'], ['kem', 'cream'], ['bạc', 'silver'], ['xanh', 'blue, navy, green, olive'], ['xanh dương, xanh da trời', 'blue'],
  ['xanh lá, xanh lá cây', 'green'], ['xanh rêu', 'olive'], ['xanh navy, xanh than, xanh đen', 'navy'], ['cam', 'orange'], ['tím', 'purple'], ['hoa, họa tiết hoa', 'floral'],
  // Who it is for. An unisex product answers both.
  ['nữ, phụ nữ', 'women, unisex'], ['nam, đàn ông', 'men, unisex'],
  // Occasion and weather (the closed list of taxonomy.ts).
  ['biển, đi biển, tắm biển', 'beach'], ['hè, mùa hè, mát, trời nóng, mùa nóng', 'summer'], ['đông, mùa đông, ấm, giữ ấm, lạnh, trời lạnh, mùa lạnh', 'winter'],
  ['tiệc, đi tiệc, dự tiệc', 'party'], ['đi làm, công sở, văn phòng', 'work'], ['thể thao, tập gym, đi tập', 'sport'], ['mưa, đi mưa', 'rain'],
  ['du lịch, đi du lịch', 'travel'], ['hằng ngày, hàng ngày, đi chơi, đi học, dạo phố', 'everyday'],
  // Material and fit.
  ['da', 'leather'], ['len', 'wool, knit'], ['lanh, vải lanh', 'linen'], ['lụa', 'satin'], ['rộng, form rộng, dáng rộng', 'oversized, relaxed, oversize'], ['ôm, dáng ôm', 'slim'],
  ['tay dài, dài tay', 'long-sleeve'],
];
// Words that say nothing about the product. They are dropped, not searched.
const fillers = ['tìm', 'kiếm', 'tôi', 'mình', 'cần', 'muốn', 'cái', 'chiếc', 'đôi', 'những', 'các', 'một', 'vài', 'món', 'đồ', 'mặc',
  'đi', 'để', 'và', 'với', 'có', 'nào', 'loại', 'kiểu', 'đẹp', 'sản phẩm'];
// Without accents these are too ambiguous to translate on their own ("mua" is buy or rain, "tim" is find or purple, "dong" is winter or the currency).
const accentOnly = new Set(['mua', 'tim', 'he', 'dong', 'am', 'mat', 'lanh', 'om', 'ghi', 'bac', 'bop', 'rong', 'giay chay']);
const plainFillers = new Set(['tim', 'kiem', 'mua', 'cho', 'xem', 'em', 'mang', 'toi', 'minh', 'muon', 'cai', 'chiec', 'nhung', 'cac', 'mot', 'di', 'mac', 'loai', 'kieu', 'san pham']);

const PREFIX = 'vi:';
const accented = new Map<string, string>(), unaccented = new Map<string, string>();
const words = new Map<string, string[]>();
for (const [phrases, targets] of rows) for (const phrase of phrases.split(', ')) {
  const term = PREFIX + phrase.replaceAll(' ', '_');
  // The search text writes a one-word type twice in a row (as it is, and with hyphens as spaces); "shirt" alone would also be the
  // second half of "t shirt" and the start of every tee's id.
  words.set(plain(term), [...targets.split(', ').map(word => word.startsWith('type:') ? `${word.slice(5)} ${word.slice(5)}` : word), plain(phrase)]);
  if (plain(phrase) !== phrase) accented.set(phrase, plain(term));
  // The first row to claim an unaccented spelling keeps it.
  if (!accentOnly.has(plain(phrase)) && !unaccented.has(plain(phrase))) unaccented.set(plain(phrase), plain(term));
}
for (const word of fillers) accented.set(word, '');
for (const word of plainFillers) if (!unaccented.has(word)) unaccented.set(word, '');

const LONGEST = 4;
// Replaces the longest known phrase at each position by its term. `skip` marks words that must stay as they are.
function replacePhrases(input: string[], known: Map<string, string>, skip: (word: string) => boolean = () => false) {
  const out: string[] = [];
  for (let at = 0; at < input.length;) {
    let taken = 0;
    for (let size = Math.min(LONGEST, input.length - at); size > 0 && !taken; size--) {
      const part = input.slice(at, at + size);
      const term = part.some(skip) ? undefined : known.get(part.join(' '));
      if (term === undefined) continue;
      if (term) out.push(term);
      taken = size;
    }
    if (!taken) out.push(input[at]!);
    at += taken || 1;
  }
  return out;
}
const split = (text: string) => text.split(/\s+/).filter(Boolean);

// Step 1, on the shopper's own spelling: only phrases that carry an accent, since "mua" may be a word typed without one. Returns normalized text for the price parser, and the words whose accents ruled a
// translation out, so step 2 does not read "đẹp" as "dép".
export function translateAccented(query: string) {
  const left = replacePhrases(split(query.normalize('NFC').toLowerCase().replace(/[!?;"“”]/g, ' ')), accented);
  return { text: left.map(plain).join(' '), settled: new Set(left.filter(word => !word.startsWith(PREFIX) && plain(word) !== word).map(plain)) };
}
// Step 2, after the price words are gone: what was typed without accents ("ao khoac den").
export const translatePlain = (text: string, settled: ReadonlySet<string>) =>
  replacePhrases(split(text), unaccented, word => word.startsWith(PREFIX) || settled.has(word));
// The catalog words a translated term stands for; undefined for an ordinary word.
export const translatedWords = (term: string) => words.get(term);
