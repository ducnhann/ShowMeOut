import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { defaultSeller, RetailerOperationSchema, RetailerCheckoutSchema, type RetailerOperation } from '../../packages/contracts/commerce.ts';
import type { SourceItem } from '../../packages/contracts/catalog.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { bundlePromotions, bundleRules, type Promotion } from './promotions.ts';
import { mapCategory } from '../../packages/contracts/system-taxonomy.ts';

type Outcome = Record<string, unknown> & { status: 'succeeded' | 'failed_confirmed' };
const failed = (error: string): Outcome => ({ status: 'failed_confirmed', error });
const cartView = (row: Record<string, unknown>) => ({ id: row.id, status: row.status, revision: row.revision,
  currency: row.currency, items: row.items, vouchers: row.voucher_results, promotions: row.promotions ?? [], subtotal: Number(row.subtotal),
  discount: Number(row.discount), total: Number(row.total) });
const checkoutView = (row: Record<string, unknown>) => ({ id: row.id, cartId: row.cart_id, status: row.status,
  revision: row.revision, currency: row.currency, total: Number(row.total), expiresAt: row.continuation_expires_at,
  ...(row.cart ? { cart: row.cart } : {}), ...(row.seller_id ? { seller: { id: row.seller_id, name: row.seller_name } } : {}),
  ...(row.source_cart_id ? { sourceCartId: row.source_cart_id } : {}),
  ...(row.pay_on_delivery ? { payOnDelivery: true } : {}),
  ...(row.continue_url ? { continueUrl: row.continue_url } : {}), ...(row.order_id ? { orderId: row.order_id } : {}) });
async function continuationUrl(db: Pool | PoolClient, checkout: Record<string, unknown>, hostedOrigin: string) {
  if (checkout.continuation_redeemed_at) return `${hostedOrigin}/checkout/${checkout.id}`;
  const original = (await db.query(`SELECT outcome->'checkout'->>'continueUrl' AS url FROM retailer_operations
    WHERE owner_key=$1 AND outcome->'checkout'->>'id'=$2 AND kind='create_checkout'
    ORDER BY created_at,operation_id LIMIT 1`, [checkout.owner_key, checkout.id])).rows[0];
  return original?.url;
}
type Seller = { id: string; name: string };
// What pricing needs to know about one cart line: its amount, category (for bundles) and seller.
// promoted: the bundled demo sellers' own promotions apply. A registered shop's price is never cut by a promotion it did not make.
type FactLine = { quantity: number; unitPrice: number; category?: string; sellerId: string; promoted: boolean };
// Bundle promotions first, then SAVE10 on what is left; the cart discount is their sum. Both are worked out per seller, as if each
// seller's lines were their own bill: checking out one seller of a multi-seller cart then never changes what another seller's
// lines cost, and the parts of a split cart always add up to the cart they came from. Promotions of the same kind are listed once.
const discounts = (codes: string[], lines: FactLine[]) => {
  const unique = [...new Set(codes.map(code => code.toUpperCase()))];
  const applied = new Map<string,number>();
  if(unique.includes('SAVE10')&&(!lines.length||lines.some(line=>line.promoted)))applied.set('SAVE10',0);
  const merged = new Map<string, Promotion>(); let discount = 0;
  for (const sellerId of new Set(lines.map(line => line.sellerId))) {
    const own = lines.filter(line => line.sellerId === sellerId);
    if (!own[0]!.promoted) continue;
    const promotions = bundlePromotions(own);
    const subtotal = own.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
    const automatic = promotions.reduce((sum, promotion) => sum + promotion.amount, 0);
    for (const promotion of promotions) merged.set(promotion.code, { ...promotion, amount: (merged.get(promotion.code)?.amount ?? 0) + promotion.amount });
    const offer=shopCatalogs[sellerId]?.voucher;
    const code=applied.has('SAVE10')?'SAVE10':offer&&unique.includes(offer.code)&&subtotal>=offer.minimum&&Date.now()<offer.expires?offer.code:undefined;
    const saved=code?Math.floor((subtotal-automatic)/10):0;
    if(code)applied.set(code,(applied.get(code)??0)+saved);
    discount += automatic + saved;
  }
  const order = bundleRules.map(rule => rule.code as string);
  const results=unique.map(code=>applied.has(code)?{code,status:'accepted',...(code==='SAVE10'?{}:{amount:applied.get(code)})}:{code,status:'rejected'});
  const promotions = [...merged.values()].sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code));
  return { results, codes: results.map(row => row.code), promotions, discount };
};
const sourceItems = async (db: PoolClient) => (await db.query('SELECT items FROM snapshots ORDER BY revision DESC LIMIT 1')).rows[0]?.items as SourceItem[] | undefined;
const sellerOf = (item: SourceItem | undefined): Seller => item?.nguoi_ban ? { id: item.nguoi_ban.ma, name: item.nguoi_ban.ten } : defaultSeller;
// Registered shops keep their products in their own databases. ShowMeOut names a shop's offer "<variant>@<shop>" (apps/api/catalog.ts),
// so a line of that shop is priced from that shop's own database, at that shop's price and stock, and sold under that shop's name.
export type ShopCatalog = { name: string; items: () => Promise<SourceItem[] | undefined>;voucher?:{code:string;minimum:number;expires:number} };
let shopCatalogs: Record<string, ShopCatalog> = {};
// Every other registered shop has no database here: its lines are priced from what it imported into ShowMeOut (ADR 0013).
export type ImportedOffer = Pick<SourceItem, 'ten' | 'gia_ban' | 'ton_kho' | 'danh_muc'> & { current: boolean; anh?: string };
export type ImportedShops = (shop: string, id: string) => Promise<{ name: string; item?: ImportedOffer } | undefined>;
let importedShops: ImportedShops | undefined;
export function useShopCatalogs(value: Record<string, ShopCatalog>, imported?: ImportedShops) { shopCatalogs = value; importedShops = imported; }
const SHOP_OFFER = /^(.+)@([a-z0-9][a-z0-9-]{2,39})$/;
// The source row and seller of one variant id: the shared feed's own, or a registered shop's.
async function resolve(variantId: string, shared: () => Promise<SourceItem[] | undefined>):
  Promise<{ item?: Omit<ImportedOffer, 'current'>; current?: boolean; seller: Seller; promoted: boolean } | { error: string }> {
  const match = SHOP_OFFER.exec(variantId);
  const shop = match ? shopCatalogs[match[2]!] : undefined;
  if (match && shop) {
    const items = await shop.items();
    if (!items) return { error: 'catalog_unavailable' };
    return { item: items.find(row => row.ma_bien_the === match[1]), seller: { id: match[2]!, name: shop.name }, promoted: true };
  }
  if (match && importedShops) {
    const found = await importedShops(match[2]!, match[1]!).catch(() => null);
    if (found === null) return { error: 'catalog_unavailable' };
    if (found) return { item: found.item, current: found.item?.current, seller: { id: match[2]!, name: found.name }, promoted: false };
  }
  const items = await shared();
  if (!items) return { error: 'catalog_unavailable' };
  const item = items.find(row => row.ma_bien_the === variantId);
  return { item, seller: sellerOf(item), promoted: true };
}
// The picture address each variant has in its shop's catalog. A picture is decoration: whatever goes wrong here only leaves it out.
export async function photosOf(db: Pick<PoolClient, 'query'>, variantIds: string[]): Promise<Map<string, string>> {
  let shared: Promise<SourceItem[] | undefined> | undefined;
  const found = await Promise.all([...new Set(variantIds)].map(async id => {
    const row = await resolve(id, () => shared ??= sourceItems(db as PoolClient)).catch(() => undefined);
    return [id, row && 'item' in row ? (row.item as { anh?: string } | undefined)?.anh : undefined] as const;
  }));
  return new Map(found.filter((row): row is readonly [string, string] => !!row[1]));
}
// The facts of lines already in a cart, at the prices the cart holds. Unlike priceLines this does not revalidate price or stock, so
// the lines of one seller can be looked at without another seller's stale line failing them.
async function storedFacts(db: PoolClient, lines: { variantId: string; quantity: number; unitPrice: number }[]): Promise<{ error: string } | FactLine[]> {
  let shared: Promise<SourceItem[] | undefined> | undefined;
  const facts: FactLine[] = [];
  for (const line of lines) {
    const found = await resolve(line.variantId, () => shared ??= sourceItems(db));
    if ('error' in found) return found;
    facts.push({ quantity: line.quantity, unitPrice: Number(line.unitPrice), category: mapCategory(found.item?.danh_muc).category, sellerId: found.seller.id, promoted: found.promoted });
  }
  return facts;
}
export async function priceLines(db: PoolClient, requested: { variantId: string; quantity: number }[]): Promise<
  { error: string } | { lines: { variantId: string; title: string; quantity: number; unitPrice: number }[]; subtotal: number; facts: FactLine[];
    sellers: Seller[] }
> {
  if (new Set(requested.map(line => line.variantId)).size !== requested.length) return { error: 'duplicate_variant' } as const;
  let shared: Promise<SourceItem[] | undefined> | undefined;
  const lines = []; const categories: (string | undefined)[] = []; const promoted: boolean[] = []; const sellers: Seller[] = [];
  let subtotal = 0;
  for (const input of requested) {
    const found = await resolve(input.variantId, () => shared ??= sourceItems(db));
    if ('error' in found) return { error: found.error } as const;
    const item = found.item;
    if (!item) return { error: 'variant_not_found' } as const;
    if (found.current === false) return { error: 'variant_unavailable' } as const;
    if (item.ton_kho !== 'con_hang') return { error: 'out_of_stock' } as const;
    const unitPrice = Number(item.gia_ban);
    if (!Number.isSafeInteger(unitPrice) || unitPrice < 0) return { error: 'invalid_price' } as const;
    subtotal += unitPrice * input.quantity;
    if (!Number.isSafeInteger(subtotal)) return { error: 'invalid_total' } as const;
    // Offers of one product differ by seller, so the line names the seller.
    const seller = found.seller;
    lines.push({ variantId: input.variantId, title: seller.id !== defaultSeller.id ? `${item.ten} · ${seller.name}` : item.ten, quantity: input.quantity, unitPrice });
    categories.push(mapCategory(item.danh_muc).category);
    sellers.push(seller); promoted.push(found.promoted);
  }
  return { lines, subtotal, facts: lines.map((line, index) => ({ quantity: line.quantity, unitPrice: line.unitPrice, category: categories[index],
    sellerId: sellers[index]!.id, promoted: promoted[index]! })), sellers } as const;
}

// Why a shop takes no new orders right now, for shops whose orders are paid on delivery (ADR 0016). Nothing: it does.
export type SaleGate = (db: PoolClient, seller: string) => Promise<string | undefined>;
async function closedShop(db: PoolClient, gate: SaleGate | undefined, sellers: Seller[]) {
  for (const id of new Set(sellers.map(seller => seller.id))) { const why = await gate?.(db, id); if (why) return why; }
  return undefined;
}
// The lines of an open checkout at today's price and stock. quantities: what the buyer changed on the order page, 0 to drop a line.
// The cart and the checkout are only written when something is different.
export async function repriceCheckout(db: PoolClient, checkout: { id: string; cart_id: string; seller_id: string }, gate?: SaleGate, quantities?: Record<string, number>): Promise<{ error: string } | { changed: boolean }> {
  const cart = (await db.query('SELECT * FROM carts WHERE id=$1 FOR UPDATE', [checkout.cart_id])).rows[0];
  const wanted = (cart.items as { variantId: string; quantity: number }[]).map(line => ({ variantId: line.variantId, quantity: quantities?.[line.variantId] ?? line.quantity })).filter(line => line.quantity > 0);
  if (!wanted.length) return { error: 'empty_checkout' };
  const priced = await priceLines(db, wanted);
  if ('error' in priced) return { error: priced.error };
  if (priced.sellers.some(seller => seller.id !== checkout.seller_id)) return { error: 'seller_mismatch' };
  const why = await closedShop(db, gate, priced.sellers);
  if (why) return { error: why };
  const voucher = discounts((cart.voucher_codes ?? []) as string[], priced.facts);
  const shape = (lines: { variantId: string; quantity: number; unitPrice: number }[]) => JSON.stringify(lines.map(line => [line.variantId, line.quantity, Number(line.unitPrice)]));
  if (shape(cart.items) === shape(priced.lines) && Number(cart.discount) === voucher.discount) return { changed: false };
  await db.query(`UPDATE carts SET items=$1,subtotal=$2,discount=$3,total=$2::bigint-$3::bigint,voucher_codes=$4,voucher_results=$5,promotions=$6,revision=revision+1,updated_at=now() WHERE id=$7`,
    [JSON.stringify(priced.lines), priced.subtotal, voucher.discount, JSON.stringify(voucher.codes), JSON.stringify(voucher.results), JSON.stringify(voucher.promotions), checkout.cart_id]);
  await db.query('UPDATE checkouts SET total=$1,revision=revision+1,updated_at=now() WHERE id=$2', [priced.subtotal - voucher.discount, checkout.id]);
  return { changed: true };
}

async function apply(db: PoolClient, input: RetailerOperation, hostedOrigin: string, payOnDelivery: boolean, gate?: SaleGate): Promise<Outcome> {
  if (input.type === 'create_cart') {
    await db.query("UPDATE carts SET status='canceled',revision=revision+1,updated_at=now() WHERE owner_key=$1 AND status='active' AND expires_at<=now()", [input.ownerKey]);
    const priced = await priceLines(db, input.items);
    if ('error' in priced) return failed(priced.error);
    const closed = await closedShop(db, gate, priced.sellers);
    if (closed) return failed(closed);
    const voucher = discounts(input.codes ?? [], priced.facts);
    const result = await db.query(`INSERT INTO carts(owner_key,status,currency,items,subtotal,total,discount,voucher_codes,voucher_results,promotions)
      VALUES($1,'active','VND',$2,$3,$3::bigint-$4::bigint,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING *`,
    [input.ownerKey, JSON.stringify(priced.lines), priced.subtotal, voucher.discount, JSON.stringify(voucher.codes), JSON.stringify(voucher.results),
      JSON.stringify(voucher.promotions)]);
    return result.rowCount ? { status: 'succeeded', cart: cartView(result.rows[0]) } : failed('active_cart_exists');
  }
  if (input.type === 'replace_cart' || input.type === 'set_vouchers' || input.type === 'cancel_cart' || input.type === 'create_checkout') {
    const cart = (await db.query('SELECT * FROM carts WHERE id=$1 AND owner_key=$2 FOR UPDATE', [input.cartId, input.ownerKey])).rows[0];
    if (!cart) return failed('cart_not_found');
    if (new Date(cart.expires_at) <= new Date()) return failed('cart_expired');
    if (cart.revision !== input.expectedRevision) return failed('revision_conflict');
    if (input.type === 'create_checkout') {
      const existing = (await db.query('SELECT * FROM checkouts WHERE cart_id=$1 AND owner_key=$2 FOR UPDATE', [input.cartId, input.ownerKey])).rows[0];
      if (existing) {
        // The demo's unexpired handoff state maps to requires_escalation, not literal UCP incomplete.
        if (existing.status !== 'requires_buyer') return failed('checkout_not_active');
        const expiresAt = new Date(existing.continuation_expires_at);
        if (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date()) return failed('checkout_expired');
        const checkout = { ...checkoutView(existing), cart: cartView(cart),
          continueUrl: await continuationUrl(db, existing, hostedOrigin) };
        const valid = RetailerCheckoutSchema.safeParse({ ...checkout, expiresAt: expiresAt.toISOString() });
        if (!valid.success || !checkout.continueUrl) return failed('checkout_state_conflict');
        return { status: 'succeeded', checkout: valid.data };
      }
    }
    if (cart.status !== 'active') return failed('cart_not_active');
    if (input.type === 'replace_cart') {
      const priced = await priceLines(db, input.items);
      if ('error' in priced) return failed(priced.error);
      const closed = await closedShop(db, gate, priced.sellers);
      if (closed) return failed(closed);
      const voucher = discounts(input.codes ?? [], priced.facts);
      const row = (await db.query(`UPDATE carts SET items=$1,subtotal=$2,discount=$4,total=$2::bigint-$4::bigint,voucher_codes=$5,voucher_results=$6,
        promotions=$7,revision=revision+1,updated_at=now() WHERE id=$3 RETURNING *`,
      [JSON.stringify(priced.lines), priced.subtotal, input.cartId, voucher.discount, JSON.stringify(voucher.codes), JSON.stringify(voucher.results),
        JSON.stringify(voucher.promotions)])).rows[0];
      return { status: 'succeeded', cart: cartView(row) };
    }
    if (input.type === 'set_vouchers') {
      const facts = await storedFacts(db, cart.items);
      if ('error' in facts) return failed(facts.error);
      const voucher = discounts(input.codes, facts);
      const row = (await db.query(`UPDATE carts SET voucher_codes=$1,voucher_results=$2,discount=$3,total=subtotal-$3,
        revision=revision+1,updated_at=now() WHERE id=$4 RETURNING *`, [JSON.stringify(voucher.codes), JSON.stringify(voucher.results), voucher.discount, input.cartId])).rows[0];
      return { status: 'succeeded', cart: cartView(row) };
    }
    if (input.type === 'cancel_cart') {
      const row = (await db.query("UPDATE carts SET status='canceled',revision=revision+1,updated_at=now() WHERE id=$1 RETURNING *", [input.cartId])).rows[0];
      return { status: 'succeeded', cart: cartView(row) };
    }
    if (!cart.items.length) return failed('empty_cart');
    // One checkout per seller: a cart holding several sellers' lines is checked out one seller at a time, and the shopper
    // confirms each on that seller's hosted page.
    // Without a sellerId (a client unaware of the split), the seller of the cart's first line is checked out; the shopper then
    // checks out the remaining sellers the same way.
    const facts = await storedFacts(db, cart.items);
    if ('error' in facts) return failed(facts.error);
    const sellerIds = [...new Set(facts.map(line => line.sellerId))];
    const sellerId = input.sellerId ?? facts[0]!.sellerId;
    if (!sellerIds.includes(sellerId)) return failed('seller_not_in_cart');
    // Revalidate retailer price/stock at checkout, even if the catalog snapshot is unchanged, but only for the lines being checked
    // out: another seller's line that went out of stock or changed price is that seller's problem when it is checked out.
    const mine = cart.items.filter((_: unknown, index: number) => facts[index]!.sellerId === sellerId);
    const current = await priceLines(db, mine.map((line: { variantId: string; quantity: number }) => ({ variantId: line.variantId, quantity: line.quantity })));
    if ('error' in current) return failed(current.error);
    if (current.subtotal !== mine.reduce((sum: number, line: { quantity: number; unitPrice: number }) => sum + line.quantity * Number(line.unitPrice), 0))
      return failed('price_changed');
    const seller = current.sellers[0]!;
    const closed = await closedShop(db, gate, current.sellers);
    if (closed) return failed(closed);
    let target = cart;
    if (sellerIds.length > 1) {
      // Move this seller's lines into their own (checked-out) cart; the rest stays in the open cart as it was, with its vouchers.
      // Pricing is per seller, so neither part's promotions or voucher change by the split.
      const rest = cart.items.filter((_: unknown, index: number) => facts[index]!.sellerId !== sellerId);
      const keptFacts = facts.filter(line => line.sellerId !== sellerId);
      const keptSubtotal = keptFacts.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
      const codes = (cart.voucher_codes ?? []) as string[];
      const forShops=(facts:FactLine[])=>codes.filter(code=>!Object.values(shopCatalogs).some(s=>s.voucher?.code===code)
        ||facts.some(line=>shopCatalogs[line.sellerId]?.voucher?.code===code));
      const splitVoucher = discounts(forShops(current.facts), current.facts); const keptVoucher = discounts(forShops(keptFacts), keptFacts);
      target = (await db.query(`INSERT INTO carts(owner_key,status,currency,items,subtotal,total,discount,voucher_codes,voucher_results,promotions,expires_at)
        VALUES($1,'checked_out','VND',$2,$3,$3::bigint-$4::bigint,$4,$5,$6,$7,$8) RETURNING *`,
      [input.ownerKey, JSON.stringify(current.lines), current.subtotal, splitVoucher.discount, JSON.stringify(splitVoucher.codes),
        JSON.stringify(splitVoucher.results), JSON.stringify(splitVoucher.promotions), cart.expires_at])).rows[0];
      await db.query(`UPDATE carts SET items=$1,subtotal=$2,discount=$3,total=$2::bigint-$3::bigint,voucher_codes=$4,voucher_results=$5,promotions=$6,
        revision=revision+1,updated_at=now() WHERE id=$7`, [JSON.stringify(rest), keptSubtotal, keptVoucher.discount, JSON.stringify(keptVoucher.codes),
        JSON.stringify(keptVoucher.results), JSON.stringify(keptVoucher.promotions), input.cartId]);
    }
    const continuation = randomBytes(32).toString('base64url');
    const inserted = await db.query(`INSERT INTO checkouts(cart_id,owner_key,status,currency,total,buyer_subject,continuation_hash,continuation_expires_at,seller_id,seller_name,pay_on_delivery,channel)
      VALUES($1,$2,'requires_buyer','VND',$3,$4,$5,now()+interval '30 minutes',$6,$7,$8,$9) ON CONFLICT(cart_id) DO NOTHING RETURNING *`,
    [target.id, input.ownerKey, target.total, input.buyerSubject ?? null, createHash('sha256').update(continuation).digest('hex'), seller.id, seller.name, payOnDelivery, input.channel ?? null]);
    if (!inserted.rowCount) return failed('checkout_exists');
    const checkedOut = (await db.query("UPDATE carts SET status='checked_out',revision=revision+1,updated_at=now() WHERE id=$1 RETURNING *", [target.id])).rows[0];
    return { status: 'succeeded', checkout: { ...checkoutView(inserted.rows[0]),
      ...(target.id !== input.cartId ? { cart: cartView(checkedOut), sourceCartId: input.cartId } : {}),
      continueUrl: `${hostedOrigin}/checkout/continue?token=${encodeURIComponent(continuation)}` } };
  }
  const checkout = (await db.query('SELECT * FROM checkouts WHERE id=$1 AND owner_key=$2 FOR UPDATE', [input.checkoutId, input.ownerKey])).rows[0];
  if (!checkout) return failed('checkout_not_found');
  if (checkout.status !== 'requires_buyer') return failed('checkout_not_active');
  if (new Date(checkout.continuation_expires_at) <= new Date()) return failed('checkout_expired');
  if (checkout.revision !== input.expectedRevision) return failed('revision_conflict');
  if (input.type === 'update_checkout') {
    if (!input.items.length) return failed('empty_checkout');
    const priced = await priceLines(db, input.items);
    if ('error' in priced) return failed(priced.error);
    // A checkout belongs to one seller (its hosted page carries that shop's name): it cannot take another seller's lines.
    if (checkout.seller_id && priced.sellers.some(seller => seller.id !== checkout.seller_id)) return failed('seller_mismatch');
    const closed = await closedShop(db, gate, priced.sellers);
    if (closed) return failed(closed);
    const voucher = discounts(input.codes ?? [], priced.facts);
    await db.query(`UPDATE carts SET items=$1,subtotal=$2,total=$2::bigint-$3::bigint,discount=$3,voucher_codes=$4,voucher_results=$5,
      promotions=$7,revision=revision+1,updated_at=now() WHERE id=$6`,
    [JSON.stringify(priced.lines), priced.subtotal, voucher.discount, JSON.stringify(voucher.codes), JSON.stringify(voucher.results), checkout.cart_id,
      JSON.stringify(voucher.promotions)]);
    const row = (await db.query('UPDATE checkouts SET total=$1,revision=revision+1,updated_at=now() WHERE id=$2 RETURNING *',
      [priced.subtotal-voucher.discount, input.checkoutId])).rows[0];
    return { status: 'succeeded', checkout: checkoutView(row) };
  }
  const row = (await db.query("UPDATE checkouts SET status='canceled',revision=revision+1,updated_at=now() WHERE id=$1 RETURNING *", [input.checkoutId])).rows[0];
  const returned = 'returnToCart' in input && input.returnToCart ? await returnLines(db, input.ownerKey, checkout.cart_id) : undefined;
  return { status: 'succeeded', checkout: checkoutView(row), ...(returned ? { cart: cartView(returned) } : {}) };
}

// A canceled checkout puts its lines back where the shopper keeps shopping: into their open cart (quantities of the same item add
// up), or into a new open cart when there is none. The returned lines are priced again like any add; the open cart's other lines keep
// the prices they had, so another shop's stale line never stops the return. Promotions and the voucher are worked out again for the
// whole cart. If the returned lines cannot be priced now (sold out, gone, cart expired) the checkout is still canceled and nothing
// is put back.
async function returnLines(db: PoolClient, ownerKey: string, cartId: string) {
  type Line = { variantId: string; title: string; quantity: number; unitPrice: number };
  const own = (await db.query('SELECT * FROM carts WHERE id=$1 AND owner_key=$2', [cartId, ownerKey])).rows[0];
  if (!own?.items?.length || new Date(own.expires_at) <= new Date()) return undefined;
  await db.query("UPDATE carts SET status='canceled',revision=revision+1,updated_at=now() WHERE owner_key=$1 AND status='active' AND expires_at<=now()", [ownerKey]);
  const open = (await db.query("SELECT * FROM carts WHERE owner_key=$1 AND status='active' FOR UPDATE", [ownerKey])).rows[0];
  const kept = (open?.items ?? []) as Line[], back = own.items as Line[];
  const priced = await priceLines(db, back.map(line => ({ variantId: line.variantId,
    quantity: line.quantity + (kept.find(row => row.variantId === line.variantId)?.quantity ?? 0) })));
  if ('error' in priced) return undefined;
  const others = kept.filter(row => !back.some(line => line.variantId === row.variantId));
  const facts = await storedFacts(db, others);
  if ('error' in facts) return undefined;
  const lines = [...others, ...priced.lines];
  const subtotal = lines.reduce((sum, line) => sum + line.quantity * Number(line.unitPrice), 0);
  const voucher = discounts(((open ?? own).voucher_codes ?? []) as string[], [...facts, ...priced.facts]);
  const values = [JSON.stringify(lines), subtotal, voucher.discount, JSON.stringify(voucher.codes), JSON.stringify(voucher.results),
    JSON.stringify(voucher.promotions)];
  if (open) return (await db.query(`UPDATE carts SET items=$1,subtotal=$2,discount=$3,total=$2::bigint-$3::bigint,voucher_codes=$4,voucher_results=$5,
    promotions=$6,revision=revision+1,updated_at=now() WHERE id=$7 RETURNING *`, [...values, open.id])).rows[0];
  return (await db.query(`INSERT INTO carts(owner_key,status,currency,items,subtotal,discount,total,voucher_codes,voucher_results,promotions,expires_at)
    VALUES($1,'active','VND',$2,$3,$4,$3::bigint-$4::bigint,$5,$6,$7,$8) RETURNING *`, [ownerKey, ...values, own.expires_at])).rows[0];
}

export async function executeRetailerOperation(pool: Pool, raw: unknown, hostedOrigin = 'https://retailer.example', payOnDelivery = false, gate?: SaleGate) {
  const input = RetailerOperationSchema.parse(raw);
  const { operationId, ...intent } = input;
  const hash = createHash('sha256').update(JSON.stringify(intent)).digest('hex');
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const inserted = await db.query(`INSERT INTO retailer_operations(operation_id,owner_key,kind,request_hash,outcome)
      VALUES($1,$2,$3,$4,'{}') ON CONFLICT DO NOTHING RETURNING operation_id`, [operationId, input.ownerKey, input.type, hash]);
    if (!inserted.rowCount) {
      const existing = (await db.query('SELECT owner_key,request_hash,outcome FROM retailer_operations WHERE operation_id=$1', [operationId])).rows[0];
      if (!existing || existing.owner_key !== input.ownerKey || existing.request_hash !== hash) throw new AppError('operation_payload_conflict', 409);
      await db.query('COMMIT');
      return existing.outcome as Outcome;
    }
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('retailer:capacity',0))");
    if (Number((await db.query('SELECT count(*) FROM retailer_operations')).rows[0].count) > 50000) throw new AppError('retailer_capacity_reached', 503);
    const cartCapacity = input.type === 'create_cart' && Number((await db.query('SELECT count(*) FROM carts')).rows[0].count) >= 10000;
    const outcome = cartCapacity ? failed('retailer_capacity_reached') : await apply(db, input, hostedOrigin, payOnDelivery, gate);
    await db.query('UPDATE retailer_operations SET outcome=$1 WHERE operation_id=$2', [outcome, operationId]);
    await db.query('COMMIT');
    return outcome;
  } catch (error) { await db.query('ROLLBACK'); throw error; }
  finally { db.release(); }
}

export async function lookupRetailerOperation(pool: Pool, operationId: string, ownerKey: string): Promise<Outcome | null> {
  const row = (await pool.query('SELECT outcome FROM retailer_operations WHERE operation_id=$1 AND owner_key=$2 AND expires_at>now()',
    [operationId, ownerKey])).rows[0];
  return row?.outcome as Outcome | undefined ?? null;
}

export function registerRetailerCommerce(app: FastifyInstance, pool: Pool, allowTestFaults = false, hostedOrigin = 'https://retailer.example', payOnDelivery = false, gate?: SaleGate) {
  app.post('/commerce/operations', async (request, reply) => {
    const outcome = await executeRetailerOperation(pool, request.body, hostedOrigin, payOnDelivery, gate);
    if (allowTestFaults && request.headers['x-test-fault'] === 'drop_after_commit') {
      reply.hijack(); reply.raw.destroy(); return;
    }
    return outcome;
  });
  app.get('/commerce/operations/:id', async request => {
    const { id } = request.params as { id: string }; const ownerKey = String((request.query as { ownerKey?: string }).ownerKey ?? '');
    const outcome = await lookupRetailerOperation(pool, id, ownerKey);
    if (!outcome) throw new AppError('operation_not_found', 404);
    return outcome;
  });
  app.get('/commerce/carts/:id', async request => {
    const { id } = request.params as { id: string }; const ownerKey = String((request.query as { ownerKey?: string }).ownerKey ?? '');
    const row = (await pool.query('SELECT * FROM carts WHERE id=$1 AND owner_key=$2', [id, ownerKey])).rows[0];
    if (!row) throw new AppError('cart_not_found', 404);
    return cartView(row);
  });
  app.get('/commerce/checkouts/:id', async request => {
    const { id } = request.params as { id: string }; const ownerKey = String((request.query as { ownerKey?: string }).ownerKey ?? '');
    const row = (await pool.query(`SELECT c.*,o.id AS order_id FROM checkouts c LEFT JOIN orders o ON o.checkout_id=c.id
      WHERE c.id=$1 AND c.owner_key=$2`, [id, ownerKey])).rows[0];
    if (!row) throw new AppError('checkout_not_found', 404);
    row.continue_url = await continuationUrl(pool, row, hostedOrigin);
    row.cart = cartView((await pool.query('SELECT * FROM carts WHERE id=$1 AND owner_key=$2', [row.cart_id, ownerKey])).rows[0]);
    return checkoutView(row);
  });
  app.get('/commerce/orders/:id', async request => {
    const { id } = request.params as { id: string }; const ownerKey = String((request.query as { ownerKey?: string }).ownerKey ?? '');
    const row = (await pool.query(`SELECT o.id,o.checkout_id,o.status,o.currency,o.total,o.revision,o.created_at,c.stage,c.code,c.shipping_fee FROM orders o
      LEFT JOIN cod_orders c ON c.order_id=o.id WHERE o.id=$1 AND o.owner_key=$2`, [id, ownerKey])).rows[0];
    if (!row) throw new AppError('order_not_found', 404);
    const { checkout_id, stage, code, shipping_fee, ...order } = row;
    return { ...order, checkoutId: checkout_id, total: Number(order.total), ...(stage ? { stage, code } : {}), ...(shipping_fee === null ? {} : { shippingFee: Number(shipping_fee) }) };
  });
}
