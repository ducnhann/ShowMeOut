import { z } from 'zod';

export const ScopeSchema = z.object({ tenant: z.string().uuid(), environment: z.enum(['test', 'demo', 'production']) }).strict();
export type Scope = z.infer<typeof ScopeSchema>;
export const SourceItemSchema = z.object({
  ma_san_pham: z.string().trim().min(1).max(120), ma_bien_the: z.string().trim().min(1).max(120),
  ten: z.string().trim().min(1).max(200), gia_ban: z.string().max(30),
  tien_te: z.literal('VND'), ton_kho: z.enum(['con_hang', 'tam_het']),
  url: z.url().max(2048), anh: z.url().max(2048),
  revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  // Optional offer facts (retailer-rest-v1). A product (ma_san_pham) can have several offers: one per size/colour and seller,
  // each with its own variant id, price and delivery. Options are explicit fields, never parsed from titles.
  ten_san_pham: z.string().trim().min(1).max(200).optional(),
  danh_muc: z.string().regex(/^[a-z_]{1,30}$/).optional(),
  thuoc_tinh: z.object({ kich_co: z.string().trim().min(1).max(20).optional(), mau: z.string().trim().min(1).max(40).optional() }).strict().optional(),
  nguoi_ban: z.object({ ma: z.string().regex(/^[a-z0-9-]{1,40}$/), ten: z.string().trim().min(1).max(80) }).strict().optional(),
  giao_hang: z.object({ phi: z.string().max(30), ngay_toi_thieu: z.number().int().min(0).max(60), ngay_toi_da: z.number().int().min(0).max(60) })
    .strict().refine(delivery => delivery.ngay_toi_thieu <= delivery.ngay_toi_da, 'Delivery range is inverted').optional(),
}).strict();
export type SourceItem = z.infer<typeof SourceItemSchema>;
export const SourcePageSchema = z.object({
  snapshot_id: z.string().min(1).max(120), revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  items: z.array(z.unknown()).max(100), next_cursor: z.string().max(512).nullable(),
  complete: z.boolean(), total: z.number().int().min(0).max(10000),
}).strict().refine(page => page.complete === (page.next_cursor === null), 'Completion must match terminal cursor');
export const MappingSchema = z.object({
  version: z.literal(1),
  fields: z.object({
    productId: z.literal('ma_san_pham'), variantId: z.literal('ma_bien_the'), title: z.literal('ten'),
    price: z.literal('gia_ban'), currency: z.literal('tien_te'), availability: z.literal('ton_kho'),
  }).strict(),
}).strict();
export const defaultMapping = MappingSchema.parse({ version: 1, fields: {
  productId: 'ma_san_pham', variantId: 'ma_bien_the', title: 'ten', price: 'gia_ban', currency: 'tien_te', availability: 'ton_kho',
} });
export type CatalogItem = {
  productId: string; variantId: string; title: string; priceMinor: number; currency: 'VND';
  availability: 'in_stock' | 'out_of_stock'; url: string; imageUrl: string; sourceRevision: number;
  productTitle?: string; category?: string; options?: { size?: string; color?: string };
  seller?: { id: string; name: string }; delivery?: { feeMinor: number; minDays: number; maxDays: number };
};
// VND has no fractional minor unit. Reject rounding and ambiguous grouping.
const vnd = (value: string) => {
  if (!/^(0|[1-9]\d*)(\.0+)?$/.test(value)) throw new Error('Invalid VND amount');
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Invalid VND amount');
  return amount;
};
export function mapItem(input: unknown): CatalogItem {
  const row = SourceItemSchema.parse(input);
  const price = vnd(row.gia_ban);
  for (const address of [row.url, row.anh]) {
    const url = new URL(address);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Unsafe product URL');
  }
  return {
    productId: row.ma_san_pham, variantId: row.ma_bien_the, title: row.ten,
    priceMinor: price, currency: row.tien_te, availability: row.ton_kho === 'con_hang' ? 'in_stock' : 'out_of_stock',
    url: row.url, imageUrl: row.anh, sourceRevision: row.revision,
    ...(row.ten_san_pham ? { productTitle: row.ten_san_pham } : {}),
    ...(row.danh_muc ? { category: row.danh_muc } : {}),
    ...(row.thuoc_tinh && (row.thuoc_tinh.kich_co || row.thuoc_tinh.mau) ? { options: {
      ...(row.thuoc_tinh.kich_co ? { size: row.thuoc_tinh.kich_co } : {}), ...(row.thuoc_tinh.mau ? { color: row.thuoc_tinh.mau } : {}) } } : {}),
    ...(row.nguoi_ban ? { seller: { id: row.nguoi_ban.ma, name: row.nguoi_ban.ten } } : {}),
    ...(row.giao_hang ? { delivery: { feeMinor: vnd(row.giao_hang.phi), minDays: row.giao_hang.ngay_toi_thieu, maxDays: row.giao_hang.ngay_toi_da } } : {}),
  };
}
export const normalizeSearch = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();
