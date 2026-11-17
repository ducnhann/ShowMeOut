// What a product is, beyond its name: a specific type under its category, the occasions and season it suits, who wears it, what
// it is made of and how it fits. The retailer feed carries these as optional facts (dac_diem), so a shopper who describes a need
// ("đồ đi biển", "something warm for a party") can be matched on facts instead of on guessed words. Occasions, seasons and
// audiences are fixed lists on purpose: a closed vocabulary cannot drift into near-duplicates, and an agent that is shown the
// list cannot invent a value the shop does not have.
export const occasions = ['beach', 'summer', 'winter', 'party', 'work', 'sport', 'rain', 'travel', 'everyday'] as const;
export const seasons = ['hot', 'mild', 'cold', 'all'] as const;
export const audiences = ['women', 'men', 'unisex'] as const;
export type Occasion = (typeof occasions)[number];
export type Season = (typeof seasons)[number];
export type Audience = (typeof audiences)[number];
export type ProductAttributes = {
  type: string; occasions: Occasion[]; season: Season; audience: Audience; material: string; fit: string; description: string;
};

// One row per product id: type | occasions | season | audience | material | fit | description. Written by hand from what each
// product plainly is, so nothing here is guessed from its title at run time.
const row = (type: string, occasionList: string, season: Season, audience: Audience, material: string, fit: string, description: string): ProductAttributes =>
  ({ type, occasions: occasionList.split(' ').filter(Boolean) as Occasion[], season, audience, material, fit, description });

export const productAttributes: Record<string, ProductAttributes> = {
  'shirt-01': row('t-shirt', 'everyday summer', 'hot', 'unisex', 'cotton', 'regular', 'Plain blue cotton tee for everyday wear, soft and easy to layer.'),
  'shirt-02': row('t-shirt', 'everyday summer work', 'hot', 'unisex', 'cotton', 'regular', 'Classic white cotton tee, a clean base for any outfit.'),
  'shirt-03': row('t-shirt', 'everyday', 'all', 'unisex', 'cotton', 'regular', 'Black cotton tee that goes with everything.'),
  'shirt-04': row('t-shirt', 'everyday summer', 'hot', 'unisex', 'cotton', 'regular', 'Bright red cotton tee for a pop of colour.'),
  'shirt-05': row('t-shirt', 'everyday summer beach', 'hot', 'unisex', 'cotton', 'regular', 'Sunny yellow cotton tee, light and cheerful for hot days.'),
  'polo-01': row('polo', 'everyday work', 'mild', 'men', 'cotton', 'regular', 'Blue polo shirt with a collar, smart enough for the office.'),
  'polo-02': row('polo', 'everyday work', 'mild', 'men', 'cotton', 'regular', 'White polo shirt with a collar, neat and easy.'),
  'polo-03': row('polo', 'everyday work', 'mild', 'men', 'cotton', 'regular', 'Basic polo shirt in white or navy, a smart-casual staple.'),
  'polo-04': row('polo', 'everyday work sport', 'mild', 'unisex', 'cotton pique', 'regular', 'Pique polo shirt, breathable textured cotton with a classic collar.'),
  'hoodie-01': row('hoodie', 'everyday winter travel', 'cold', 'unisex', 'cotton fleece', 'regular', 'Grey pullover hoodie, warm and cosy for cool weather.'),
  'hoodie-02': row('hoodie', 'everyday winter', 'cold', 'unisex', 'cotton fleece', 'regular', 'Black pullover hoodie with a soft fleece lining.'),
  'hoodie-03': row('hoodie', 'everyday winter travel', 'cold', 'unisex', 'cotton fleece', 'regular', 'Zip-up hoodie that is easy to take on and off, warm for cold days.'),
  'jacket-01': row('windbreaker', 'rain travel sport', 'mild', 'unisex', 'nylon', 'regular', 'Light olive windbreaker that blocks wind and light rain.'),
  'jacket-02': row('denim-jacket', 'everyday travel', 'mild', 'unisex', 'denim', 'regular', 'Classic denim jacket for mild evenings and layering.'),
  'jacket-03': row('bomber', 'everyday winter', 'cold', 'unisex', 'polyester', 'regular', 'Bomber jacket with ribbed cuffs, warm and street-ready.'),
  'jacket-04': row('puffer', 'winter travel', 'cold', 'unisex', 'padded polyester', 'regular', 'Padded puffer jacket for the coldest days.'),
  'jacket-05': row('raincoat', 'rain travel', 'mild', 'unisex', 'waterproof nylon', 'regular', 'Hooded raincoat that keeps you dry in a downpour.'),
  'blazer-01': row('blazer', 'work party', 'mild', 'women', 'polyester blend', 'relaxed', 'Relaxed blazer that dresses up work and evening outfits.'),
  'sweater-01': row('sweater', 'winter everyday', 'cold', 'unisex', 'knit wool blend', 'regular', 'Soft knit sweater to keep warm in winter.'),
  'cardigan-01': row('cardigan', 'winter work everyday', 'cold', 'women', 'knit', 'regular', 'Button cardigan, an easy warm layer over a tee or dress.'),
  'tank-01': row('tank-top', 'summer beach sport', 'hot', 'women', 'ribbed cotton', 'slim', 'Ribbed tank top, light and cool for the hottest days.'),
  'crop-01': row('crop-top', 'summer party everyday', 'hot', 'women', 'cotton', 'cropped', 'Cropped tee that pairs with high-waisted bottoms.'),
  'shirt-06': row('t-shirt', 'everyday summer', 'hot', 'unisex', 'cotton', 'oversized', 'Oversized tee with a relaxed drop shoulder.'),
  'shirt-07': row('t-shirt', 'everyday summer', 'hot', 'unisex', 'cotton', 'regular', 'Graphic print tee for a casual streetwear look.'),
  'shirt-08': row('shirt', 'summer beach work travel', 'hot', 'unisex', 'linen', 'relaxed', 'Linen shirt, airy and breathable, ideal for the heat.'),
  'shirt-09': row('shirt', 'work everyday', 'mild', 'unisex', 'cotton', 'regular', 'Striped long-sleeve shirt, neat for work or smart-casual days.'),
  'shirt-10': row('shirt', 'beach summer travel', 'hot', 'unisex', 'rayon', 'relaxed', 'Printed aloha shirt with a loose cut, made for holidays by the sea.'),
  'coat-01': row('coat', 'winter work party travel', 'cold', 'women', 'wool blend', 'regular', 'Long wool-blend coat, warm and elegant for cold weather.'),
  'jeans-01': row('jeans', 'everyday travel', 'all', 'unisex', 'denim', 'regular', 'Blue denim jeans, a wardrobe staple.'),
  'jeans-02': row('jeans', 'everyday', 'all', 'unisex', 'denim', 'regular', 'Black denim jeans that dress up or down.'),
  'jeans-03': row('jeans', 'everyday', 'all', 'unisex', 'stretch denim', 'slim', 'Slim-fit stretch jeans that move with you.'),
  'pants-01': row('chinos', 'work everyday', 'mild', 'men', 'cotton twill', 'regular', 'Brown chinos, smart-casual and comfortable.'),
  'pants-02': row('trousers', 'work', 'mild', 'unisex', 'polyester blend', 'regular', 'Grey trousers for the office.'),
  'pants-03': row('cargo-pants', 'everyday travel', 'mild', 'unisex', 'cotton', 'relaxed', 'Cargo pants with roomy pockets, practical for travelling.'),
  'pants-04': row('trousers', 'work party', 'mild', 'women', 'crepe', 'wide-leg', 'Wide-leg trousers with a flowing, flattering line.'),
  'shorts-01': row('shorts', 'summer beach everyday', 'hot', 'men', 'cotton', 'regular', 'Beige shorts, light and cool for summer.'),
  'shorts-02': row('shorts', 'summer beach everyday', 'hot', 'unisex', 'cotton', 'regular', 'Blue shorts for hot days and holidays.'),
  'shorts-03': row('shorts', 'summer everyday', 'hot', 'women', 'denim', 'regular', 'Denim shorts, a summer favourite.'),
  'swim-01': row('swim-shorts', 'beach summer sport', 'hot', 'men', 'quick-dry polyester', 'regular', 'Quick-drying board shorts for the beach and the pool.'),
  'jogger-01': row('joggers', 'sport everyday travel', 'mild', 'unisex', 'cotton blend', 'tapered', 'Joggers with a tapered leg and elastic cuffs.'),
  'jogger-02': row('track-pants', 'sport everyday', 'mild', 'unisex', 'polyester', 'regular', 'Track pants for training and lounging.'),
  'leggings-01': row('leggings', 'sport everyday', 'all', 'women', 'stretch nylon', 'slim', 'Sports leggings with four-way stretch for workouts.'),
  'skirt-01': row('skirt', 'work everyday', 'all', 'women', 'polyester', 'regular', 'Black skirt that works for the office and evenings out.'),
  'skirt-02': row('skirt', 'everyday summer', 'hot', 'women', 'cotton', 'regular', 'Blue skirt, light and easy for warm days.'),
  'skirt-03': row('skirt', 'work party', 'mild', 'women', 'chiffon', 'pleated', 'Pleated midi skirt that moves gracefully.'),
  'skirt-04': row('skirt', 'everyday summer', 'hot', 'women', 'denim', 'mini', 'Denim mini skirt for casual summer outfits.'),
  'dress-01': row('dress', 'summer beach travel', 'hot', 'women', 'viscose', 'regular', 'Floral dress, light and pretty for summer and holidays.'),
  'dress-02': row('dress', 'summer beach party', 'hot', 'women', 'cotton', 'regular', 'White dress, fresh and airy for sunny days.'),
  'dress-03': row('slip-dress', 'party', 'mild', 'women', 'satin', 'slim', 'Satin slip dress with a smooth sheen for evenings out.'),
  'dress-04': row('maxi-dress', 'summer beach travel party', 'hot', 'women', 'viscose', 'flowing', 'Maxi dress with a flowing hem, great for the beach and parties.'),
  'dress-05': row('party-dress', 'party', 'all', 'women', 'sequin', 'slim', 'Sequin cocktail dress made to sparkle at parties and events.'),
  'socks-01': row('sports-socks', 'sport everyday', 'all', 'unisex', 'cotton blend', 'regular', 'White sports socks with a cushioned sole.'),
  'socks-02': row('sports-socks', 'sport everyday', 'all', 'unisex', 'cotton blend', 'regular', 'Black sports socks with a cushioned sole.'),
  'socks-03': row('ankle-socks', 'everyday sport summer', 'hot', 'unisex', 'cotton', 'ankle', 'Five-pack of ankle socks.'),
  'socks-04': row('crew-socks', 'everyday winter', 'cold', 'unisex', 'cotton', 'crew', 'Cotton crew socks, warm for cooler days.'),
  'shoes-01': row('sneakers', 'everyday travel', 'all', 'unisex', 'canvas', 'regular', 'White canvas sneakers, a clean everyday classic.'),
  'shoes-02': row('running-shoes', 'sport', 'all', 'unisex', 'mesh', 'regular', 'Cushioned running shoes with a breathable mesh upper.'),
  'shoes-03': row('sneakers', 'everyday', 'all', 'unisex', 'leather blend', 'chunky', 'Chunky sneakers with a thick sole for a street look.'),
  'shoes-04': row('loafers', 'work party', 'all', 'men', 'leather', 'regular', 'Leather loafers for the office and dressy occasions.'),
  'shoes-05': row('sandals', 'beach summer travel', 'hot', 'unisex', 'rubber', 'slide', 'Slide sandals that are easy to slip on at the beach or pool.'),
  'shoes-06': row('boots', 'winter party', 'cold', 'women', 'leather', 'ankle', 'Chelsea ankle boots for cold days and evenings out.'),
  'cap-01': row('cap', 'everyday summer sport', 'hot', 'unisex', 'cotton', 'adjustable', 'Blue baseball cap that shades the sun.'),
  'cap-02': row('cap', 'everyday summer sport', 'hot', 'unisex', 'cotton', 'adjustable', 'Black baseball cap that shades the sun.'),
  'cap-03': row('bucket-hat', 'beach summer travel', 'hot', 'unisex', 'cotton', 'regular', 'Bucket hat with a wide brim for sunny days.'),
  'cap-04': row('beanie', 'winter everyday', 'cold', 'unisex', 'knit', 'regular', 'Knit beanie that keeps your head warm.'),
  'cap-05': row('sun-hat', 'beach summer travel', 'hot', 'women', 'straw', 'wide-brim', 'Wide-brim straw hat for the beach and holidays.'),
  'scarf-01': row('scarf', 'winter everyday travel', 'cold', 'unisex', 'wool blend', 'regular', 'Red scarf that adds warmth and colour.'),
  'scarf-02': row('scarf', 'winter everyday travel', 'cold', 'unisex', 'wool blend', 'regular', 'Beige scarf that adds warmth to any coat.'),
  'gloves-01': row('gloves', 'winter travel', 'cold', 'unisex', 'wool knit', 'regular', 'Warm knit gloves for cold weather.'),
  'bag-01': row('tote', 'everyday', 'all', 'unisex', 'canvas', 'regular', 'Brown canvas bag for daily use.'),
  'bag-02': row('tote', 'everyday', 'all', 'unisex', 'canvas', 'regular', 'Blue canvas bag for daily use.'),
  'bag-03': row('backpack', 'work travel', 'all', 'unisex', 'nylon', 'regular', 'Laptop backpack with a padded sleeve for work and travel.'),
  'bag-04': row('tote', 'everyday beach', 'all', 'unisex', 'canvas', 'regular', 'Canvas tote bag that carries a day out.'),
  'bag-05': row('crossbody', 'party everyday', 'all', 'women', 'faux leather', 'mini', 'Mini crossbody bag, just big enough for the essentials.'),
  'bag-06': row('beach-bag', 'beach summer travel', 'hot', 'women', 'woven straw', 'large', 'Large woven beach bag for towels and sun cream.'),
  'belt-01': row('belt', 'work everyday', 'all', 'unisex', 'leather', 'regular', 'Leather belt for jeans and trousers.'),
  'glasses-01': row('sunglasses', 'beach summer travel everyday', 'hot', 'unisex', 'acetate', 'square', 'Square sunglasses with UV protection.'),
  'watch-01': row('watch', 'work party everyday', 'all', 'unisex', 'steel', 'regular', 'Minimalist watch with a clean dial.'),
  'wallet-01': row('wallet', 'work everyday', 'all', 'unisex', 'leather', 'slim', 'Slim leather card wallet.'),
};
