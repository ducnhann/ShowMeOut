import {Pool} from 'pg';
import {retailerAdapter} from './server.ts';
const {CATALOG_DATABASE_URL,CATALOG_VIEW,CATALOG_REVISION_VIEW,CATALOG_COLUMNS,CATALOG_REVISION_COLUMN,CATALOG_ADAPTER_TOKEN}=process.env;
if(!CATALOG_DATABASE_URL||!CATALOG_VIEW||!CATALOG_REVISION_VIEW||!CATALOG_COLUMNS||!CATALOG_REVISION_COLUMN||!CATALOG_ADAPTER_TOKEN)
  throw new Error('Retailer-side catalog adapter configuration is required');
let url:URL;try{url=new URL(CATALOG_DATABASE_URL);}catch{throw new Error('PostgreSQL catalog URL required');}
if(!['postgres:','postgresql:'].includes(url.protocol))throw new Error('PostgreSQL catalog URL required');
const pool=new Pool({connectionString:CATALOG_DATABASE_URL,max:4,connectionTimeoutMillis:3000});
const app=retailerAdapter({pool,token:CATALOG_ADAPTER_TOKEN,schema:process.env.CATALOG_SCHEMA??'public',view:CATALOG_VIEW,
  revisionView:CATALOG_REVISION_VIEW,columns:CATALOG_COLUMNS.split(',').map(value=>value.trim()),revisionColumn:CATALOG_REVISION_COLUMN});
await app.listen({host:'127.0.0.1',port:3102});
console.log('Retailer catalog-only adapter listening on loopback:3102; use the configured HTTPS proxy');
for(const signal of ['SIGINT','SIGTERM']as const)process.once(signal,()=>{void app.close().then(()=>pool.end());});
