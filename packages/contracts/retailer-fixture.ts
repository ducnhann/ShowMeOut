import type { SourceItem } from './catalog.ts';
export const retailerItems: SourceItem[] = ['M', 'L'].map(size => ({
  ma_san_pham: 'shirt-01', ma_bien_the: `shirt-01-${size}`, ten: `Blue tee ${size}`,
  gia_ban: '150000', tien_te: 'VND', ton_kho: 'con_hang', revision: 1,
  url: `https://retailer.example/products/shirt-01?size=${size}`,
  anh: 'https://retailer.example/assets/shirt.svg',
}));

const otherProducts = [
  ['shirt-02', 'White tee'], ['shirt-03', 'Black tee'], ['shirt-04', 'Red tee'],
  ['shirt-05', 'Yellow tee'], ['polo-01', 'Blue polo shirt'], ['polo-02', 'White polo shirt'],
  ['hoodie-01', 'Grey hoodie'], ['hoodie-02', 'Black hoodie'], ['jacket-01', 'Windbreaker jacket'],
  ['jacket-02', 'Denim jacket'], ['jeans-01', 'Blue jeans'], ['jeans-02', 'Black jeans'],
  ['pants-01', 'Brown chinos'], ['pants-02', 'Grey trousers'], ['shorts-01', 'Beige shorts'],
  ['shorts-02', 'Blue shorts'], ['skirt-01', 'Black skirt'], ['skirt-02', 'Blue skirt'],
  ['dress-01', 'Floral dress'], ['dress-02', 'White dress'], ['socks-01', 'White sports socks'],
  ['socks-02', 'Black sports socks'], ['cap-01', 'Blue baseball cap'], ['cap-02', 'Black baseball cap'],
  ['scarf-01', 'Red scarf'], ['scarf-02', 'Beige scarf'], ['bag-01', 'Brown canvas bag'],
  ['bag-02', 'Blue canvas bag'], ['belt-01', 'Leather belt'],
] as const;
export const expandedRetailerItems: SourceItem[] = [
  ...retailerItems,
  ...otherProducts.flatMap(([id, name], index) => ['M', 'L'].map(size => ({
    ma_san_pham: id, ma_bien_the: `${id}-${size}`, ten: `${name} ${size}`,
    gia_ban: String(80000 + index * 10000), tien_te: 'VND' as const,
    ton_kho: 'con_hang' as const, revision: 2,
    url: `https://retailer.example/products/${id}?size=${size}`,
    anh: 'https://retailer.example/assets/shirt.svg',
  }))),
];

// Synthetic marketplace snapshot (revision 3): the same products, now with explicit size/colour options, a category, an image per
// product colour and offers from two or three synthetic sellers. Every offer is its own retailer variant (its own price, delivery
// fee and estimate), so the retailer prices each cart line from its snapshot exactly as before. All sellers, prices and delivery
// figures are invented for the demo. Official offers keep the earlier variant ids, so the catalog identities carry over.
export const syntheticSellers = [
  { ma: 'smo-official', ten: 'ShowMeOut Official', priceDelta: 0, fee: 20000, days: [2, 4] },
  { ma: 'street-style', ten: 'Street Style Shop', priceDelta: -10000, fee: 25000, days: [3, 6] },
  { ma: 'depot-24h', ten: 'Fashion Depot 24h', priceDelta: 15000, fee: 0, days: [1, 2] },
] as const;
const colorOf: Record<string, string> = {
  'shirt-01': 'blue', 'shirt-02': 'white', 'shirt-03': 'black', 'shirt-04': 'red', 'shirt-05': 'yellow', 'polo-01': 'blue', 'polo-02': 'white',
  'hoodie-01': 'grey', 'hoodie-02': 'black', 'jacket-01': 'olive', 'jacket-02': 'denim blue', 'jeans-01': 'blue', 'jeans-02': 'black',
  'pants-01': 'brown', 'pants-02': 'grey', 'shorts-01': 'beige', 'shorts-02': 'blue', 'skirt-01': 'black', 'skirt-02': 'blue', 'dress-01': 'floral',
  'dress-02': 'white', 'socks-01': 'white', 'socks-02': 'black', 'cap-01': 'blue', 'cap-02': 'black', 'scarf-01': 'red', 'scarf-02': 'beige',
  'bag-01': 'brown', 'bag-02': 'blue', 'belt-01': 'brown',
};
const categoryOf = (id: string) => /^(shirt|polo|hoodie|jacket)/.test(id) ? 'tops' : /^(jeans|pants|shorts|jogger)/.test(id) ? 'bottoms' :
  /^(skirt|dress)/.test(id) ? 'dresses' : /^socks/.test(id) ? 'socks' : 'accessories';
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-');
type MarketProduct = { id: string; title: string; colors: string[]; sizes: string[]; price: number; multiColor: boolean };
const marketProducts: MarketProduct[] = [
  { id: 'shirt-01', title: 'Blue tee', colors: ['blue'], sizes: ['M', 'L'], price: 150000, multiColor: false },
  ...otherProducts.map(([id, title], index) => ({ id, title, colors: [colorOf[id]!], sizes: ['M', 'L'], price: 80000 + index * 10000, multiColor: false })),
  { id: 'polo-03', title: 'Basic polo shirt', colors: ['white', 'navy'], sizes: ['M', 'L'], price: 219000, multiColor: true },
  { id: 'jogger-01', title: 'Joggers', colors: ['black', 'grey'], sizes: ['M', 'L', 'XL'], price: 259000, multiColor: true },
];
export function marketplaceRetailerItems(assetOrigin = 'https://retailer.example', revision = 3): SourceItem[] {
  const assets = new URL(assetOrigin).origin;
  return marketProducts.flatMap((product, index) => {
    // The official seller lists everything and at least one other seller lists each product: every product has 2-3 offers.
    const sellers = syntheticSellers.filter((seller, at) => at === 0 || (at === 1 ? index % 2 === 0 : index % 2 === 1 || index % 3 === 0));
    return product.colors.flatMap(color => product.sizes.flatMap(size => sellers.map(seller => {
      const base = product.multiColor ? `${product.id}-${slug(color)}-${size}` : `${product.id}-${size}`;
      return {
        ma_san_pham: product.id, ma_bien_the: seller.ma === 'smo-official' ? base : `${base}~${seller.ma}`,
        ten: product.multiColor ? `${product.title} ${color} ${size}` : `${product.title} ${size}`,
        gia_ban: String(product.price + seller.priceDelta), tien_te: 'VND' as const,
        // One synthetic offer is out of stock, to show an unavailable seller next to available ones.
        ton_kho: product.id === 'hoodie-02' && size === 'L' && seller.ma === 'street-style' ? 'tam_het' as const : 'con_hang' as const,
        revision, url: `https://retailer.example/products/${product.id}?size=${size}`,
        anh: `${assets}/assets/${product.id}-${slug(color)}.svg`,
        ten_san_pham: product.title, danh_muc: categoryOf(product.id), thuoc_tinh: { kich_co: size, mau: color },
        nguoi_ban: { ma: seller.ma, ten: seller.ten },
        giao_hang: { phi: String(seller.fee), ngay_toi_thieu: seller.days[0], ngay_toi_da: seller.days[1] },
      };
    })));
  });
}
