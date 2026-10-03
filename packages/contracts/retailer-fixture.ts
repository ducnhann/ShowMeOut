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
