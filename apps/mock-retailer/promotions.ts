// Synthetic bundle rules, applied automatically by the retailer whenever cart lines are priced. The amounts are invented for the
// demo. A code-based voucher (SAVE10) is applied afterwards, on the subtotal left after these promotions.
export type Promotion = { code: string; title: string; amount: number };
type PricedLine = { quantity: number; unitPrice: number; category?: string };

export const bundleRules = [
  { code: 'TOP_BOTTOM_COMBO', title: 'Top + bottom combo: 50,000 VND off each set' },
  { code: 'SOCKS_2_PLUS', title: 'Buy 2 or more pairs of socks: 10% off socks' },
] as const;

export function bundlePromotions(lines: PricedLine[]): Promotion[] {
  const of = (category: string) => lines.filter(line => line.category === category);
  const quantity = (category: string) => of(category).reduce((sum, line) => sum + line.quantity, 0);
  const promotions: Promotion[] = [];
  // Each top paired with a pair of trousers is one set; every top costs more than the set discount, so it never exceeds the subtotal.
  const sets = Math.min(quantity('tops'), quantity('bottoms'));
  if (sets > 0) promotions.push({ ...bundleRules[0], amount: sets * 50000 });
  if (quantity('socks') >= 2) {
    const amount = Math.floor(of('socks').reduce((sum, line) => sum + line.quantity * line.unitPrice, 0) / 10);
    if (amount > 0) promotions.push({ ...bundleRules[1], amount });
  }
  return promotions;
}
