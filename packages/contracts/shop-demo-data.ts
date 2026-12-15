import {demoRating} from './demo-rating.ts';
import { fileFields, toCsv } from './catalog-file.ts';
import type { SourceItem } from './catalog.ts';
import type { DemoShop } from './demo-shops.ts';

export const profiles = [
  {code:'saigon-street', name:'Saigon Street Style', kind:'csv', product:'Áo thun oversize', price:189000, category:'Áo thun', voucher:'STREET10'},
  {code:'techzone', name:'TechZone', kind:'push', product:'Tai nghe Bluetooth', price:479000, category:'Tai nghe', voucher:'TECH10'},
  {code:'dailymart', name:'DailyMart', kind:'adapter', product:'Bình giữ nhiệt', price:239000, category:'Gia dụng', voucher:'DAILY10'},
  {code:'beauty-house', name:'Beauty House', kind:'feed', product:'Kem chống nắng', price:299000, category:'Mỹ phẩm', voucher:'BEAUTY10'},
] as const;

const ranges={
  csv:[
    ['Áo thun oversize',['shirt-06-beige', 'shirt-01-blue', 'shirt-02-white', 'shirt-03-black', 'shirt-04-red']],
    ['Áo polo',['polo-01-blue', 'polo-04-green', 'polo-03-navy', 'polo-04-black', 'polo-02-white']],
    ['Quần dài',['pants-03-olive', 'jeans-01-blue', 'pants-01-brown', 'pants-02-grey', 'jeans-02-black']],
    ['Quần short',['shorts-03-blue', 'shorts-01-beige', 'shorts-02-blue', 'swim-01-blue', 'tropical-print-mens-swimwear']],
    ['Bình giữ nhiệt',['stock-1602143407151-7111542de6e8', 'yoga-mat-flatlay-with-laptop-and-water-bottle', 'outdoors-laptop-and-water-bottle-lay-on-pink-yoga-mat', 'woman-holds-a-water-bottle-and-looks-to-the-left', 'woman-laughs-and-holds-up-water-bottle-to-drink']],
    ['Áo sơ mi',['shirt-08-white', 'shirt-08-blue', 'shirt-10-blue', 'shirt-08-beige', 'shirt-10-yellow']],
  ],
  push:[
    ['Tai nghe Bluetooth',['pair-of-red-earbuds-on-red-surface', 'green-earbuds-and-case', 'stock-1606220588913-b3aacb4d2f46', 'hands-hold-wireless-headphones-in-a-case', 'wooden-table-with-wireless-earphones']],
    ['Tai nghe chụp tai',['stock-1505740420928-5e560c06d30e', 'headphones-in-an-orange-glow', 'over-ear-headphones', 'headphones-over-ear', 'stock-1546435770-a3e426bf472b']],
    ['Loa Bluetooth',['trendy-bluetooth-speaker', 'blue-shower-speaker', 'orange-portable-speaker', 'green-portable-speaker', 'yellow-portable-speaker']],
    ['Sạc điện thoại',['white-phone-charger-on-yellow', 'holding-a-white-phone-charger-on-blue', 'cell-phone-and-wireless-charger-on-white-desk', 'cork-wireless-charger-with-white-sits-on-a-table', 'monochromatic-mobile-phone-accessories']],
    ['Điện thoại',['stock-1610945265064-0e34e5519bbf', 'stock-1592750475338-74b7b21085ab', 'stock-1511707171634-5f897ff02aa9', 'stock-1510557880182-3d4d3cba35a5', 'stock-1580910051074-3eb694886505']],
    ['Máy tính bảng',['tablet-on-wooden-desk', 'tablet-and-pen-with-coffee-and-cake', 'tablet-and-smartphone-on-table', 'tablet-showing-an-open-app-sitting-on-a-wooden-table', 'typing-on-tablet']],
  ],
  adapter:[
    ['Bình giữ nhiệt',['yoga-mat-flatlay-with-laptop-and-water-bottle', 'stock-1602143407151-7111542de6e8', 'outdoors-laptop-and-water-bottle-lay-on-pink-yoga-mat', 'woman-laughs-and-holds-up-water-bottle-to-drink', 'woman-holds-a-water-bottle-and-looks-to-the-left']],
    ['Bình nước thể thao',['woman-drinks-from-a-yellow-water-bottle-under-a-tree', 'a-person-smiles-holding-a-water-bottle-and-a-yoga-mat', 'holding-a-yoga-mat-and-water-bottle-in-red-workout-gear', 'laptop-with-notebook-and-water-bottle-on-white-bed', 'woman-holds-a-water-bottle-and-looks-to-the-left']],
    ['Ly cà phê',['hands-holding-a-green-mug', 'a-lonely-coffee-mug', 'grey-coffee-mug', 'a-blue-kettle-and-tin-mug-against-a-blue-background', 'coffee-beans-and-mug-flatlay']],
    ['Bộ đồ ăn trưa',['chicken-and-rice-lunchbox', 'a-tupperware-lunch-box-separates-salad-ingredients', 'school-lunch-and-granola-snack', 'ready-set-picnic', 'a-blue-kettle-and-tin-mug-against-a-blue-background']],
    ['Cốc sứ',['mug-with-a-fresh-tea-bag-above-it', 'women-holds-a-mug-and-looks-to-the-left', 'close-up-white-mug-filled-with-coffee-on-a-desk', 'best-mom-coffee-mug', 'cat-mom-coffee-mug']],
    ['Tách trà',['close-up-of-a-mug-and-a-book-in-light', 'classic-cup-of-coffee', 'fingers-pinch-the-handle-of-mug-of-hot-chocolate', 'a-lonely-coffee-mug', 'hands-holding-a-green-mug']],
  ],
  feed:[
    ['Kem chống nắng',['stock-1620916566398-39f1143ab7be', 'stock-1608248543803-ba4f8c70ae0b', 'stock-1556228720-195a672e8a03', 'stock-1571781926291-c477ebfd024b', 'stock-1556228578-8c89e6adf883']],
    ['Sữa rửa mặt',['cosmetics-bottles-and-soap', 'hand-holding-a-white-pump-bottle', 'stock-1556229010-6c3f2c9ca5f8', 'one-hand-lathers-the-other-with-hand-lotion', 'hand-lather-lotion-on-in-front-of-a-beige-background']],
    ['Kem dưỡng ẩm',['stock-1601049541289-9b1b7bbbfe19', 'hands-with-red-nails-hold-a-small-cosmetics-container', 'stock-1620916566398-39f1143ab7be', 'stock-1571781926291-c477ebfd024b', 'stock-1608248543803-ba4f8c70ae0b']],
    ['Bộ chăm sóc da',['skincare-treatment-and-a-nice-coffee', 'hand-holds-a-skin-exfoliator-towards-the-camera', 'under-eye-patches-for-skincare', 'cosmetics-bottles-and-soap', 'stock-1571781926291-c477ebfd024b']],
    ['Sữa dưỡng thể',['two-hands-running-in-skincare-treatment', 'one-hand-lathers-the-other-with-hand-lotion', 'hand-holding-a-white-pump-bottle', 'cosmetics-bottles-and-soap', 'stock-1556229010-6c3f2c9ca5f8']],
    ['Serum dưỡng da',['stock-1608571423902-eed4a5ad8108', 'a-single-hand-holds-dropper-bottle', 'hands-hold-black-dropper-bottle', 'glass-jar-of-face-oil-and-a-dropper-above-it', 'hand-holds-pink-glass-bottle-against-pink']],
  ],
} as const;
export const shopPhotos = new Set<string>(Object.values(ranges).flat().flatMap(([,photos])=>[...photos]));
// Only offer a colour filter when the sample photo identifies a specific colour.
const colors: Record<string,string> = {
  'shirt-06-beige':'Be','shirt-01-blue':'Xanh dương','shirt-02-white':'Trắng','shirt-03-black':'Đen','shirt-04-red':'Đỏ',
  'polo-01-blue':'Xanh dương','polo-04-green':'Xanh lá','polo-03-navy':'Xanh navy','polo-04-black':'Đen','polo-02-white':'Trắng',
  'pair-of-red-earbuds-on-red-surface':'Đỏ','green-earbuds-and-case':'Xanh mint','stock-1606220588913-b3aacb4d2f46':'Đen',
  'stock-1602143407151-7111542de6e8':'Xanh lá','yoga-mat-flatlay-with-laptop-and-water-bottle':'Hồng',
  'outdoors-laptop-and-water-bottle-lay-on-pink-yoga-mat':'Trắng','woman-holds-a-water-bottle-and-looks-to-the-left':'Đen',
};
export const ratings=['rating','review_count','rating_updated_at'] as const;
export function shopData(origin:string):DemoShop[] {
  return profiles.map(({code,name,price,kind})=>({code,name,items:revision=>
    ranges[kind].flatMap(([product,photos],i)=>['Coast','Sky','Terra','Forest','Sunset'].flatMap((model,j)=>{
      const index=i*5+j+1,id=String(index).padStart(2,'0');
      const title=product+' '+model;
      const photo=photos[j]!,color=colors[photo];
      const clothing=kind==='csv'&&i!==4;
      const sizes=clothing?['M','L']:['F'];
      return sizes.map((size,k):SourceItem=>({
        ma_san_pham:code+'-'+id,ma_bien_the:'sku-'+id+'-'+(k?'L':'M'),ten:title+(clothing?' '+size:''),ten_san_pham:title,
        gia_ban:String(price+i*13000+j*20000),tien_te:'VND',ton_kho:index===30?'tam_het':'con_hang',revision,danh_muc:product,
        thuoc_tinh:{...(clothing?{kich_co:size}:{}),...(color?{mau:color}:{})},
        ...demoRating(code,id),
        url:'https://'+code+'.example/p/'+id,anh:origin+'/assets/'+photo+'.jpg'
      }));
    }))
  }));
}

export function flatRow({thuoc_tinh,...row}:SourceItem) {
  return {...row,kich_co:thuoc_tinh?.kich_co??'',mau:thuoc_tinh?.mau??''};
}
export function csvFor(items:SourceItem[]){
  const columns=[...fileFields,...ratings];
  return toCsv([columns,...items.map(flatRow).map(row=>columns.map(field=>row[field]))]);
}
