import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {request} from 'node:http';
import path from 'node:path';
import {createLocalJWKSet,exportJWK,generateKeyPair,SignJWT} from 'jose';
import {localPostgres,availablePort} from '../../scripts/local-postgres.ts';
import {database} from '../../apps/api/db.ts';
import {approveMapping} from '../../apps/api/catalog.ts';
import {defaultMapping,type Scope} from '../../packages/contracts/catalog.ts';
import {apiServer,type ApiConfig} from '../../apps/api/server.ts';
import {authenticator} from '../../apps/api/auth.ts';
import {retailerAdapter} from '../../apps/retailer-adapter/server.ts';
import {retailerPortal} from '../../apps/retailer-portal/server.ts';
import {runImportJob} from '../../apps/worker/jobs.ts';
import {englishMapping} from './retailer-adapter.ts';
import {retailerServer,seedRetailer} from '../../apps/mock-retailer/server.ts';
import {platformProfile} from '../../apps/demo-client/ucp.ts';
import {retailerOperations,retailerCheckoutPolicy,retailerStorePolicies} from '../../apps/api/retailer.ts';

// Synthetic login only: actual API JWT validation, HTTP adapter, worker and PostgreSQL remain in use.
export async function portalFixture(portalOrigin='https://operator.example',checkoutHostedOrigin?:string,apiOptions:Partial<ApiConfig>={}){
  const pg=await localPostgres(),pool=database(pg.databaseUrl),adminUrl=new URL(pg.adminUrl);
  adminUrl.pathname='/showmeout_retailer';const admin=database(adminUrl.href);
  const password=randomUUID(),sourceToken=randomUUID(),scope:Scope={tenant:randomUUID(),environment:'test'};
  let reader:ReturnType<typeof database>|undefined,adapter:ReturnType<typeof retailerAdapter>|undefined,api:ReturnType<typeof apiServer>|undefined,portal:Awaited<ReturnType<typeof retailerPortal>>|undefined;
  let checkoutRetailer:ReturnType<typeof retailerServer>|undefined,checkoutDb:ReturnType<typeof database>|undefined,checkoutOrigin:string|undefined;
  const close=async()=>{await portal?.close();await api?.close();await checkoutRetailer?.close();await checkoutDb?.end();await adapter?.close();await reader?.end();await admin.end();await pool.end();await pg.postgres.stop();};
  try{
    await admin.query(`CREATE TABLE portal_rows(product_id text,variant_id text,title text,price numeric,currency text,stock text,product_url text,image_url text,revision bigint,private_key text);
      INSERT INTO portal_rows VALUES('p1','v1','<script>alert(1)</script> Shirt',150000,'VND','available','https://retailer.example/p','https://retailer.example/i',1,'PRIVATE_DB_SENTINEL'),('p2','v2','Invalid fractional price',1.5,'VND','available','https://retailer.example/p2','https://retailer.example/i2',1,'PRIVATE_DB_SENTINEL');
      CREATE VIEW portal_view AS SELECT product_id,variant_id,title,price,currency,stock,product_url,image_url,revision FROM portal_rows;
      CREATE TABLE portal_revision(revision bigint);INSERT INTO portal_revision VALUES(1);CREATE VIEW portal_revision_view AS SELECT revision FROM portal_revision;
      CREATE ROLE portal_reader LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      GRANT CONNECT ON DATABASE showmeout_retailer TO portal_reader;GRANT USAGE ON SCHEMA public TO portal_reader;GRANT SELECT ON portal_view,portal_revision_view TO portal_reader;`);
    const readerUrl=new URL(adminUrl);readerUrl.username='portal_reader';readerUrl.password=password;reader=database(readerUrl.href);
    let now=Date.now();adapter=retailerAdapter({pool:reader,view:'portal_view',revisionView:'portal_revision_view',columns:Object.values(englishMapping.fields),revisionColumn:'revision',token:sourceToken,now:()=>now});
    const sourceOrigin=await adapter.listen({host:'127.0.0.1',port:0});
    const keys=await generateKeyPair('RS256'),jwk=await exportJWK(keys.publicKey);jwk.kid='fixture';
    const audience='https://fixture.example/mcp';
    const issue=(sub:string,scopes=['catalog:read','catalog:write'])=>new SignJWT({sub,azp:'portal-fixture',scope:scopes.join(' '),permissions:scopes}).setProtectedHeader({alg:'RS256',kid:'fixture'}).setIssuer('https://identity.example/').setAudience(audience).setIssuedAt().setExpirationTime('30m').sign(keys.privateKey);
    const token=await issue('operator'),foreignToken=await issue('foreign'),readToken=await issue('operator',['catalog:read']);
    const authenticate=authenticator({issuer:'https://identity.example/',audience,clients:['portal-fixture']},createLocalJWKSet({keys:[jwk]}));
    await approveMapping(pool,scope,defaultMapping,'fixture-bootstrap');
    const apiOrigin='http://127.0.0.1:'+await availablePort();
    const checkoutProof=randomUUID();
    if(checkoutHostedOrigin){checkoutDb=database(pg.retailerUrl);await seedRetailer(checkoutDb);checkoutRetailer=retailerServer(checkoutDb,checkoutProof,{hostedOrigin:checkoutHostedOrigin});checkoutOrigin=await checkoutRetailer.listen({host:'127.0.0.1',port:0});}
    // A shop source given as {origin:'fixture'} reads the fixture's own adapter, so a test can import one feed as a registered shop.
    const shopSources=apiOptions.shopSources?Object.fromEntries(Object.entries(apiOptions.shopSources).map(([shop,value])=>[shop,value.origin==='fixture'?{origin:sourceOrigin,token:sourceToken}:value])):undefined;
    api=apiServer(pool,{origin:apiOrigin,issuer:'https://identity.example/',scope,operatorSubjects:['operator'],authenticate,catalogSource:{origin:sourceOrigin,token:sourceToken},checkoutPolicy:checkoutOrigin?retailerCheckoutPolicy(checkoutOrigin,checkoutProof,true):undefined,storePolicies:checkoutOrigin?retailerStorePolicies(checkoutOrigin,checkoutProof,true):undefined,
      ...(checkoutOrigin?{guestShopping:true,commerce:{retailer:retailerOperations(checkoutOrigin,checkoutProof,true,checkoutHostedOrigin)},ucp:{platformProfileUrl:'https://platform.example/.well-known/ucp',platformProfile:platformProfile(true)},ucpCommerce:{retailer:retailerOperations(checkoutOrigin,checkoutProof,true,checkoutHostedOrigin)}}:{}),...apiOptions,...(shopSources?{shopSources}:{})});
    await api.listen({host:'127.0.0.1',port:Number(new URL(apiOrigin).port)});
    const apiCall=async(route:string,body?:unknown,proof=token)=>{
      const response=await fetch(new URL(route,apiOrigin),{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+proof,...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
      return{status:response.status,body:await response.json() as any};
    };
    const csrf='fixture-csrf',journalPath=path.resolve('.cache/r2',randomUUID()+'.sqlite');
    const wireReads:{route:string;bytes:number}[]=[];
    // Loopback bridge mirrors production JSON decoding and its 262144-byte default ceiling; not production HTTPS/DNS.
    const boundedRemote=async(endpoint:URL,proof:string,method:'GET'|'POST'|'PUT',body?:unknown,maxBytes=262144)=>new Promise<{status:number;body:unknown}>((resolve,reject)=>{
      const encoded=body===undefined?undefined:Buffer.from(JSON.stringify(body));
      const sent=request(new URL(endpoint.pathname+endpoint.search,apiOrigin),{method,timeout:10000,headers:{authorization:'Bearer '+proof,accept:'application/json',...(encoded?{'content-type':'application/json','content-length':String(encoded.length)}:{})}},response=>{
        const status=response.statusCode??0;
        if(status>=300&&status<400||!String(response.headers['content-type']).startsWith('application/json')){response.resume();reject(new Error('ucp_profile_response_rejected'));return;}
        let size=0;const chunks:Buffer[]=[];
        response.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>maxBytes)sent.destroy(new Error('ucp_response_too_large'));else chunks.push(chunk);});
        response.on('end',()=>{try{wireReads.push({route:endpoint.pathname,bytes:size});resolve({status,body:JSON.parse(Buffer.concat(chunks).toString('utf8'))});}catch{reject(new Error('invalid_ucp_json'));}});
        response.on('error',reject);
      });
      sent.on('timeout',()=>sent.destroy(new Error('ucp_request_timeout')));sent.on('error',reject);sent.end(encoded);
    });
    portal=await retailerPortal({origin:portalOrigin,middlewareOrigin:'https://fixture.example',journalPath,login:{issuer:'https://identity.example/',clientId:'portal-fixture',clientSecret:'TEST_ONLY_CLIENT_SECRET',audience},
      registerLogin:(app,journal)=>{app.get('/login',async(_request,reply)=>{
        const raw=randomBytes(32).toString('base64url');
        journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires,account) VALUES(?,?,?,?,?,?)').run(createHash('sha256').update(raw).digest('hex'),'fixture-operator',token,csrf,Date.now()+1800000,'Synthetic operator fixture');
        return reply.header('set-cookie',`__Host-smo_operator=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax`).redirect('/catalog');
      });},
      remote:boundedRemote});
    // A brand-new Auth0 account carries no role, so its token has no scope and no permissions claim: identity only.
    const newcomerToken=await new SignJWT({sub:'newcomer',azp:'portal-fixture'}).setProtectedHeader({alg:'RS256',kid:'fixture'}).setIssuer('https://identity.example/').setAudience(audience).setIssuedAt().setExpirationTime('30m').sign(keys.privateKey);
    // Any further signed-in person (identity only, like a new Auth0 account), for tests that need several shops and their staff.
    const issueFor=(sub:string)=>new SignJWT({sub,azp:'portal-fixture'}).setProtectedHeader({alg:'RS256',kid:'fixture'}).setIssuer('https://identity.example/').setAudience(audience).setIssuedAt().setExpirationTime('30m').sign(keys.privateKey);
    return {portal,api,pool,scope,admin,apiCall,token,foreignToken,readToken,newcomerToken,issueFor,issue,sourceToken,csrf,sourceOrigin,journalPath,close,wireReads,checkoutRetailer,checkoutDb,checkoutOrigin,checkoutProof,apiOrigin,pg,
      worker:async()=>{now+=300001;return runImportJob(pool,scope,sourceOrigin,sourceToken,true,shopSources);}};
  }catch(error){await close();throw error;}
}
