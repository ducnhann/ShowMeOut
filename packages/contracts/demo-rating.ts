// One synthetic review aggregate per seller and product, shared by all sizes and colours.
export function demoRating(shop: string, product: string) {
  let seed = 0;
  for (const char of shop + '/' + product) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
  return {
    rating: (42 + seed % 8) / 10,
    review_count: 25 + Math.floor(seed / 8) % 2400,
    rating_updated_at: new Date().toISOString().slice(0, 10) + 'T00:00:00Z',
  };
}
