// ShowMeOut's own category taxonomy. Every retailer names its categories in its own words ("áo thun", "T-Shirts", "ao_khoac",
// "Tops & Tees"); a shopper and an agent must see one set of categories whatever the shop wrote. Each system category is anchored
// to a node of the Google Product Taxonomy (https://www.google.com/basepages/producttype/taxonomy-with-ids.en-US.txt), the
// shared vocabulary UCP names as `google_product_category`, so the mapping is to a public standard and not to words we invented.
//
// A retailer word is mapped by exact match after normalisation (accents removed, lower case, spaces and punctuation as "_"),
// never by a substring guess: an unknown word stays unmapped and is reported to the super admin as a data-quality issue, instead
// of landing in a wrong category.

export const systemCategories = ['tops', 'bottoms', 'dresses', 'socks', 'shoes', 'accessories'] as const;
export type SystemCategory = (typeof systemCategories)[number];
export type GoogleCategory = { id: number; path: string };

// Ids and paths copied from Google's taxonomy file (en-US).
const gpt = {
  apparel: { id: 166, path: 'Apparel & Accessories' },
  clothing: { id: 1604, path: 'Apparel & Accessories > Clothing' },
  tops: { id: 212, path: 'Apparel & Accessories > Clothing > Shirts & Tops' },
  outerwear: { id: 203, path: 'Apparel & Accessories > Clothing > Outerwear' },
  coats: { id: 5598, path: 'Apparel & Accessories > Clothing > Outerwear > Coats & Jackets' },
  activewear: { id: 5322, path: 'Apparel & Accessories > Clothing > Activewear' },
  pants: { id: 204, path: 'Apparel & Accessories > Clothing > Pants' },
  shorts: { id: 207, path: 'Apparel & Accessories > Clothing > Shorts' },
  swimwear: { id: 211, path: 'Apparel & Accessories > Clothing > Swimwear' },
  skirts: { id: 1581, path: 'Apparel & Accessories > Clothing > Skirts' },
  dresses: { id: 2271, path: 'Apparel & Accessories > Clothing > Dresses' },
  socks: { id: 209, path: 'Apparel & Accessories > Clothing > Underwear & Socks > Socks' },
  shoes: { id: 187, path: 'Apparel & Accessories > Shoes' },
  accessories: { id: 167, path: 'Apparel & Accessories > Clothing Accessories' },
  hats: { id: 173, path: 'Apparel & Accessories > Clothing Accessories > Hats' },
  sunglasses: { id: 178, path: 'Apparel & Accessories > Clothing Accessories > Sunglasses' },
  scarves: { id: 177, path: 'Apparel & Accessories > Clothing Accessories > Scarves & Shawls' },
  gloves: { id: 170, path: 'Apparel & Accessories > Clothing Accessories > Gloves & Mittens' },
  belts: { id: 169, path: 'Apparel & Accessories > Clothing Accessories > Belts' },
  handbags: { id: 3032, path: 'Apparel & Accessories > Handbags, Wallets & Cases > Handbags' },
  wallets: { id: 2668, path: 'Apparel & Accessories > Handbags, Wallets & Cases > Wallets & Money Clips' },
  watches: { id: 201, path: 'Apparel & Accessories > Jewelry > Watches' },
} as const satisfies Record<string, GoogleCategory>;

export const systemTaxonomy: Record<SystemCategory, { label: string; google: GoogleCategory; synonyms: string[] }> = {
  tops: { label: 'Tops', google: gpt.tops, synonyms: ['tops', 'top', 'shirts', 'shirt', 'shirts_tops', 'tops_tees', 'tees', 't_shirts', 'tshirts', 'outerwear',
    'jackets', 'coats', 'hoodies', 'sweaters', 'knitwear', 'ao', 'ao_thun', 'ao_so_mi', 'ao_khoac', 'ao_len', 'ao_polo', 'ao_hoodie'] },
  bottoms: { label: 'Bottoms', google: gpt.pants, synonyms: ['bottoms', 'bottom', 'pants', 'trousers', 'jeans', 'shorts', 'leggings', 'quan', 'quan_jean',
    'quan_dai', 'quan_short', 'quan_au'] },
  dresses: { label: 'Dresses & skirts', google: gpt.dresses, synonyms: ['dresses', 'dress', 'skirts', 'skirt', 'dresses_skirts', 'vay', 'dam', 'vay_dam',
    'dam_vay', 'chan_vay'] },
  socks: { label: 'Socks', google: gpt.socks, synonyms: ['socks', 'sock', 'hosiery', 'tat', 'vo', 'tat_vo'] },
  shoes: { label: 'Shoes', google: gpt.shoes, synonyms: ['shoes', 'shoe', 'footwear', 'sneakers', 'sandals', 'boots', 'giay', 'dep', 'giay_dep', 'sandal'] },
  accessories: { label: 'Accessories', google: gpt.accessories, synonyms: ['accessories', 'accessory', 'bags', 'hats', 'caps', 'phu_kien', 'tui', 'tui_xach',
    'mu', 'non', 'kinh', 'dong_ho', 'vi', 'that_lung', 'khan'] },
};

// A finer Google node for the specific types the catalog uses, when Google has one; otherwise the category's own node applies.
const typeNodes: Record<string, GoogleCategory> = {
  'windbreaker': gpt.coats, 'denim-jacket': gpt.coats, 'bomber': gpt.coats, 'puffer': gpt.coats, 'raincoat': gpt.coats, 'coat': gpt.coats,
  'blazer': gpt.outerwear, 'jeans': gpt.pants, 'chinos': gpt.pants, 'trousers': gpt.pants, 'cargo-pants': gpt.pants, 'joggers': gpt.activewear,
  'track-pants': gpt.activewear, 'leggings': gpt.activewear, 'shorts': gpt.shorts, 'swim-shorts': gpt.swimwear, 'skirt': gpt.skirts,
  'dress': gpt.dresses, 'slip-dress': gpt.dresses, 'maxi-dress': gpt.dresses, 'party-dress': gpt.dresses,
  'cap': gpt.hats, 'bucket-hat': gpt.hats, 'beanie': gpt.hats, 'sun-hat': gpt.hats, 'sunglasses': gpt.sunglasses, 'scarf': gpt.scarves,
  'gloves': gpt.gloves, 'belt': gpt.belts, 'tote': gpt.handbags, 'crossbody': gpt.handbags, 'beach-bag': gpt.handbags,
  'wallet': gpt.wallets, 'watch': gpt.watches,
};

// Same folding as catalog search (accents removed, đ as d), kept local so this module has no import cycle with catalog.ts.
export const categoryKey = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const bySynonym = new Map<string, SystemCategory>(systemCategories.flatMap(category =>
  [category, ...systemTaxonomy[category].synonyms].map(word => [categoryKey(word), category] as const)));

export type CategoryMapping = { category?: SystemCategory; sourceCategory?: string; google?: GoogleCategory };
// The system category of a retailer's category word, the word itself when it differs, and the Google node (the type's when
// Google has a finer one). `overrides` are a mapping an operator approved for words the built-in list does not know.
export function mapCategory(raw: string | undefined, type?: string, overrides: Record<string, string> = {}): CategoryMapping {
  if (!raw?.trim()) return {};
  const key = categoryKey(raw);
  const custom = Object.entries(overrides).find(([word]) => categoryKey(word) === key)?.[1];
  const category = (custom && (systemCategories as readonly string[]).includes(custom) ? custom as SystemCategory : undefined) ?? bySynonym.get(key);
  const source = raw.trim();
  if (!category) return { sourceCategory: source };
  return { category, ...(source !== category ? { sourceCategory: source } : {}),
    google: (type ? typeNodes[type] : undefined) ?? systemTaxonomy[category].google };
}
export { gpt as googleNodes };
