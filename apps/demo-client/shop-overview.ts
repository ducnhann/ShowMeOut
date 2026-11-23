import type { CatalogCategories } from '../../packages/contracts/catalog-categories.ts';

// What the shop actually carries right now, in the few words an agent needs to choose a category before it searches: each category
// of the ShowMeOut taxonomy with how many products it holds, the specific types inside it and the occasions those products suit.
// It comes from one read of the catalog's real categories, so a category with nothing in it is simply absent and the agent never
// has a fixed list to fall back on.
export type ShopOverview = {
  total: number;
  categories: { name: string; label: string; products: number; types: { name: string; products: number }[] }[];
  occasions: { name: string; products: number }[];
  note: string;
};

// `only` is the category filter the shopper applied on the page: the overview then covers just those categories.
export function summarizeShop(read: CatalogCategories, only?: readonly string[]): ShopOverview {
  const keep = only?.length ? new Set(only.map(name => name.toLowerCase())) : undefined;
  const chosen = read.categories.filter(entry => !keep || keep.has(entry.name));
  const occasions = new Map<string, number>();
  for (const entry of chosen) for (const occasion of entry.occasions) occasions.set(occasion.name, (occasions.get(occasion.name) ?? 0) + occasion.products);
  const total = chosen.reduce((sum, entry) => sum + entry.products, 0);
  return {
    total,
    categories: chosen.map(entry => ({ name: entry.name, label: entry.label, products: entry.products, types: entry.types })),
    occasions: [...occasions].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, products]) => ({ name, products })),
    note: total
      ? 'Pick the categories (or types) that fit the shopper from this list only, then call search_catalog with them in categories. A kind of product not listed here is not in this shop: say so instead of searching for it.'
      : read.uncategorised
        ? `This shop has ${read.uncategorised} products, but none is mapped to a category yet. Do not say the shop is empty: call search_catalog with words (query) instead of categories.`
        : 'This shop currently has no products. Tell the shopper plainly that the catalog is empty and nothing can be searched yet.',
  };
}
