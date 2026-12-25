import { z } from 'zod';
import { occasions, seasons, audiences } from './taxonomy.ts';
import { mapCategory } from './system-taxonomy.ts';

export const ScopeSchema = z.object({ tenant: z.string().uuid(), environment: z.enum(['test', 'demo', 'production']) }).strict();
export type Scope = z.infer<typeof ScopeSchema>;
export const ratingSchema=z.object({score:z.number().min(1).max(5),count:z.int().positive(),updatedAt:z.iso.datetime({offset:true})});
export function freshRating(value:unknown,now=Date.now()){
  const rating=ratingSchema.safeParse(value);
  if(!rating.success)return;
  const age=now-Date.parse(rating.data.updatedAt);
  if(age>=0&&age<=30*86400000)return rating.data;
}
const ratingNumber=z.union([z.number(),z.string().regex(/^\d+(\.\d+)?$/).transform(Number)]).optional().catch(undefined);
export const SourceItemSchema = z.object({
  rating:ratingNumber,review_count:ratingNumber,rating_updated_at:z.string().max(40).optional().catch(undefined),
  ma_san_pham: z.string().trim().min(1).max(120), ma_bien_the: z.string().trim().min(1).max(120),
  ten: z.string().trim().min(1).max(200), gia_ban: z.string().max(30),
  tien_te: z.literal('VND'), ton_kho: z.enum(['con_hang', 'tam_het']),
  // A shop without a website has no page for its product. One that sells on its own website needs it (ADR 0013).
  url: z.url().max(2048).optional(), anh: z.url().max(2048),
  revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  // Optional offer facts (retailer-rest-v1). A product (ma_san_pham) can have several offers: one per size/colour and seller,
  // each with its own variant id, price and delivery. Options are explicit fields, never parsed from titles.
  ten_san_pham: z.string().trim().min(1).max(200).optional(),
  // The retailer's own category word, in any spelling or language ("tops", "Áo thun", "giay_dep"). It is mapped to the system
  // taxonomy (system-taxonomy.ts); a word the taxonomy does not know is kept but leaves the product uncategorised.
  danh_muc: z.string().trim().min(1).max(60).regex(/^[^<>\u0000-\u001f]+$/u).optional(),
  // What the product is beyond its name (taxonomy.ts): a specific type, occasions, season, audience, material, fit and a short description.
  dac_diem: z.object({ loai: z.string().regex(/^[a-z][a-z-]{0,39}$/), dip: z.array(z.enum(occasions)).max(9), mua: z.enum(seasons), doi_tuong: z.enum(audiences),
    chat_lieu: z.string().trim().min(1).max(60), dang: z.string().trim().min(1).max(40), mo_ta: z.string().trim().min(1).max(300) }).strict().optional(),
  thuoc_tinh: z.object({ kich_co: z.string().trim().min(1).max(20).optional(), mau: z.string().trim().min(1).max(40).optional() }).strict().optional(),
  nguoi_ban: z.object({ ma: z.string().regex(/^[a-z0-9-]{1,40}$/), ten: z.string().trim().min(1).max(80) }).strict().optional(),
  giao_hang: z.object({ phi: z.string().max(30), ngay_toi_thieu: z.number().int().min(0).max(60), ngay_toi_da: z.number().int().min(0).max(60) })
    .strict().refine(delivery => delivery.ngay_toi_thieu <= delivery.ngay_toi_da, 'Delivery range is inverted').optional(),
}).strict();
export type SourceItem = z.infer<typeof SourceItemSchema>;
// A file is only as new as the shop's last export: its prices stand for a week, and the shop answers for them (ADR 0013).
export const catalogTTL = { live: { commercial: 900, descriptive: 86400 }, manual: { commercial: 7*86400, descriptive: 7*86400 }, push: { commercial: 900, descriptive: 7*86400 } } as const;
export const observationSchema = z.iso.datetime({offset:true});
export function observationTime(value:string,receipt=Date.now()){
  const time=Date.parse(observationSchema.parse(value));
  if(!Number.isFinite(time)||time>receipt+120000)throw new Error('invalid_observation');
  return new Date(Math.min(time,receipt));
}
export const SourcePageSchema = z.object({
  observed_at: observationSchema.optional(),
  snapshot_id: z.string().min(1).max(120), revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  items: z.array(z.unknown()).max(100), next_cursor: z.string().max(512).nullable(),
  complete: z.boolean(), total: z.number().int().min(0).max(10000),
}).strict().refine(page => page.complete === (page.next_cursor === null), 'Completion must match terminal cursor');
const V1MappingSchema = z.object({
  version: z.literal(1),
  fields: z.object({
    productId: z.literal('ma_san_pham'), variantId: z.literal('ma_bien_the'), title: z.literal('ten'),
    price: z.literal('gia_ban'), currency: z.literal('tien_te'), availability: z.literal('ton_kho'),
  }).strict(),
}).strict();
const flatKey = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/);
const V2MappingSchema = z.object({version:z.literal(2),fields:z.object({
  productId:flatKey,variantId:flatKey,title:flatKey,price:flatKey,currency:flatKey,availability:flatKey,
  url:flatKey,imageUrl:flatKey,sourceRevision:flatKey,
  // Optional offer facts. An empty value in a row means the product has none.
  productTitle:flatKey.optional(),category:flatKey.optional(),size:flatKey.optional(),color:flatKey.optional(),
  rating:flatKey.optional(),reviewCount:flatKey.optional(),ratingUpdatedAt:flatKey.optional(),
}).strict(),availabilityValues:z.object({inStock:z.string().min(1).max(80),outOfStock:z.string().min(1).max(80)}).strict()
  .refine(values=>values.inStock!==values.outOfStock,'Availability values must differ')}).strict();
export const MappingSchema = z.discriminatedUnion('version',[V1MappingSchema,V2MappingSchema]);
export type Mapping = z.infer<typeof MappingSchema>;
export const defaultMapping = V1MappingSchema.parse({ version: 1, fields: {
  productId: 'ma_san_pham', variantId: 'ma_bien_the', title: 'ten', price: 'gia_ban', currency: 'tien_te', availability: 'ton_kho',
} });
export type CatalogItem = {
  rating?:z.infer<typeof ratingSchema>;
  productId: string; variantId: string; title: string; priceMinor: number; currency: 'VND';
  availability: 'in_stock' | 'out_of_stock'; url?: string; imageUrl: string; sourceRevision: number;
  // category is the system category (system-taxonomy.ts); sourceCategory is the retailer's word when it differs; googleCategory
  // is the Google Product Taxonomy node it is anchored to.
  productTitle?: string; category?: string; sourceCategory?: string; googleCategory?: { id: number; path: string }; attributes?: { type: string; occasions: string[]; season: string; audience: string; material: string; fit: string; description: string };
  options?: { size?: string; color?: string };
  seller?: { id: string; name: string }; delivery?: { feeMinor: number; minDays: number; maxDays: number };
};
// VND has no fractional minor unit. Reject rounding and ambiguous grouping.
const vnd = (value: string) => {
  if (!/^(0|[1-9]\d*)(\.0+)?$/.test(value)) throw new Error('Invalid VND amount');
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Invalid VND amount');
  return amount;
};
export function sourceIdentity(input: unknown, mapping: Mapping = defaultMapping) {
  const key = mapping.fields.variantId;
  const id = input && typeof input === 'object' && Object.hasOwn(input,key) ? (input as Record<string,unknown>)[key] : undefined;
  return SourceItemSchema.shape.ma_bien_the.parse(id);
}
export function mapItem(input: unknown, mapping: Mapping = defaultMapping, categoryOverrides: Record<string, string> = {}): CatalogItem {
  mapping = MappingSchema.parse(mapping);
  let normalized = input;
  if (mapping.version === 2) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid source row');
    const value = (key: string) => Object.hasOwn(input,key) ? (input as Record<string,unknown>)[key] : undefined;
    const fields = mapping.fields, price = value(fields.price), revision = value(fields.sourceRevision), stock = value(fields.availability);
    const fact=(key?:string)=>{const found=key===undefined?undefined:value(key);return found===null||typeof found==='string'&&!found.trim()?undefined:found};
    const facts={ten_san_pham:fact(fields.productTitle),danh_muc:fact(fields.category)},options={kich_co:fact(fields.size),mau:fact(fields.color)};
    normalized = {...(facts.ten_san_pham===undefined?{}:{ten_san_pham:facts.ten_san_pham}),...(facts.danh_muc===undefined?{}:{danh_muc:facts.danh_muc}),
      ...(options.kich_co===undefined&&options.mau===undefined?{}:{thuoc_tinh:options}),
      rating:fact(fields.rating),review_count:fact(fields.reviewCount),rating_updated_at:fact(fields.ratingUpdatedAt),
      ma_san_pham:value(fields.productId),ma_bien_the:value(fields.variantId),ten:value(fields.title),
      gia_ban:typeof price==='number' && Number.isSafeInteger(price) && price>=0 ? String(price) : price,
      tien_te:value(fields.currency),ton_kho:stock===mapping.availabilityValues.inStock?'con_hang':stock===mapping.availabilityValues.outOfStock?'tam_het':undefined,
      url:fact(fields.url),anh:value(fields.imageUrl),revision:typeof revision==='string' && /^(0|[1-9]\d*)$/.test(revision)?Number(revision):revision};
  }
  const row = SourceItemSchema.parse(normalized);
  const rating=ratingSchema.safeParse({score:row.rating,count:row.review_count,updatedAt:row.rating_updated_at});
  const price = vnd(row.gia_ban);
  for (const address of [row.url, row.anh]) {
    if (address === undefined) continue;
    const url = new URL(address);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Unsafe product URL');
  }
  return {
    productId: row.ma_san_pham, variantId: row.ma_bien_the, title: row.ten,
    priceMinor: price, currency: row.tien_te, availability: row.ton_kho === 'con_hang' ? 'in_stock' : 'out_of_stock',
    ...(row.url ? { url: row.url } : {}), imageUrl: row.anh, sourceRevision: row.revision,
    ...(rating.success?{rating:rating.data}:{}),
    ...(row.ten_san_pham ? { productTitle: row.ten_san_pham } : {}),
    ...(() => {
      const mapped = mapCategory(row.danh_muc, row.dac_diem?.loai, categoryOverrides);
      return { ...(mapped.category ? { category: mapped.category } : {}), ...(mapped.sourceCategory ? { sourceCategory: mapped.sourceCategory } : {}),
        ...(mapped.google ? { googleCategory: mapped.google } : {}) };
    })(),
    ...(row.dac_diem ? { attributes: { type: row.dac_diem.loai, occasions: row.dac_diem.dip, season: row.dac_diem.mua, audience: row.dac_diem.doi_tuong,
      material: row.dac_diem.chat_lieu, fit: row.dac_diem.dang, description: row.dac_diem.mo_ta } } : {}),
    ...(row.thuoc_tinh && (row.thuoc_tinh.kich_co || row.thuoc_tinh.mau) ? { options: {
      ...(row.thuoc_tinh.kich_co ? { size: row.thuoc_tinh.kich_co } : {}), ...(row.thuoc_tinh.mau ? { color: row.thuoc_tinh.mau } : {}) } } : {}),
    ...(row.nguoi_ban ? { seller: { id: row.nguoi_ban.ma, name: row.nguoi_ban.ten } } : {}),
    ...(row.giao_hang ? { delivery: { feeMinor: vnd(row.giao_hang.phi), minDays: row.giao_hang.ngay_toi_thieu, maxDays: row.giao_hang.ngay_toi_da } } : {}),
  };
}
export const normalizeSearch = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();
// The text a variant is searched by: the stored search text (MCP) and the UCP matcher both use these fields.
export const searchableText = (item: { title: string; variantId: string; productTitle?: string; category?: string; attributes?: CatalogItem['attributes']; options?: { size?: string; color?: string } }) =>
  normalizeSearch([item.title, item.variantId, item.productTitle, item.options?.color, item.options?.size, item.category ? 'cat:' + item.category : '',
    // The facts a shopper's words land on: "beach", "winter", "women", "linen", "sandals". The free description is left out so a
    // passing word in it does not make a product match a search it does not answer.
    item.attributes ? [item.attributes.type, item.attributes.type.replaceAll('-', ' '), ...item.attributes.occasions, item.attributes.season === 'hot' ? 'hot summer' : item.attributes.season === 'cold' ? 'cold winter' : '',
      item.attributes.audience, item.attributes.material, item.attributes.fit].join(' ') : ''].filter(Boolean).join(' '));
