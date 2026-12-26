import {database} from '../api/db.ts';
import {heycupieOrigin,heycupieShop} from '../../packages/contracts/heycupie-shop.ts';
import {seedShop} from '../shop-feed/server.ts';
import {heycupiePort,heycupieSite} from './server.ts';
import {heycupieMailer} from './mails.ts';
import {prepareStore,withOwnChanges} from './store.ts';

// The website on its own: any host with Node and a PostgreSQL database, without the rest of ShowMeOut.
const setting=(name:string)=>process.env[name]?.trim()||undefined;
const url=setting('HEYCUPIE_DATABASE_URL');
if(!url)throw new Error('HEYCUPIE_DATABASE_URL is required');
const origin=setting('HEYCUPIE_ORIGIN')??heycupieOrigin,pool=database(url);
const app=heycupieSite(pool,{origin,adminPassword:setting('HEYCUPIE_ADMIN_PASSWORD'),feedToken:setting('HEYCUPIE_FEED_TOKEN'),proof:setting('HEYCUPIE_VERIFICATION'),mailer:heycupieMailer(process.env)});
await prepareStore(pool);
await seedShop(pool,await withOwnChanges(pool,heycupieShop(origin).items));
await app.listen({host:'127.0.0.1',port:heycupiePort});
console.log(`HeyCupie is ready on http://127.0.0.1:${heycupiePort} for ${origin}`);
for(const signal of ['SIGINT','SIGTERM'] as const)process.once(signal,()=>void app.close().then(()=>pool.end()));
