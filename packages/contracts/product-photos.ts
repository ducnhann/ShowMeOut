// Real product photographs that ship with the repo, in assets/products/<key>.jpg. The key is the retailer's product id and the
// colour of that offer, exactly as the catalog feed spells them (see retailer-fixture.ts). A product with no photo keeps the
// generated illustration (product-art.ts), so the catalog never shows a photo of the wrong thing.
// Every file in assets/products is free to reuse (CC0, or CC BY with the credit kept) and is listed in
// assets/products/SOURCES.md; tests keep the folder, this list and that file in step.
export const productPhotoKeys = ['bag-01-brown', 'bag-02-blue', 'belt-01-brown', 'glasses-01-black', 'hoodie-02-black',
  'jacket-02-denim-blue', 'polo-01-blue', 'scarf-01-red', 'shirt-02-white', 'shirt-03-black', 'shirt-05-yellow',
  'shoes-01-white', 'shoes-02-black', 'shoes-06-black', 'watch-01-silver'] as const;
export const productPhotos = new Set<string>(productPhotoKeys);
// The only shape a photo name may have, used wherever a request names one; it never allows a path or an extension of its own.
export const photoKeyPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const photoKey = (productId: string, color?: string) =>
  color ? `${productId}-${color.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : productId;
export const hasPhoto = (productId: string, color?: string) => productPhotos.has(photoKey(productId, color));
