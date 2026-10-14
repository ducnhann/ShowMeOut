import { retailerPortal } from './server.ts';
const {PORTAL_ORIGIN,PUBLIC_ORIGIN,AUTH_ISSUER,AUTH_AUDIENCE,PORTAL_CLIENT_ID,PORTAL_CLIENT_SECRET}=process.env;
if(!PORTAL_ORIGIN||!PUBLIC_ORIGIN||!AUTH_ISSUER||!AUTH_AUDIENCE||!PORTAL_CLIENT_ID||!PORTAL_CLIENT_SECRET)throw new Error('Portal HTTPS origins and managed Auth0 client settings are required');
const app=await retailerPortal({origin:PORTAL_ORIGIN,middlewareOrigin:PUBLIC_ORIGIN,login:{issuer:AUTH_ISSUER,audience:AUTH_AUDIENCE,clientId:PORTAL_CLIENT_ID,clientSecret:PORTAL_CLIENT_SECRET}});
await app.listen({host:'127.0.0.1',port:3201});
console.log('ShowMeOut retailer portal listening on loopback:3201 behind configured HTTPS');
for(const signal of ['SIGINT','SIGTERM'] as const)process.once(signal,()=>{void app.close();});
