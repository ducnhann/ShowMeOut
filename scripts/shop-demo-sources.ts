import {randomUUID} from 'node:crypto';
import {database} from '../apps/api/db.ts';
import {retailerAdapter} from '../apps/retailer-adapter/server.ts';
import {startShopDatabases} from './shop-databases.ts';
import {seedShop} from '../apps/shop-feed/server.ts';
import {shopData,profiles,ratings} from '../packages/contracts/shop-demo-data.ts';
import {fileFields} from '../packages/contracts/catalog-file.ts';
import {defaultMapping,type Mapping} from '../packages/contracts/catalog.ts';

export const adapterMapping:Mapping={version:2,fields:{...defaultMapping.fields,url:'url',imageUrl:'anh',sourceRevision:'revision',
  productTitle:'ten_san_pham',category:'danh_muc',size:'kich_co',color:'mau',rating:'rating',reviewCount:'review_count',ratingUpdatedAt:'rating_updated_at'},availabilityValues:{inStock:'con_hang',outOfStock:'tam_het'}};

export async function shopSources(adminUrl:string,origin:string,token:string){
  const fixtures=shopData(origin);
  const shops=await startShopDatabases(adminUrl,fixtures,true);
  const db=shops.stores.get('dailymart')!;
  const url=new URL(adminUrl);
  url.pathname='/showmeout_shop_dailymart';
  url.username='demo_adapter_reader';
  url.password=randomUUID();
  const reader=database(url.href);
  try {
    for(const p of fixtures){
      // Upgrade the bundled SVG rows once, preserving the operator's price and stock changes.
      const rows=await shops.catalogs[p.code]!.items();
      if(rows?.some(row=>row.anh.endsWith('/assets/'+row.ma_san_pham+'.svg'))){
        await seedShop(shops.stores.get(p.code)!,revision=>{
          const current=new Map(p.items(revision).map(item=>[item.ma_bien_the,item]));
          return rows.map(row=>{
            const item=current.get(row.ma_bien_the);
            return item && item.ma_san_pham===row.ma_san_pham && row.anh.endsWith('/assets/'+row.ma_san_pham+'.svg')
              ? {...item,gia_ban:row.gia_ban,ton_kho:row.ton_kho} : {...row,revision};
          });
        });
      }
    }
    for(const p of profiles){
      const created=(await shops.stores.get(p.code)!.query('SELECT min(created_at) AS start FROM snapshots')).rows[0].start;
      shops.catalogs[p.code]!.voucher={code:p.voucher,minimum:100000,expires:created.getTime()+30*86400000};
    }
    const columns=[...fileFields,'tien_te','revision',...ratings];
    const select=columns.map(key=>key==='kich_co'||key==='mau'?
      "item->'thuoc_tinh'->>'"+key+"' AS "+key:"item->>'"+key+"' AS "+key);
    await db.query(`CREATE OR REPLACE VIEW demo_revision AS SELECT max(revision) AS revision FROM snapshots;
      CREATE OR REPLACE VIEW demo_items AS SELECT ${select.join(',')} FROM snapshots,
      LATERAL jsonb_array_elements(items) item WHERE revision=(SELECT revision FROM demo_revision);
      REVOKE CREATE ON SCHEMA public FROM PUBLIC;
      DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='demo_adapter_reader') THEN
      CREATE ROLE demo_adapter_reader LOGIN; END IF; END $$;
      ALTER ROLE demo_adapter_reader PASSWORD '${url.password}';
      GRANT USAGE ON SCHEMA public TO demo_adapter_reader;
      GRANT SELECT ON demo_items,demo_revision TO demo_adapter_reader`);
    const adapter=retailerAdapter({pool:reader,token,view:'demo_items',revisionView:'demo_revision',columns,revisionColumn:'revision'});
    const feed=async()=>{
      // A dynamic export reads current retail inventory at request time.
      const {items,observed}= (await shops.stores.get('beauty-house')!.query('SELECT items,now() AS observed FROM snapshots ORDER BY revision DESC LIMIT 1')).rows[0];
      return {items,total:items.length,observed_at:observed.toISOString()};
    };
    return {...shops,adapter,feed,close:async()=>{await adapter.close();await reader.end();await shops.close()}};
  } catch(error){await reader.end();await shops.close();throw error}
}
