import {marketplaceRetailerItems} from './retailer-fixture.ts';
import type {DemoShop} from './demo-shops.ts';

// The three sample stores that each have an owner account of their own. They carry what three of the retailer feed's sellers
// sold, now from a database per store. They keep one product id across stores, so that a search still shows one product with
// the stores that sell it.
export const demoStores=[
  {code:'may-studio',seller:'smo-official',name:'Mây Studio',fee:20000},
  {code:'street-style',seller:'street-style',name:'Street Style Shop',fee:25000},
  {code:'saigon-basics',seller:'saigon-basics',name:'Saigon Basics',fee:10000},
] as const;
export const isDemoStore=(code:string)=>demoStores.some(store=>store.code===code);
export const demoStoreShops=(assetOrigin?:string):DemoShop[]=>demoStores.map(store=>({code:store.code,name:store.name,
  items:revision=>marketplaceRetailerItems(assetOrigin,revision).filter(item=>item.nguoi_ban?.ma===store.seller)
    .map(({nguoi_ban:_,...item})=>({...item,ma_bien_the:item.ma_bien_the.split('~')[0]!}))}));
