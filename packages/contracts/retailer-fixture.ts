import type { SourceItem } from './catalog.ts';
export const retailerItems: SourceItem[] = ['M', 'L'].map(size => ({
  ma_san_pham: 'shirt-01', ma_bien_the: `shirt-01-${size}`, ten: `Áo thun xanh ${size}`,
  gia_ban: '150000', tien_te: 'VND', ton_kho: 'con_hang', revision: 1,
  url: `https://retailer.example/products/shirt-01?size=${size}`,
  anh: 'https://retailer.example/assets/shirt.svg',
}));

const otherProducts = [
  ['shirt-02', 'Áo thun trắng'], ['shirt-03', 'Áo thun đen'], ['shirt-04', 'Áo thun đỏ'],
  ['shirt-05', 'Áo thun vàng'], ['polo-01', 'Áo polo xanh'], ['polo-02', 'Áo polo trắng'],
  ['hoodie-01', 'Áo hoodie xám'], ['hoodie-02', 'Áo hoodie đen'], ['jacket-01', 'Áo khoác gió'],
  ['jacket-02', 'Áo khoác denim'], ['jeans-01', 'Quần jean xanh'], ['jeans-02', 'Quần jean đen'],
  ['pants-01', 'Quần kaki nâu'], ['pants-02', 'Quần tây xám'], ['shorts-01', 'Quần short be'],
  ['shorts-02', 'Quần short xanh'], ['skirt-01', 'Chân váy đen'], ['skirt-02', 'Chân váy xanh'],
  ['dress-01', 'Váy liền hoa'], ['dress-02', 'Váy liền trắng'], ['socks-01', 'Vớ thể thao trắng'],
  ['socks-02', 'Vớ thể thao đen'], ['cap-01', 'Mũ lưỡi trai xanh'], ['cap-02', 'Mũ lưỡi trai đen'],
  ['scarf-01', 'Khăn choàng đỏ'], ['scarf-02', 'Khăn choàng be'], ['bag-01', 'Túi vải nâu'],
  ['bag-02', 'Túi vải xanh'], ['belt-01', 'Thắt lưng da'],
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
  { ma: 'tiem-ao-pho', ten: 'Tiệm Áo Phố', priceDelta: -10000, fee: 25000, days: [3, 6] },
  { ma: 'kho-24h', ten: 'Kho Thời Trang 24h', priceDelta: 15000, fee: 0, days: [1, 2] },
] as const;
const colorOf: Record<string, string> = {
  'shirt-01': 'xanh', 'shirt-02': 'trắng', 'shirt-03': 'đen', 'shirt-04': 'đỏ', 'shirt-05': 'vàng', 'polo-01': 'xanh', 'polo-02': 'trắng',
  'hoodie-01': 'xám', 'hoodie-02': 'đen', 'jacket-01': 'xanh rêu', 'jacket-02': 'xanh denim', 'jeans-01': 'xanh', 'jeans-02': 'đen',
  'pants-01': 'nâu', 'pants-02': 'xám', 'shorts-01': 'be', 'shorts-02': 'xanh', 'skirt-01': 'đen', 'skirt-02': 'xanh', 'dress-01': 'hoa',
  'dress-02': 'trắng', 'socks-01': 'trắng', 'socks-02': 'đen', 'cap-01': 'xanh', 'cap-02': 'đen', 'scarf-01': 'đỏ', 'scarf-02': 'be',
  'bag-01': 'nâu', 'bag-02': 'xanh', 'belt-01': 'nâu',
};
const categoryOf = (id: string) => /^(shirt|polo|hoodie|jacket)/.test(id) ? 'ao' : /^(jeans|pants|shorts|jogger)/.test(id) ? 'quan' :
  /^(skirt|dress)/.test(id) ? 'vay' : /^socks/.test(id) ? 'vo' : 'phu_kien';
const slug = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-');
type MarketProduct = { id: string; title: string; colors: string[]; sizes: string[]; price: number; multiColor: boolean };
const marketProducts: MarketProduct[] = [
  { id: 'shirt-01', title: 'Áo thun xanh', colors: ['xanh'], sizes: ['M', 'L'], price: 150000, multiColor: false },
  ...otherProducts.map(([id, title], index) => ({ id, title, colors: [colorOf[id]!], sizes: ['M', 'L'], price: 80000 + index * 10000, multiColor: false })),
  { id: 'polo-03', title: 'Áo polo basic', colors: ['trắng', 'xanh navy'], sizes: ['M', 'L'], price: 219000, multiColor: true },
  { id: 'jogger-01', title: 'Quần jogger', colors: ['đen', 'xám'], sizes: ['M', 'L', 'XL'], price: 259000, multiColor: true },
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
        ton_kho: product.id === 'hoodie-02' && size === 'L' && seller.ma === 'tiem-ao-pho' ? 'tam_het' as const : 'con_hang' as const,
        revision, url: `https://retailer.example/products/${product.id}?size=${size}`,
        anh: `${assets}/assets/${product.id}-${slug(color)}.svg`,
        ten_san_pham: product.title, danh_muc: categoryOf(product.id), thuoc_tinh: { kich_co: size, mau: color },
        nguoi_ban: { ma: seller.ma, ten: seller.ten },
        giao_hang: { phi: String(seller.fee), ngay_toi_thieu: seller.days[0], ngay_toi_da: seller.days[1] },
      };
    })));
  });
}
