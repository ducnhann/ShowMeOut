import { z } from 'zod';

// What GET /ucp/categories (and the MCP list_categories tool) return: the system categories the catalog really has, with counts.
const count = z.object({ name: z.string().min(1).max(60), products: z.number().int().nonnegative() }).strict();
export const CatalogCategoriesSchema = z.object({
  total: z.number().int().nonnegative(), uncategorised: z.number().int().nonnegative(),
  categories: z.array(z.object({ name: z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/), label: z.string().min(1).max(60),
    googleCategory: z.object({ id: z.number().int().positive(), path: z.string().max(200) }).strict().nullable(),
    products: z.number().int().nonnegative(), types: z.array(count).max(100), occasions: z.array(count).max(20) }).strict()).max(50),
}).strict();
export type CatalogCategories = z.infer<typeof CatalogCategoriesSchema>;
