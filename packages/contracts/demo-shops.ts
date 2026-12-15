import {demoRating} from './demo-rating.ts';
import type { SourceItem } from './catalog.ts';

// Three demo shops that register on ShowMeOut themselves ("Become a seller") and keep their products in their own databases.
// Each row is in the retailer feed's own format; ShowMeOut names the offers for the shop when it imports them. `photo` names a
// photograph from assets/products: these shops have no site of their own, so a client shows it from the files it ships.
export type DemoShop = { code: string; name: string; items: (revision: number) => SourceItem[] };
const offers = (shop: string, revision: number, products: { id: string; name: string; category: string; price: number; colour: string; photo: string; sizes: string[]; out?: string[] }[]) =>
  products.flatMap(product => product.sizes.map(size => ({
    ma_san_pham: product.id, ma_bien_the: `${product.id}-${size}`, ten: `${product.name} ${size}`, ten_san_pham: product.name,
    gia_ban: String(product.price), tien_te: 'VND' as const, ton_kho: product.out?.includes(size) ? 'tam_het' as const : 'con_hang' as const,
    url: `https://${shop}.example/products/${product.id}?size=${size}`, anh: `https://${shop}.example/images/${product.photo}.jpg`,
    ...demoRating(shop, product.id), revision, danh_muc: product.category, thuoc_tinh: { mau: product.colour, kich_co: size } })));
export const demoShops: DemoShop[] = [
  { code: 'saigon-street', name: 'Saigon Street Style', items: revision => offers('saigon-street', revision, [
    { id: 'ss-oversize-tee', name: 'Oversize graphic tee', category: 'tops', price: 189000, colour: 'black', photo: 'shirt-07-black', sizes: ['M', 'L', 'XL'] },
    { id: 'ss-cargo-pants', name: 'Cargo pants', category: 'bottoms', price: 349000, colour: 'olive', photo: 'pants-03-olive', sizes: ['M', 'L'], out: ['L'] },
    { id: 'ss-bucket-hat', name: 'Bucket hat', category: 'accessories', price: 129000, colour: 'beige', photo: 'cap-03-beige', sizes: ['F'] },
  ]) },
  { code: 'hanoi-denim', name: 'Hanoi Denim Co.', items: revision => offers('hanoi-denim', revision, [
    { id: 'hd-slim-jeans', name: 'Slim jeans', category: 'bottoms', price: 459000, colour: 'denim blue', photo: 'jeans-03-blue', sizes: ['29', '30', '31', '32'] },
    { id: 'hd-denim-jacket', name: 'Denim jacket', category: 'tops', price: 599000, colour: 'denim blue', photo: 'jacket-02-denim-blue', sizes: ['M', 'L'] },
    { id: 'hd-denim-skirt', name: 'Denim midi skirt', category: 'bottoms', price: 389000, colour: 'navy', photo: 'skirt-04-navy', sizes: ['S', 'M'] },
  ]) },
  { code: 'dalat-knit', name: 'Da Lat Knitwear', items: revision => offers('dalat-knit', revision, [
    { id: 'dk-wool-cardigan', name: 'Wool cardigan', category: 'tops', price: 520000, colour: 'cream', photo: 'cardigan-01-cream', sizes: ['S', 'M', 'L'] },
    { id: 'dk-knit-beanie', name: 'Knit beanie', category: 'accessories', price: 99000, colour: 'burgundy', photo: 'cap-04-burgundy', sizes: ['F'] },
    { id: 'dk-scarf', name: 'Chunky scarf', category: 'accessories', price: 159000, colour: 'grey', photo: 'scarf-02-grey', sizes: ['F'] },
  ]) },
];
