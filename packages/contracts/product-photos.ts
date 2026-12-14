// Real product photographs that ship with the repo, in assets/products/<key>.jpg. The key is the retailer's product id and the
// colour of that offer, exactly as the catalog feed spells them (see retailer-fixture.ts). A product with no photo keeps the
// generated illustration (product-art.ts), so the catalog never shows a photo of the wrong thing.
// Every file in assets/products is free to reuse (CC0, public domain, or CC BY with the credit kept) and is listed in
// assets/products/SOURCES.md; tests keep the folder, this list and that file in step.
export const productPhotoKeys = [
  'bag-01-brown', 'bag-02-blue', 'bag-03-black', 'bag-03-grey', 'bag-04-black', 'bag-04-cream', 'bag-05-black', 'bag-05-pink',
  'bag-05-tan', 'bag-06-beige', 'belt-01-brown', 'blazer-01-beige', 'blazer-01-black', 'cap-01-blue', 'cap-02-black',
  'cap-03-beige', 'cap-03-black', 'cap-04-black', 'cap-04-burgundy', 'cap-04-cream', 'cap-05-beige', 'cardigan-01-cream',
  'cardigan-01-grey', 'coat-01-black', 'coat-01-camel', 'crop-01-pink', 'crop-01-white', 'dress-01-floral', 'dress-02-white',
  'dress-03-black', 'dress-03-burgundy', 'dress-04-floral', 'dress-04-white', 'dress-05-black', 'dress-05-silver',
  'glasses-01-black', 'glasses-01-tan', 'gloves-01-black', 'gloves-01-grey', 'hoodie-01-grey', 'hoodie-02-black',
  'hoodie-03-grey', 'hoodie-03-navy', 'jacket-01-olive', 'jacket-02-denim-blue', 'jacket-03-black', 'jacket-03-olive',
  'jacket-04-black', 'jacket-04-navy', 'jacket-05-navy', 'jacket-05-yellow', 'jeans-01-blue', 'jeans-02-black',
  'jeans-03-black', 'jeans-03-blue', 'jogger-01-black', 'jogger-01-grey', 'jogger-02-black', 'jogger-02-navy',
  'leggings-01-black', 'leggings-01-grey', 'pants-01-brown', 'pants-02-grey', 'pants-03-black', 'pants-03-khaki',
  'pants-03-olive', 'pants-04-beige', 'pants-04-black', 'polo-01-blue', 'polo-02-white', 'polo-03-navy', 'polo-03-white',
  'polo-04-black', 'polo-04-green', 'polo-04-white', 'scarf-01-red', 'scarf-02-beige', 'scarf-02-grey', 'shirt-01-blue',
  'shirt-02-white', 'shirt-03-black', 'shirt-04-red', 'shirt-05-yellow', 'shirt-06-beige', 'shirt-06-black', 'shirt-06-white',
  'shirt-07-black', 'shirt-07-white', 'shirt-08-beige', 'shirt-08-blue', 'shirt-08-white', 'shirt-09-navy', 'shirt-10-blue',
  'shirt-10-yellow', 'shoes-01-white', 'shoes-02-black', 'shoes-02-grey', 'shoes-03-cream', 'shoes-03-white',
  'shoes-04-black', 'shoes-04-tan', 'shoes-05-black', 'shoes-05-white', 'shoes-06-black', 'shoes-06-brown', 'shorts-01-beige',
  'shorts-02-blue', 'shorts-03-blue', 'skirt-01-black', 'skirt-02-blue', 'skirt-03-beige', 'skirt-03-black', 'skirt-04-blue',
  'skirt-04-navy', 'socks-01-white', 'socks-02-black', 'socks-03-black', 'socks-03-white', 'socks-04-grey', 'socks-04-navy',
  'sweater-01-burgundy', 'sweater-01-cream', 'sweater-01-navy', 'swim-01-blue', 'swim-01-navy', 'tank-01-black',
  'tank-01-white', 'wallet-01-black', 'wallet-01-brown', 'watch-01-black', 'watch-01-silver'
] as const;
export const productPhotos = new Set<string>(productPhotoKeys);
// The only shape a photo name may have, used wherever a request names one; it never allows a path or an extension of its own.
export const photoKeyPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const photoKey = (productId: string, color?: string) =>
  color ? `${productId}-${color.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : productId;
export const hasPhoto = (productId: string, color?: string) => productPhotos.has(photoKey(productId, color));
