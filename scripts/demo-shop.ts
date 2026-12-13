import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {database} from '../apps/api/db.ts';
import {rolePassword} from './migrate.ts';
import {demoProducts} from './demo-catalog.ts';

// The database of a synthetic shop, for the adapter part of the demo. It stands for the shop's own system: ordinary tables plus the
// example view of docs/ADAPTER_SETUP.md. Running it again changes only the reader's password, so edited prices and stock stay.
export async function seedDemoShop(adminUrl:string,options:{password:string;imageOrigin:string}){
  const password=rolePassword(options.password,'DEMO_SHOP_DB_PASSWORD'),products=demoProducts('pos',options.imageOrigin);
  const admin=database(adminUrl);
  try{
    if(!(await admin.query("SELECT FROM pg_database WHERE datname='demo_shop'")).rowCount)await admin.query('CREATE DATABASE demo_shop');
  }finally{await admin.end()}
  const url=new URL(adminUrl);url.pathname='/demo_shop';
  const shop=database(url.href);
  try{
    const ready=async(name:string)=>(await shop.query('SELECT to_regclass($1) IS NOT NULL AS ready',[name])).rows[0].ready;
    if(!await ready('public.products')){
      const db=await shop.connect();
      try{
        await db.query('BEGIN');
        await db.query(`CREATE TABLE products(id int PRIMARY KEY,code text UNIQUE NOT NULL,name text NOT NULL,category text,image_url text,published boolean NOT NULL DEFAULT true);
          CREATE TABLE variants(id int PRIMARY KEY,product_id int NOT NULL REFERENCES products,sku text UNIQUE NOT NULL,size text,color text);
          CREATE TABLE prices(variant_id int PRIMARY KEY REFERENCES variants,price numeric NOT NULL);
          CREATE TABLE inventory(variant_id int PRIMARY KEY REFERENCES variants,quantity int NOT NULL)`);
        let id=0;
        for(const [n,p] of products.entries()){
          await db.query('INSERT INTO products VALUES($1,$2,$3,$4,$5)',[n+1,p.code,p.name,p.category,p.image]);
          for(const v of p.variants){
            await db.query('INSERT INTO variants VALUES($1,$2,$3,$4,$5)',[++id,n+1,v.sku,v.size,p.colour]);
            await db.query('INSERT INTO prices VALUES($1,$2)',[id,p.price]);
            await db.query('INSERT INTO inventory VALUES($1,$2)',[id,v.quantity]);
          }
        }
        await db.query('COMMIT');
      }catch(error){await db.query('ROLLBACK');throw error}finally{db.release()}
    }
    if(!await ready('showmeout.catalog'))
      await shop.query(await readFile(new URL('../apps/retailer-adapter/sql/catalog-view.example.sql',import.meta.url),'utf8'));
    await shop.query(`ALTER ROLE showmeout_reader PASSWORD '${password}'`);
    return (await shop.query('SELECT count(*)::int AS rows FROM showmeout.catalog')).rows[0].rows as number;
  }finally{await shop.end()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {ADMIN_DATABASE_URL,DEMO_SHOP_DB_PASSWORD,RETAILER_HOSTED_ORIGIN}=process.env;
  if(!ADMIN_DATABASE_URL||!['localhost','127.0.0.1'].includes(new URL(ADMIN_DATABASE_URL).hostname))throw new Error('Local ADMIN_DATABASE_URL required');
  const rows=await seedDemoShop(ADMIN_DATABASE_URL,{password:DEMO_SHOP_DB_PASSWORD??'',imageOrigin:RETAILER_HOSTED_ORIGIN??''});
  console.log(`Demo shop database ready: ${rows} variants in showmeout.catalog`);
}
