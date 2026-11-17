import { occasions } from '../../packages/contracts/taxonomy.ts';

// What the shop actually carries right now, in the few words an agent needs to choose a category before it searches:
// each category with how many products it holds and the specific types inside it, and the occasions those products suit.
// It is built only from catalog reads this client already validated, so a category with nothing in it is simply absent
// and an empty shop reads as an empty list the agent can say plainly.
type ProductRead = { categories?: { value?: string; taxonomy?: string }[]; tags?: string[] };
export type CategoryRead = { category: string; response: { products?: ProductRead[]; pagination?: { total_count?: number } } };
export type ShopOverview = {
  total: number;
  categories: { name: string; products: number; types: { name: string; products: number }[] }[];
  occasions: { name: string; products: number }[];
  note: string;
};

const ranked = (counts: Map<string, number>) => [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, products]) => ({ name, products }));

// `uncategorised` is the whole catalogue's size, read without any category, for the shop whose products are not in the picker's
// categories (another retailer's own words, or rows imported without one): such a shop is not empty and must not be called empty.
export function summarizeShop(reads: readonly CategoryRead[], uncategorised = 0): ShopOverview {
  const known = new Set<string>(occasions);
  const occasionCounts = new Map<string, number>();
  const categories: ShopOverview['categories'] = [];
  let total = 0;
  for (const { category, response } of reads) {
    const products = response.products ?? [];
    // total_count is the whole category; the page of products is at most 50, so the types and occasions are counted from the page.
    const count = Math.max(response.pagination?.total_count ?? 0, products.length);
    if (!count) continue;
    const types = new Map<string, number>();
    for (const product of products) {
      for (const entry of product.categories ?? []) if (entry.taxonomy === 'showmeout_type' && entry.value) types.set(entry.value, (types.get(entry.value) ?? 0) + 1);
      for (const tag of new Set(product.tags ?? [])) if (known.has(tag)) occasionCounts.set(tag, (occasionCounts.get(tag) ?? 0) + 1);
    }
    categories.push({ name: category, products: count, types: ranked(types) });
    total += count;
  }
  return {
    total, categories, occasions: ranked(occasionCounts),
    note: total
      ? 'Pick the categories (or types) that fit the shopper, then call search_catalog with them in categories. Only what is listed here exists in this shop.'
      : uncategorised
        ? `This shop has ${uncategorised} products, but they are not sorted into categories this client knows. Do not say the shop is empty: call search_catalog with words (query) instead of categories.`
        : 'This shop currently has no products. Tell the shopper plainly that the catalog is empty and nothing can be searched yet.',
  };
}
