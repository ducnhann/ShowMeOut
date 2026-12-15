import {demoRating} from './demo-rating.ts';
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

import { productPhotos } from './product-photos.ts';
import { productAttributes } from './taxonomy.ts';
// Synthetic marketplace snapshot (revision 3): the same products, now with explicit size/colour options, a category, an image per
// product colour and offers from two or three synthetic sellers. Every offer is its own retailer variant (its own price, delivery
// fee and estimate), so the retailer prices each cart line from its snapshot exactly as before. All sellers, prices and delivery
// figures are invented for the demo. Mây Studio offers keep the earlier variant ids, so the catalog identities carry over.
export const syntheticSellers = [
  { ma: 'smo-official', ten: 'Mây Studio', priceDelta: 0, fee: 20000, days: [2, 4] },
  { ma: 'street-style', ten: 'Street Style Shop', priceDelta: -10000, fee: 25000, days: [3, 6] },
  { ma: 'depot-24h', ten: 'Fashion Depot 24h', priceDelta: 15000, fee: 0, days: [1, 2] },
  // Added with the wider catalog (revision 5 of the live stack): they sell only the newer products, so the earlier offers stay as they were.
  { ma: 'urban-outlet', ten: 'Urban Outlet', priceDelta: -20000, fee: 30000, days: [4, 7] },
  { ma: 'sneaker-hub', ten: 'Sneaker Hub', priceDelta: 5000, fee: 15000, days: [2, 3] },
  { ma: 'saigon-basics', ten: 'Saigon Basics', priceDelta: -5000, fee: 10000, days: [2, 5] },
] as const;
type SellerCode = typeof syntheticSellers[number]['ma'];
const colorOf: Record<string, string> = {
  'shirt-01': 'blue', 'shirt-02': 'white', 'shirt-03': 'black', 'shirt-04': 'red', 'shirt-05': 'yellow', 'polo-01': 'blue', 'polo-02': 'white',
  'hoodie-01': 'grey', 'hoodie-02': 'black', 'jacket-01': 'olive', 'jacket-02': 'denim blue', 'jeans-01': 'blue', 'jeans-02': 'black',
  'pants-01': 'brown', 'pants-02': 'grey', 'shorts-01': 'beige', 'shorts-02': 'blue', 'skirt-01': 'black', 'skirt-02': 'blue', 'dress-01': 'floral',
  'dress-02': 'white', 'socks-01': 'white', 'socks-02': 'black', 'cap-01': 'blue', 'cap-02': 'black', 'scarf-01': 'red', 'scarf-02': 'beige',
  'bag-01': 'brown', 'bag-02': 'blue', 'belt-01': 'brown',
};
const categoryOf = (id: string) => /^(shirt|polo|hoodie|jacket|tank|crop|sweater|cardigan|blazer|coat)/.test(id) ? 'tops' :
  /^(jeans|pants|shorts|jogger|leggings|swim)/.test(id) ? 'bottoms' : /^(skirt|dress)/.test(id) ? 'dresses' : /^socks/.test(id) ? 'socks' :
  /^shoes/.test(id) ? 'shoes' : 'accessories';
// Some shops name their categories in their own words, as real retailers do; ShowMeOut maps them to its system taxonomy on import
// (system-taxonomy.ts). Saigon Basics writes Vietnamese, Sneaker Hub writes its own English labels.
const shopWords: Record<string, Record<string, string>> = {
  'saigon-basics': { tops: 'Áo', bottoms: 'Quần', dresses: 'Váy đầm', socks: 'Tất vớ', shoes: 'Giày dép', accessories: 'Phụ kiện' },
  'sneaker-hub': { tops: 'Shirts & Tops', bottoms: 'Pants', dresses: 'Dresses', socks: 'Hosiery', shoes: 'Footwear', accessories: 'Accessories' },
};
export const sellerCategoryWord = (sellerId: string, category: string) => shopWords[sellerId]?.[category] ?? category;
// The product's own facts (taxonomy.ts) in the feed's field names; a product without them is still sold, only less findable by need.
const attributesOf = (id: string) => {
  const facts = productAttributes[id];
  return facts ? { dac_diem: { loai: facts.type, dip: facts.occasions, mua: facts.season, doi_tuong: facts.audience, chat_lieu: facts.material, dang: facts.fit, mo_ta: facts.description } } : {};
};
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-');
export const photoNameOf = (url: string) => { const name = url.split('/').pop() ?? ''; return name.endsWith('.jpg') ? name.slice(0, -4) : undefined; };
type MarketProduct = { id: string; title: string; colors: string[]; sizes: string[]; price: number; multiColor: boolean; sellers?: SellerCode[] };
const marketProducts: MarketProduct[] = [
  { id: 'shirt-01', title: 'Blue tee', colors: ['blue'], sizes: ['M', 'L'], price: 150000, multiColor: false },
  ...otherProducts.map(([id, title], index) => ({ id, title, colors: [colorOf[id]!], sizes: ['M', 'L'], price: 80000 + index * 10000, multiColor: false })),
  { id: 'polo-03', title: 'Basic polo shirt', colors: ['white', 'navy'], sizes: ['M', 'L'], price: 219000, multiColor: true },
  { id: 'jogger-01', title: 'Joggers', colors: ['black', 'grey'], sizes: ['M', 'L', 'XL'], price: 259000, multiColor: true },
  // Everyday best sellers, generic and unbranded. The id starts with the kind of product ("shoes-", "bag-"), so a search for
  // "shoes" or "bag" finds them even when the title says "sneakers" or "backpack".
  ...wider([
    ['shirt-06', 'Oversized tee', ['white', 'black', 'beige'], 'SML', 179000, ['street-style', 'saigon-basics']],
    ['shirt-07', 'Graphic print tee', ['white', 'black'], 'ML', 199000, ['urban-outlet', 'street-style']],
    ['shirt-08', 'Linen shirt', ['white', 'beige', 'blue'], 'ML', 329000, ['saigon-basics']],
    ['shirt-09', 'Striped long-sleeve shirt', ['navy'], 'ML', 289000, ['depot-24h']],
    ['polo-04', 'Pique polo shirt', ['black', 'green', 'white'], 'MLX', 259000, ['saigon-basics', 'depot-24h']],
    ['tank-01', 'Ribbed tank top', ['white', 'black'], 'SM', 99000, ['urban-outlet']],
    ['crop-01', 'Cropped tee', ['white', 'pink'], 'SM', 129000, ['street-style', 'urban-outlet']],
    ['sweater-01', 'Knit sweater', ['cream', 'navy', 'burgundy'], 'ML', 389000, ['saigon-basics']],
    ['cardigan-01', 'Button cardigan', ['cream', 'grey'], 'SML', 359000, ['depot-24h', 'urban-outlet']],
    ['hoodie-03', 'Zip-up hoodie', ['grey', 'navy'], 'MLX', 399000, ['street-style']],
    ['jacket-03', 'Bomber jacket', ['black', 'olive'], 'ML', 549000, ['urban-outlet', 'depot-24h']],
    ['jacket-04', 'Puffer jacket', ['black', 'navy'], 'MLX', 699000, ['depot-24h']],
    ['jacket-05', 'Hooded raincoat', ['yellow', 'navy'], 'ML', 299000, ['saigon-basics']],
    ['blazer-01', 'Relaxed blazer', ['black', 'beige'], 'ML', 649000, ['urban-outlet']],
    ['pants-03', 'Cargo pants', ['khaki', 'black', 'olive'], 'MLX', 349000, ['street-style', 'urban-outlet']],
    ['pants-04', 'Wide-leg trousers', ['black', 'beige'], 'SML', 379000, ['saigon-basics']],
    ['jeans-03', 'Slim-fit jeans', ['blue', 'black'], 'MLX', 429000, ['depot-24h', 'street-style']],
    ['shorts-03', 'Denim shorts', ['blue'], 'SML', 229000, ['urban-outlet']],
    ['jogger-02', 'Track pants', ['black', 'navy'], 'MLX', 279000, ['sneaker-hub', 'street-style']],
    ['leggings-01', 'Sports leggings', ['black', 'grey'], 'SML', 249000, ['sneaker-hub']],
    ['dress-03', 'Satin slip dress', ['black', 'burgundy'], 'SM', 459000, ['urban-outlet']],
    ['dress-04', 'Maxi dress', ['floral', 'white'], 'SML', 499000, ['saigon-basics', 'depot-24h']],
    ['skirt-03', 'Pleated midi skirt', ['beige', 'black'], 'SM', 329000, ['saigon-basics']],
    ['skirt-04', 'Denim mini skirt', ['blue'], 'SM', 259000, ['street-style']],
    ['socks-03', 'Ankle socks 5-pack', ['white', 'black'], 'O', 99000, ['sneaker-hub', 'saigon-basics']],
    ['socks-04', 'Cotton crew socks', ['grey', 'navy'], 'O', 59000, ['sneaker-hub']],
    ['shoes-01', 'White canvas sneakers', ['white'], 'F', 459000, ['sneaker-hub', 'street-style']],
    ['shoes-02', 'Running shoes', ['black', 'grey'], 'F', 899000, ['sneaker-hub', 'depot-24h']],
    ['shoes-03', 'Chunky sneakers', ['white', 'cream'], 'F', 799000, ['sneaker-hub', 'urban-outlet']],
    ['shoes-04', 'Leather loafers', ['black', 'tan'], 'F', 749000, ['depot-24h']],
    ['shoes-05', 'Slide sandals', ['black', 'white'], 'F', 189000, ['sneaker-hub', 'saigon-basics']],
    ['shoes-06', 'Chelsea ankle boots', ['black', 'brown'], 'F', 1090000, ['urban-outlet']],
    ['bag-03', 'Laptop backpack', ['black', 'grey'], 'O', 559000, ['depot-24h', 'urban-outlet']],
    ['bag-04', 'Canvas tote bag', ['cream', 'black'], 'O', 149000, ['saigon-basics', 'street-style']],
    ['bag-05', 'Mini crossbody bag', ['black', 'tan', 'pink'], 'O', 329000, ['urban-outlet']],
    ['cap-03', 'Bucket hat', ['beige', 'black'], 'O', 159000, ['street-style', 'saigon-basics']],
    ['cap-04', 'Knit beanie', ['black', 'cream', 'burgundy'], 'O', 129000, ['urban-outlet']],
    ['glasses-01', 'Square sunglasses', ['black', 'tan'], 'O', 249000, ['depot-24h', 'urban-outlet']],
    ['watch-01', 'Minimalist watch', ['silver', 'black'], 'O', 990000, ['depot-24h']],
    ['wallet-01', 'Leather card wallet', ['brown', 'black'], 'O', 219000, ['saigon-basics']],
    ['shirt-10', 'Aloha print shirt', ['blue', 'yellow'], 'ML', 279000, ['street-style', 'saigon-basics']],
    ['swim-01', 'Quick-dry board shorts', ['navy', 'blue'], 'MLX', 189000, ['sneaker-hub', 'street-style']],
    ['coat-01', 'Long wool-blend coat', ['camel', 'black'], 'SML', 899000, ['urban-outlet', 'depot-24h']],
    ['dress-05', 'Sequin party dress', ['black', 'silver'], 'SM', 599000, ['urban-outlet']],
    ['cap-05', 'Straw sun hat', ['beige'], 'O', 169000, ['saigon-basics', 'street-style']],
    ['gloves-01', 'Knit gloves', ['black', 'grey'], 'O', 99000, ['saigon-basics']],
    ['bag-06', 'Woven beach bag', ['beige'], 'O', 249000, ['saigon-basics', 'urban-outlet']],
  ]),
];
// Sizes: S/M/L/X spell the clothing sizes in a short code ("MLX" is M, L and XL), F is shoe sizes 39-42 and O is one size.
function wider(rows: [string, string, string[], string, number, SellerCode[]][]): MarketProduct[] {
  const sizes = (code: string) => code === 'F' ? ['39', '40', '41', '42'] : code === 'O' ? ['One size'] :
    [...code].map(letter => letter === 'X' ? 'XL' : letter);
  return rows.map(([id, title, colors, size, price, sellers]) => ({ id, title, colors, sizes: sizes(size), price, multiColor: true, sellers }));
}
export function marketplaceRetailerItems(assetOrigin = 'https://retailer.example', revision = 3): SourceItem[] {
  const assets = new URL(assetOrigin).origin;
  return marketProducts.flatMap((product, index) => {
    // The first seller lists everything and at least one other seller lists each product: every product has 2-3 offers.
    const sellers = product.sellers ? syntheticSellers.filter(seller => seller.ma === 'smo-official' || product.sellers!.includes(seller.ma)) :
      syntheticSellers.slice(0, 3).filter((seller, at) => at === 0 || (at === 1 ? index % 2 === 0 : index % 2 === 1 || index % 3 === 0));
    return product.colors.flatMap(color => product.sizes.flatMap(size => sellers.map(seller => {
      const base = product.multiColor ? `${product.id}-${slug(color)}-${size.replace(/\s+/g, '-')}` : `${product.id}-${size}`;
      return {
        ma_san_pham: product.id, ma_bien_the: seller.ma === 'smo-official' ? base : `${base}~${seller.ma}`,
        ten: product.multiColor ? `${product.title} ${color} ${size}` : `${product.title} ${size}`,
        gia_ban: String(product.price + seller.priceDelta), tien_te: 'VND' as const,
        // One synthetic offer is out of stock, to show an unavailable seller next to available ones.
        ton_kho: product.id === 'hoodie-02' && size === 'L' && seller.ma === 'street-style' ? 'tam_het' as const : 'con_hang' as const,
        // Encoded: "One size" would put a space into the URL, which UCP rejects as an invalid uri on every response that lists the product.
        revision, url: `https://retailer.example/products/${product.id}?size=${encodeURIComponent(size)}`,
        // A product with a real photograph names the .jpg; the rest keep the generated illustration.
        anh: `${assets}/assets/${product.id}-${slug(color)}.${productPhotos.has(`${product.id}-${slug(color)}`) ? 'jpg' : 'svg'}`,
        ten_san_pham: product.title, danh_muc: sellerCategoryWord(seller.ma, categoryOf(product.id)), ...attributesOf(product.id), thuoc_tinh: { kich_co: size, mau: color },
        ...demoRating(seller.ma, product.id),
        nguoi_ban: { ma: seller.ma, ten: seller.ten },
        giao_hang: { phi: String(seller.fee), ngay_toi_thieu: seller.days[0], ngay_toi_da: seller.days[1] },
      };
    })));
  });
}
