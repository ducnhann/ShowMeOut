import { readFile } from 'node:fs/promises';
import { productPhotos } from './product-photos.ts';
export { productPhotos };
// Reads one shipped product photograph by its key. Only a key this repo lists can be read, so a request can never name a path;
// files are small and few, so each one is kept in memory after its first read.
const cache = new Map<string, Buffer>();
export const photosDirectory = new URL('../../assets/products/', import.meta.url);
export async function readProductPhoto(key: string) {
  if (!productPhotos.has(key)) throw new Error('unknown_product_photo');
  const held = cache.get(key);
  if (held) return held;
  const bytes = await readFile(new URL(`${key}.jpg`, photosDirectory));
  cache.set(key, bytes);
  return bytes;
}
