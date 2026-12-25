import {ChannelHistorySchema,ChannelPolicySchema,SalesSchema} from '../../packages/contracts/retailer-settings.ts';
import Fastify,{type FastifyReply,type FastifyRequest} from 'fastify';
import {OwnReadinessSchema,ReadinessIssuesSchema,ReviewSetSchema,ShopReadinessSchema} from '../api/readiness.ts';
import {AgentPreviewSchema,type ReadinessData} from './readiness-view.ts';
import {languages,themes,withPreferences,messages,ui} from './i18n/preferences.ts';
import type {AccessPageData} from './access-view.ts';
import {RegistrationFormSchema,registrationFields,ShopCodeSchema,WebsiteSchema} from '../../packages/contracts/shop-profile.ts';
import path from 'node:path';
import { z, ZodError } from 'zod';
import { MappingSchema } from '../../packages/contracts/catalog.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { requestUcpJson } from '../../packages/contracts/ucp/remote.ts';
import { CommerceJournal } from '../demo-client/journal.ts';
import { clientSession, registerClientLogin, requireClientSession, safeNext, type ClientSession, type LoginConfig } from '../demo-client/auth.ts';
import { landingPhotos } from './landing-view.ts';
import { portalPage, type PlatformPageData, type PortalState } from './view.ts';
import {codQuery,CodPageSchema,type CodPageData} from './cod-orders-view.ts';
import {CodStageSchema,ShopActionSchema} from '../../packages/contracts/cod-orders.ts';
import {loadOperations,type OperationsData} from './operations-view.ts';
import {ProductQuerySchema,AuditSchema,PlatformProductsSchema,PlatformSellersSchema,QualitySchema} from '../api/platform-admin.ts';
import {connectionView} from './platform-view.ts';
import {CheckoutPolicySchema,CheckoutPolicyWriteSchema,recipientFields} from '../../packages/contracts/retailer-policy.ts';
import {StorePoliciesSchema,StorePoliciesWriteSchema,storePolicyLimits} from '../../packages/contracts/store-policies.ts';
import {AccessListSchema,AccessSchema} from '../api/operators.ts';
import {ShopListSchema,ShopSchema} from '../api/shops.ts';
import {healthStates,SourceHealthSchema} from '../api/catalog-sources.ts';
import {RunErrorsSchema,SyncHealthSchema,SyncRunsSchema} from '../api/sync-runs.ts';
import {readFile} from 'node:fs/promises';
import {AdapterSchema,WizardMethod,WizardQuery} from './connect-view.ts';
import {CatalogFeedSchema,CatalogFileSchema,exportTime,fieldNames,fileErrors,FilePreviewSchema,FileRowsSchema,type FeedData,type FileData} from './file-view.ts';
import {catalogSizes,onboardingStates,onboardingSystems,OnboardingList} from '../api/onboarding.ts';
import {fileFields,fileLimits,toCsv,type FileField} from '../../packages/contracts/catalog-file.ts';
import {IngestionKeysSchema,IngestSnapshotsSchema,type PushData} from './push-view.ts';

const sourceSchema=z.object({state:z.enum(['connected','unavailable','not_configured']),origin:z.string().optional(),fields:z.array(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/)).max(100),total:z.number().optional(),revision:z.number().optional(),checkedAt:z.string().optional()});
const previewSchema=z.object({rows:z.array(z.object({item:z.object({title:z.string().max(200),variantId:z.string().max(120),priceMinor:z.number(),currency:z.literal('VND'),availability:z.enum(['in_stock','out_of_stock'])}).nullable(),issue:z.literal('invalid_source_item').nullable()})).max(100),total:z.number(),revision:z.number(),sampled:z.number()});
const statusSchema=z.object({catalog:z.object({generation:z.number(),source_revision:z.union([z.string(),z.number()]),activated_at:z.string().nullable()}).nullable(),
  imports:z.array(z.object({id:z.string().uuid(),received:z.number(),accepted:z.number(),quarantined:z.number(),created_at:z.string(),generation:z.number()})).max(20),
  jobs:z.array(z.object({id:z.string().uuid(),mapping_id:z.string().uuid(),state:z.enum(['pending','running','succeeded','dead']),attempts:z.number(),error_code:z.string().nullable(),available_at:z.string().optional()})).max(20),
  quarantine:z.array(z.object({import_id:z.string().uuid(),source_id:z.string().max(120),reason:z.string().max(200)})).max(100),
  quarantineReasons:z.array(z.object({reason:z.string().max(200),count:z.number().int().nonnegative()})).max(50).optional()});
const channelSchema=z.enum(['claude','web_agent','unknown']),isoSchema=z.string().datetime();
const ordersSchema=z.object({synthetic:z.literal(true),days:z.union([z.literal(7),z.literal(30),z.literal(90)]),channel:channelSchema.nullable(),status:z.enum(['placed','canceled']).nullable(),seller:z.string().max(64).nullable(),sellers:z.array(z.object({id:z.string().max(64),name:z.string().max(120)}).strict()).max(50),from:isoSchema,to:isoSchema,
  orders:z.array(z.object({order_id:z.string().uuid(),status:z.enum(['placed','canceled']),stage:CodStageSchema.nullable(),amount:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),currency:z.literal('VND'),placed_at:isoSchema,channel:channelSchema,seller_id:z.string().max(64).nullable(),seller_name:z.string().max(120).nullable()}).strict()).max(100),truncated:z.boolean(),
  uncertain:z.array(z.object({id:z.string().uuid(),state:z.enum(['executing','unknown_outcome']),channel:channelSchema,dispatched_at:isoSchema}).strict()).max(100),uncertainTruncated:z.boolean(),
  failedCheckouts:z.array(z.object({error:z.string().regex(/^[a-z][a-z0-9_]{0,119}$/),channel:channelSchema,count:z.number().int().positive(),last_at:isoSchema}).strict()).max(50).default([])}).strict();
export type Orders=z.infer<typeof ordersSchema>;
const historySchema=z.object({history:z.array(z.object({subject:z.string().max(200),state:z.string().max(20),role:z.string().max(20),actor:z.string().max(64),changedAt:z.string(),reason:z.string().max(300).optional()}).strict()).max(50)}).strict();
const storePoliciesSchema=z.discriminatedUnion('state',[z.object({state:z.literal('connected'),policies:StorePoliciesSchema,own:z.boolean().optional()}).strict(),z.object({state:z.literal('not_configured')}).strict()]);
const contentPolicy="default-src 'none'; style-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
export async function retailerPortal(options:{origin:string;middlewareOrigin:string;login:Omit<LoginConfig,'origin'|'scopes'|'returnPath'|'namespace'>;journalPath?:string;
  registerLogin?:typeof registerClientLogin;remote?:(endpoint:URL,token:string,method:'GET'|'POST'|'PUT',body?:unknown,maxBytes?:number)=>Promise<{status:number;body:unknown}>}) {
  let origin:URL,middleware:URL;
  try{origin=new URL(options.origin);middleware=new URL(options.middlewareOrigin);}catch{throw new Error('portal_https_origins_required');}
  for(const url of [origin,middleware])if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error('portal_https_origins_required');
  const journal=new CommerceJournal(options.journalPath??path.resolve('.cache/retailer-portal/journal.sqlite'));
  journal.db.exec('CREATE TABLE IF NOT EXISTS portal_drafts(owner TEXT PRIMARY KEY,state TEXT NOT NULL)');
  const app=Fastify({logger:false,bodyLimit:16384,requestTimeout:10000,trustProxy:false});
  app.addHook('onClose',async()=>journal.close());
  app.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string'},(_request,body,done)=>{
    const params=new URLSearchParams(String(body));
    if(new Set(params.keys()).size!==[...params.keys()].length)return done(new Error('invalid_input'));
    done(null,Object.fromEntries(params));
  });
  // Only the CSV form sends files. Its route has its own size limit.
  app.addContentTypeParser('multipart/form-data',{parseAs:'buffer'},(_request,body,done)=>done(null,body));
  app.addHook('onRequest',async(request,reply)=>{
    reply.header('cache-control','no-store').header('x-content-type-options','nosniff').header('referrer-policy','same-origin')
      .header('content-security-policy',contentPolicy)
      .header('strict-transport-security','max-age=31536000');
    if(request.headers.host!==origin.host||request.headers.origin&&request.headers.origin!==origin.origin||request.method==='POST'&&request.headers.origin!==origin.origin)throw new AppError('origin_denied',403);
  });
  app.addHook('onRequest',(request,_reply,done)=>withPreferences(request.headers.cookie,done));
  const returnTo=z.union([z.enum(['/','/access','/catalog','/imports','/orders','/channels','/checkout','/policies','/readiness','/terms','/signed-out',
    '/platform','/platform/orders','/platform/catalog','/platform/health','/platform/audit']),z.templateLiteral(['/catalog?method=',WizardMethod])]);
  const next=z.string().refine(value=>safeNext(value)===value).optional();
  const preference=z.union([
    z.strictObject({csrf:z.string(),returnTo,next,language:z.enum(languages)}),
    z.strictObject({csrf:z.string(),returnTo,next,theme:z.enum(themes)})
  ]);
  app.post('/preferences',async(request,reply)=>{
    const form=preference.parse(request.body);
    if(clientSession(journal,request,'operator')||!['/signed-out','/terms'].includes(form.returnTo))
      requireClientSession(journal,request,form.csrf,'operator');
    const destination=form.returnTo==='/signed-out'&&form.next?'/signed-out?next='+encodeURIComponent(form.next):form.returnTo;
    const setting='language' in form?'language='+form.language:'theme='+form.theme;
    return reply.header('set-cookie','__Host-portal-'+setting+'; Max-Age=31536000; Path=/; Secure; HttpOnly; SameSite=Lax').redirect(destination,303);
  });
  (options.registerLogin??registerClientLogin)(app,journal,{...options.login,origin:origin.origin,scopes:['catalog:read','catalog:write'],returnPath:'/catalog',namespace:'operator'});
  const remote=options.remote??((endpoint,token,method,body,maxBytes=262144)=>requestUcpJson(endpoint.href,method,{authorization:`Bearer ${token}`},body,maxBytes));
  const call=async(token:string,route:string,method:'GET'|'POST'|'PUT'='GET',body?:unknown,maxBytes?:number)=>{
    const result=await remote(new URL(route,middleware),token,method,body,maxBytes);
    if(result.status<200||result.status>=300) {
      const parsed=z.object({error:z.string().regex(/^[a-z_]{1,80}$/)}).safeParse(result.body);
      throw new AppError(parsed.success?parsed.data.error:'middleware_request_failed',result.status===401?401:result.status===403?403:result.status===404?404:result.status===409?409:result.status>=500?502:400);
    }
    return result.body;
  };
  const load=(owner:string):PortalState=>{
    const row=journal.db.prepare('SELECT state FROM portal_drafts WHERE owner=?').get(owner);
    return row?JSON.parse(String(row.state)):{};
  };
  const save=(owner:string,state:PortalState)=>journal.db.prepare('INSERT INTO portal_drafts VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET state=excluded.state').run(owner,JSON.stringify(state));
  // The orders that wait for the shop. The page shows the rest without them when they cannot be read.
  async function codPage(token:string,at:string,query:{cod?:CodPageData['which'];cod_done?:CodPageData['done'];cod_error?:string}):Promise<CodPageData>{
    const which=query.cod??'open';
    let page:CodPageData['page'];
    try{page=CodPageSchema.parse(await call(token,'/admin/cod-orders?which='+which,'GET',undefined,2*1024*1024))}catch(error){checkAccess(error)}
    return {path:at,which,page,done:query.cod_done,error:query.cod_error};
  }
  const verified=new WeakMap<FastifyRequest,PlatformPageData>();
  const savedRevision=new Map<string,number>();
  const checkAccess=(error:unknown)=>{
    if(error instanceof AppError&&[401,403].includes(error.status))throw error;
  };
  const busy=new Set<string>();
  // A page does not wait long for something it can do without.
  const within=async<T>(ms:number,work:Promise<T>):Promise<T|undefined>=>{
    let timer:NodeJS.Timeout|undefined;
    try{return await Promise.race([work,new Promise<undefined>(resolve=>{timer=setTimeout(()=>resolve(undefined),ms)})])}finally{clearTimeout(timer)}
  };
  // A session ended (its time ran out, or the middleware no longer accepts its token): sign in again and come back to the same
  // page, or to the step of the form that was sent. Drafts are kept per operator, so Preview, Approve and Import resume where they were.
  const hadSession=(request:{headers:{cookie?:string}})=>/(?:^|;\s*)__Host-smo_operator=/.test(request.headers.cookie??'');
  const signInAgain=(next:string)=>'/login?next='+encodeURIComponent(next);
  const actionReturn:Record<string,string>={'push-key':'/catalog#push-api','push-revoke':'/catalog#push-api','push-approve':'/catalog#push-api','push-compare':'/catalog#push-api','switch-compare':'/catalog#switch','switch-confirm':'/catalog#switch','switch-cancel':'/catalog#connect','push-retry':'/catalog#push-api','push-skip':'/catalog#push-api',preview:'/catalog',approve:'/catalog#preview',import:'/catalog#approval','checkout-policy':'/checkout#checkout-settings',
    channels:'/channels#channel-settings','store-policies':'/policies#store-policies','access-request':'/access','accept-terms':'/readiness#blockers','shop-visibility':'/readiness#visibility','shop-orders':'/readiness#orders','cod-accept':'/orders#cod-orders','cod-ship':'/orders#cod-orders','cod-reject':'/orders#cod-orders','cod-reply':'/orders#cod-orders','access-decide':'/access#waiting',
    'file-upload':'/catalog#catalog-file','file-columns':'/catalog#catalog-file','file-confirm':'/catalog#catalog-file','file-retry':'/catalog#catalog-file','file-skip':'/catalog#catalog-file',
    'adapter-connect':'/catalog#adapter','feed-connect':'/catalog#feed','onboarding-request':'/catalog#onboarding','onboarding-state':'/platform#onboarding-requests',
    'seller-state':'/platform#retailers','shop-decide':'/platform#registrations','product-state':'/platform/catalog#products','review-approve':'/platform/catalog#review'};
  const returnFor=(url:string)=>{const path=url.split('?')[0]!;const action=/^\/actions\/([a-z-]+)$/.exec(path)?.[1];return action?actionReturn[action]??'/':safeNext(path)??'/';};
  // The one page an operator who is not approved yet may open: their own standing, and, for a super admin, everyone else's.
  const accessSchema=z.object({subject:z.string().min(1).max(200),access:AccessSchema.nullable(),registration:ShopSchema.optional()}).strict();
  // A registration that could not be sent comes back with everything that was typed. Contact details never go into an address.
  const returnedForm=async(reply:FastifyReply,session:ClientSession,form:Pick<AccessPageData,'values'|'problems'|'error'|'joining'>)=>{
    let own:z.infer<typeof accessSchema>|undefined;
    try{own=accessSchema.parse(await call(session.accessToken,'/admin/access'))}catch{/* the form itself is what matters */}
    return reply.code(400).type('text/html').send(portalPage('/access',session,{},{state:'connected',fields:[]},undefined,[],undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,
      {self:own?.access??null,subject:own?.subject??'',...(own?.registration?{registration:own.registration}:{}),...form},{role:'operator'}));
  };
  app.get('/terms',async(request,reply)=>reply.type('text/html').send(portalPage('/terms',clientSession(journal,request,'operator'),{},{state:'unavailable',fields:[]})));
  app.get('/access',async(request,reply)=>{
    const session=clientSession(journal,request,'operator');
    if(!session)return reply.redirect(hadSession(request)?signInAgain(returnFor(request.url)):'/signed-out');
    const self=accessSchema.parse(await call(session.accessToken,'/admin/access'));
    const superAdmin=self.access?.role==='super_admin'&&self.access.state==='approved';
    // A shop's owner manages that shop's staff here; other staff of the shop only see their own standing (the API refuses them the list).
    const shop=self.access?.state==='approved'&&self.access.role==='operator'?self.access.sellerId??undefined:undefined;
    const optional=async<T>(path:string,schema:z.ZodType<T>):Promise<T|undefined>=>{
      try{return schema.parse(await call(session.accessToken,path))}
      catch(error){if(error instanceof AppError&&error.status===401)throw error;return undefined}
    };
    const operators=superAdmin?AccessListSchema.parse(await call(session.accessToken,'/admin/operators')).operators:shop?(await optional('/admin/operators',AccessListSchema))?.operators:undefined;
    const history=superAdmin?historySchema.parse(await call(session.accessToken,'/admin/operators/history')).history:shop&&operators?(await optional('/admin/operators/history',historySchema))?.history:undefined;
    const error=z.object({error:z.string().regex(/^[a-z_]{1,80}$/).optional()}).catch({}).parse(request.query).error;
    return reply.type('text/html').send(portalPage('/access',session,load(session.owner),{state:'connected',fields:[]},undefined,[],undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,
      {self:self.access,subject:self.subject,...(self.registration?{registration:self.registration}:{}),...(operators?{operators}:{}),...(history?{history}:{}),...(error?{error}:{})},{role:superAdmin?'super_admin':'operator',...(shop?{shop}:{})}));
  });
  // Signed out: no workspace page and no tab is shown, only the public page about ShowMeOut and the ways in.
  // The photographs of that page: three files this repo ships, so a request can never name another one.
  app.get('/assets/landing/:file',async(request,reply)=>{
    const name=landingPhotos.find(photo=>photo+'.jpg'===(request.params as {file:string}).file);
    if(!name)throw new AppError('not_found',404);
    return reply.type('image/jpeg').header('cache-control','public, max-age=3600').send(await readFile(new URL(`../../assets/landing/${name}.jpg`,import.meta.url)));
  });
  app.get('/signed-out',async(request,reply)=>{
    if(clientSession(journal,request,'operator'))return reply.redirect('/');
    const next=safeNext((request.query as {next?:unknown}|undefined)?.next);
    return reply.type('text/html').header('content-security-policy',contentPolicy+"; img-src 'self'").send(portalPage('/signed-out',undefined,{},{state:'unavailable',fields:[]},undefined,[],undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,next?{next}:{}));
  });
  // The reader's role decides the workspace.
  // A refusal (4xx) means no approved role; an unreachable or broken answer is an error, not "retailer": otherwise a super admin
  // whose read failed would be shown the shop's catalog.
  const standingOf=async(token:string)=>{
    const self=accessSchema.parse(await call(token,'/admin/access'));
    return self.access?.state==='approved'?self.access:undefined;
  };
  const roleOf=async(token:string)=>(await standingOf(token))?.role;
  // The registered shop an approved operator works for: their workspace is that shop's alone (admin-gate.ts in the API).
  // The ShowMeOut super admin's own pages. A retailer operator who opens one is sent to their own workspace.
  for(const route of ['/platform','/platform/catalog','/platform/orders','/platform/health','/platform/audit'])app.get(route,async(request,reply)=>{
    const session=clientSession(journal,request,'operator');
    if(!session)return reply.redirect(hadSession(request)?signInAgain(returnFor(request.url)):'/signed-out');
    if(await roleOf(session.accessToken)!=='super_admin')return reply.redirect('/');
    verified.set(request,{role:'super_admin'});
    // A thousand shops with their health do not fit the usual limit.
    const optional=async<T>(path:string,schema:z.ZodType<T>,maxBytes=1024*1024):Promise<T|undefined>=>{try{return schema.parse(await call(session.accessToken,path,'GET',undefined,maxBytes));}catch(error){checkAccess(error);return undefined;}};
    const platform:PlatformPageData={role:'super_admin'};
    let orders:Orders|undefined,operations:OperationsData|undefined;
    if(route==='/platform'){
      const status=z.object({sync:z.enum(['',...healthStates]).optional()}).catch({}).parse(request.query).sync??'';
      platform.syncHealth={status,list:await optional('/admin/platform/sync-health?sort=stalest'+(status?'&status='+status:''),SyncHealthSchema)};
      platform.shopReadiness=await optional('/admin/platform/readiness',ShopReadinessSchema);
      platform.sellers=await optional('/admin/platform/sellers',PlatformSellersSchema);platform.shops=await optional('/admin/platform/shops',ShopListSchema);platform.onboarding=(await optional('/admin/platform/onboarding-requests',OnboardingList))?.requests;platform.error=z.object({error:z.string().regex(/^[a-z_]{1,80}$/).optional()}).catch({}).parse(request.query).error;}
    if(route==='/platform/catalog'){
      const {review,approved,error,...rest}=z.looseObject({review:z.string().regex(/^[a-z0-9][a-z0-9-]{2,39}$/).optional(),approved:z.string().regex(/^\d{1,4}$/).optional(),error:z.string().regex(/^[a-z_]{1,80}$/).optional()}).parse(request.query);
      const query=ProductQuerySchema.parse(rest);
      platform.review={set:await optional('/admin/platform/review'+(review?'?shop='+review:''),ReviewSetSchema,8*1024*1024),...(error?{error}:approved?{approved:Number(approved)}:{})};
      const search=new URLSearchParams(Object.entries(query).filter((entry):entry is [string,string]=>Boolean(entry[1])));
      platform.moderation={query,products:await optional('/admin/platform/products'+(search.size?'?'+search:''),PlatformProductsSchema),quality:await optional('/admin/platform/quality',QualitySchema),
        feedErrors:(await optional('/admin/imports',statusSchema))?.quarantineReasons};
    }
    if(route==='/platform/orders'){
      const query=z.object({days:z.enum(['7','30','90']).optional(),channel:z.enum(['','claude','web_agent','unknown']).optional(),status:z.enum(['','placed','canceled']).optional(),seller:z.string().regex(/^(|unknown|[a-z0-9][a-z0-9_-]{0,63})$/).optional(),...codQuery}).strict().parse(request.query);
      orders=await optional('/admin/orders?'+new URLSearchParams(Object.entries({days:query.days??'7',channel:query.channel,status:query.status,seller:query.seller}).filter((entry):entry is [string,string]=>Boolean(entry[1]))),ordersSchema);
      platform.cod=await codPage(session.accessToken,route,query);
    }
    if(route==='/platform/health'){
      operations=await loadOperations(path=>call(session.accessToken,path));
      const source=await optional('/admin/source',sourceSchema),status=await optional('/admin/imports',statusSchema);
      platform.connection=connectionView(source,status);
    }
    if(route==='/platform/audit')platform.audit=await optional('/admin/platform/audit',AuditSchema);
    return reply.type('text/html').send(portalPage(route,session,{},{state:'connected',fields:[]},undefined,[],undefined,undefined,undefined,undefined,undefined,orders,undefined,operations,undefined,platform));
  });
  // Retailer tabs that used to exist: Operations now belongs to the platform.
  app.get('/platform/channels',async(_request,reply)=>reply.redirect('/platform'));
  app.get('/operations',async(_request,reply)=>reply.redirect('/platform/health'));
  for(const route of ['/','/catalog','/imports','/orders','/checkout','/channels','/policies'])app.get(route,async(request,reply)=>{
    const session=clientSession(journal,request,'operator');
    if(!session)return reply.redirect(hadSession(request)?signInAgain(returnFor(request.url)):'/signed-out');
    // The super admin runs the platform, not a shop: none of the retailer's pages or actions are theirs.
    const standing=await standingOf(session.accessToken);
    if(standing?.role==='super_admin')return reply.redirect('/platform');
    const shop=standing?.role==='operator'?standing.sellerId??undefined:undefined;
    if(!standing)return reply.redirect('/access');
    verified.set(request,{role:standing.role,shop});
    // A shop's workspace: overview, its catalog, its orders and its store policies. Settings shared by every shop are not theirs.
    if(shop&&!['/','/catalog','/imports','/orders','/policies'].includes(route))return reply.redirect('/');
    const {system,frequency,method:selected,error:fileError,adapter:adapterError,feed:feedError,switch:switchError,...rest}=route==='/catalog'?z.looseObject({error:z.string().regex(/^[a-z_]{1,80}$/).optional(),adapter:z.string().regex(/^[a-z_]{1,80}$/).optional(),feed:z.string().regex(/^[a-z_]{1,80}$/).optional(),switch:z.string().regex(/^[a-z_]{1,80}$/).optional()}).extend(WizardQuery.shape).parse(request.query):request.query as Record<string,undefined>;
    const method=selected??(adapterError?'adapter':feedError?'feed':fileError?'csv':system||frequency?'choose':undefined);
    const wizard={...(method?{method}:{}),...(system?{system}:{}),...(frequency?{frequency}:{})};
    const query=z.object({days:z.enum(['7','30','90']).optional(),...(route==='/orders'?{channel:z.enum(['','claude','web_agent','unknown']).optional(),status:z.enum(['','placed','canceled']).optional(),seller:z.string().regex(/^(|unknown|[a-z0-9][a-z0-9_-]{0,63})$/).optional(),...codQuery}:{})}).strict().parse(route==='/catalog'?rest:request.query);
    const catalog=shop&&route==='/catalog';
    const readAdapter=!method||method==='fields'||method==='review'||method==='adapter';
    const optional=async<T>(path:string,schema:z.ZodType<T>):Promise<T|undefined>=>{try{return schema.parse(await call(session.accessToken,path));}catch(error){checkAccess(error);return undefined;}};
    const overview=route==='/';
    const needsSource=overview||route==='/channels'||route==='/catalog'&&(!shop||readAdapter);
    const needsHistory=needsSource||route==='/imports'||catalog&&(method==='push'||method==='result');
    const [sourceData,status]=await Promise.all([
      needsSource?within(1500,optional('/admin/source',sourceSchema)):undefined,
      needsHistory?within(1500,optional('/admin/imports',statusSchema)):undefined
    ]);
    const source=sourceData??{state:'unavailable',fields:[]};
    const policy=route==='/checkout'?z.discriminatedUnion('state',[z.object({state:z.literal('connected'),policy:CheckoutPolicySchema}),z.object({state:z.literal('not_configured')})]).parse(await call(session.accessToken,'/admin/checkout-policy')):undefined;
    const storePolicies=route==='/policies'?storePoliciesSchema.parse(await call(session.accessToken,'/admin/store-policies')):undefined;
    // Readiness facts other than the saved policy are optional: an unreadable fact renders as a failed check, not a page error.
    const channelPolicy=route==='/channels'?ChannelPolicySchema.parse(await call(session.accessToken,'/admin/channels')):
      overview&&!shop?await within(1500,optional('/admin/channels',ChannelPolicySchema)):undefined;
    const channels=channelPolicy?{policy:channelPolicy,history:route==='/channels'?(await optional('/admin/channels/history',ChannelHistorySchema))?.history:undefined,
      readiness:{catalogActivated:!!status?.catalog?.activated_at,sourceState:source.state,checkoutState:route==='/channels'?(await optional('/admin/checkout-policy',z.object({state:z.enum(['connected','not_configured'])})))?.state:undefined,
        commerceControls:route==='/channels'?(await optional('/admin/commerce-controls',z.object({controls:z.array(z.object({capability:z.enum(['cart','checkout']),writesEnabled:z.boolean()})).max(10)})))?.controls:undefined}}:undefined;
    const sales=overview?await optional('/admin/sales?days='+(query.days??'7'),SalesSchema):undefined;
    const orders=route==='/orders'?ordersSchema.parse(await call(session.accessToken,'/admin/orders?'+new URLSearchParams(Object.entries({days:query.days??'7',channel:query.channel,status:query.status,seller:query.seller}).filter((entry):entry is [string,string]=>Boolean(entry[1]))))):undefined;
    const health=shop&&['/','/catalog','/imports'].includes(route)?await within(1500,optional('/admin/source-health',SourceHealthSchema)):undefined;
    const sync=shop&&route==='/imports'?await within(1500,optional('/admin/sync-runs',SyncRunsSchema)):undefined;
    // On a direct visit, resume unfinished work. Each subsequent screen reads just its own settings.
    let connect:PlatformPageData['connect'],push:PushData|undefined;
    if(catalog){
      const [adapter,help,file,feed,keys,snapshots]=await Promise.all([
        readAdapter?optional('/admin/catalog-source',AdapterSchema):undefined,
        !method||method==='help'?optional('/admin/onboarding-requests',OnboardingList):undefined,
        !method||method==='csv'?fileData(session.accessToken):undefined,
        !method||method==='feed'?feedData(session.accessToken):undefined,
        method==='push'?optional('/admin/ingestion-keys',IngestionKeysSchema):undefined,
        !method||method==='push'?optional('/admin/ingest-snapshots',IngestSnapshotsSchema):undefined
      ]);
      connect={answers:wizard,contact:standing.email??standing.phone??undefined,requests:help?.requests,file:{...file,...(fileError?{error:fileError}:{})},
        feed:feed&&{...feed,...(feedError?{error:feedError}:{})},
        adapter:adapter&&{...adapter,...(adapterError?{error:adapterError}:{}),...(switchError?{switchError}:{})}};
      push={keys:keys?.keys,snapshots:snapshots?.snapshots};
    }
    const steps=shop&&['/','/catalog','/policies'].includes(route)?await within(1500,optional('/admin/readiness',OwnReadinessSchema)).then(readiness=>({readiness,live:readiness?.visibility.state==='live'})):undefined;
    const saved=storePolicies?.state==='connected'&&savedRevision.get(session.id)===storePolicies.policies.revision;
    if(storePolicies)savedRevision.delete(session.id);
    return reply.type('text/html').send(portalPage(route,session,load(session.owner),source,status,[],undefined,policy,channels,sales,undefined,orders,storePolicies,undefined,undefined,{role:'operator',saved,...(route==='/orders'?{cod:await codPage(session.accessToken,route,query as Parameters<typeof codPage>[2])}:{}),...(shop?{shop,health,push,connect,sync,...(steps?{steps}:{})}:{})}));
  });
  const fileData=async(token:string):Promise<FileData>=>{
    let file:FileData['file']|null;
    try{file=CatalogFileSchema.parse(await call(token,'/admin/catalog-file')).file}catch(error){checkAccess(error);return {unavailable:true}}
    return file?withPreview(token,file):{};
  };
  const feedData=async(token:string):Promise<FeedData>=>{
    let data:z.infer<typeof CatalogFeedSchema>;
    try{data=CatalogFeedSchema.parse(await call(token,'/admin/catalog-feed'))}catch(error){checkAccess(error);return {unavailable:true}}
    const {file,...rest}=data;
    return {...rest,...(file?await withPreview(token,file):{})};
  };
  const withPreview=async(token:string,file:NonNullable<FileData['file']>):Promise<FileData>=>{
    if(!file.columns||!['staged','previewed'].includes(file.state))return {file};
    try{return {file,preview:FilePreviewSchema.parse(await call(token,`/admin/catalog-file/${file.id}/preview`))}}
    catch(error){checkAccess(error);return {file,error:error instanceof AppError?error.code:'portal_request_failed'}}
  };
  app.get('/catalog/file/template.csv',async(request,reply)=>{
    if(!clientSession(journal,request,'operator'))return reply.redirect('/signed-out');
    return reply.type('text/csv; charset=utf-8').header('content-disposition','attachment; filename="showmeout-catalog-mau.csv"').send(await readFile(new URL('../../docs/templates/catalog-template.csv',import.meta.url)));
  });
  app.get('/catalog/switch/removals.csv',async(request,reply)=>{
    const session=clientSession(journal,request,'operator');
    if(!session)return reply.redirect('/signed-out');
    const {rows}=FileRowsSchema.parse(await call(session.accessToken,'/admin/catalog-source/removals','GET',undefined,8*1024*1024));
    return reply.type('text/csv; charset=utf-8').header('content-disposition','attachment; filename="showmeout-bi-go.csv"').send(toCsv([[ui().removedIds],...rows.map(id=>[String(id)])]));
  });
  // Asking for a preview changes nothing, so the answer is the page itself.
  const readinessPage=async(request:FastifyRequest,reply:FastifyReply)=>{
    const form=request.method==='POST'?z.strictObject({csrf:z.string(),query:z.string().max(400)}).parse(request.body):undefined;
    const session=form?requireClientSession(journal,request,form.csrf,'operator'):clientSession(journal,request,'operator');
    if(!session)return reply.redirect(hadSession(request)?signInAgain('/readiness'):'/signed-out');
    const standing=await standingOf(session.accessToken);
    if(standing?.role==='super_admin')return reply.redirect('/platform',303);
    const shop=standing?.sellerId;
    if(!shop)return reply.redirect(standing?'/':'/access',303);
    const data:ReadinessData={},code=z.string().regex(/^[a-z_]{1,80}$/).optional(),back=z.looseObject({terms:code,visibility:code,orders:code}).safeParse(request.query).data;
    if(back?.terms)data.termsError=back.terms;
    if(back?.visibility)data.visibilityError=back.visibility;
    if(back?.orders)data.ordersError=back.orders;
    try{const {examples,visibility,orders,...readiness}=OwnReadinessSchema.parse(await call(session.accessToken,'/admin/readiness'));data.readiness=readiness;data.examples=examples;data.visibility=visibility;data.orders=orders}catch(error){checkAccess(error)}
    if(form){
      data.query=form.query;
      try{data.preview=AgentPreviewSchema.parse(await call(session.accessToken,'/admin/agent-preview','POST',{query:form.query},2*1024*1024))}
      catch(error){checkAccess(error);data.error=error instanceof AppError?error.code:'portal_request_failed'}
    }
    return reply.type('text/html').send(portalPage('/readiness',session,{},{state:'connected',fields:[]},undefined,[],undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,{role:'operator',shop,readiness:data,steps:{readiness:data.readiness,live:data.visibility?.state==='live'}}));
  };
  app.get('/readiness',readinessPage);app.post('/readiness',readinessPage);
  app.get('/readiness/issues.csv',async(request,reply)=>{
    const session=clientSession(journal,request,'operator');
    if(!session)return reply.redirect('/signed-out');
    const {rows}=ReadinessIssuesSchema.parse(await call(session.accessToken,'/admin/readiness/issues','GET',undefined,8*1024*1024));
    return reply.type('text/csv; charset=utf-8').header('content-disposition','attachment; filename="showmeout-can-sua.csv"')
      .send(toCsv([messages().readiness.csvHeader,...rows.map(r=>[r.id,r.title,r.score,r.issues.map(code=>messages().readiness.issues[code]).join('; ')])]));
  });
  app.get('/imports/:id/quarantine.csv',async(request,reply)=>{
    const session=clientSession(journal,request,'operator');
    if(!session)return reply.redirect('/signed-out');
    const {id}=z.object({id:z.uuid()}).parse(request.params);
    const fields=fieldNames(),errors=fileErrors();
    const {rows}=RunErrorsSchema.parse(await call(session.accessToken,`/admin/sync-runs/${id}/quarantine`,'GET',undefined,4*1024*1024));
    return reply.type('text/csv; charset=utf-8').header('content-disposition','attachment; filename="showmeout-loi-dong-bo.csv"')
      .send(toCsv([[messages().readiness.csvHeader[0],ui().row,ui().column,ui().error],...rows.map(r=>[r.id,r.row,fields[r.field as FileField]??r.field,errors[r.code]??r.code])]));
  });
  // Complete lists behind the preview, read page by page. A preview made meanwhile would mix two lists, so it stops instead.
  app.get('/catalog/file/:id/:list',async(request,reply)=>{
    const session=clientSession(journal,request,'operator');
    if(!session)return reply.redirect('/signed-out');
    const {id,list}=z.object({id:z.uuid(),list:z.enum(['errors.csv','removals.csv']).transform(name=>name.slice(0,-4))}).parse(request.params);
    // 10,000 rows with an error in every column, or 10,000 of the longest IDs.
    const {rows}=FileRowsSchema.parse(await call(session.accessToken,`/admin/catalog-file/${id}/rows?list=${list}`,'GET',undefined,8*1024*1024));
    const fields=fieldNames(),errors=fileErrors();
    const csv=toCsv(list==='errors'?[[ui().row,ui().column,ui().error],...rows.map(r=>typeof r==='string'?[r]:[r.row,fields[r.field as FileField]??'',errors[r.code]??r.code])]:[[ui().removedIds],...rows.map(r=>[String(r)])]);
    return reply.type('text/csv; charset=utf-8').header('content-disposition',`attachment; filename="showmeout-${list==='errors'?'loi':'bi-go'}.csv"`).send(csv);
  });
  // The session is checked before the body is read. The form token is inside the body.
  app.post('/actions/file-upload',{bodyLimit:fileLimits.bytes+65536,onRequest:async request=>{if(!clientSession(journal,request,'operator'))throw new Error('sign_in_required')}},async(request,reply)=>{
    if(!Buffer.isBuffer(request.body))throw new AppError('invalid_input');
    let form:FormData;
    try{form=await new Response(new Uint8Array(request.body),{headers:{'content-type':request.headers['content-type']!}}).formData()}catch{throw new AppError('invalid_input')}
    const names=['csrf','file','mode','exportedAt','unknown'];
    if([...form.keys()].some(key=>!names.includes(key)||form.getAll(key).length!==1))throw new AppError('invalid_input');
    const text=(name:string)=>{const value=form.get(name);return typeof value==='string'?value:undefined};
    const session=requireClientSession(journal,request,text('csrf'),'operator');
    if(busy.has(session.owner))throw new AppError('action_in_progress',409);
    busy.add(session.owner);
    try{
      const file=form.get('file'),mode=z.enum(['partial','full_snapshot']).parse(text('mode')),unknown=text('unknown')==='on';
      if(!(file instanceof File)||!file.size)throw new AppError('file_required');
      if(file.size>fileLimits.bytes)throw new AppError('file_too_large',413);
      if(unknown&&text('exportedAt'))throw new AppError('export_time_ambiguous');
      const exportedAt=exportTime(text('exportedAt'),unknown);
      if(!exportedAt)throw new AppError('export_time_required');
      let csv:string;
      try{csv=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())}catch{throw new AppError('file_encoding')}
      await call(session.accessToken,'/admin/catalog-file?'+new URLSearchParams({mode,exported_at:exportedAt}),'POST',csv);
      return reply.redirect('/catalog?method=csv',303);
    }finally{busy.delete(session.owner)}
  });
  // Store policy text is longer than other form fields; URL-encoded Vietnamese text takes up to nine bytes per character.
  app.post('/actions/:action',{bodyLimit:131072},async(request,reply)=>{
    const action=z.enum(['preview','approve','import','checkout-policy','channels','store-policies','access-request','access-decide','accept-terms','shop-visibility','shop-orders','cod-accept','cod-ship','cod-reject','cod-reply','seller-state','product-state','review-approve','shop-decide','push-key','push-revoke','push-approve','push-compare','switch-compare','switch-confirm','switch-cancel','push-retry','push-skip','file-columns','file-confirm','file-retry','file-skip','adapter-connect','feed-connect','onboarding-request','onboarding-state']).parse((request.params as {action:string}).action);
    const body=z.record(z.string(),z.string().max(action==='store-policies'?storePolicyLimits.shipping*2:action==='onboarding-request'?2000:action==='adapter-connect'||action==='access-request'?512:action==='feed-connect'?2048:action==='access-decide'||['shop-decide','seller-state','product-state'].includes(action)?300:action.startsWith('cod-')?2000:200)).parse(request.body);
    const session=requireClientSession(journal,request,body.csrf,'operator');
    if(busy.has(session.owner))throw new AppError('action_in_progress',409);
    busy.add(session.owner);
    try{
      const platformAction=action==='review-approve'||action==='seller-state'||action==='product-state'||action==='shop-decide'||action==='onboarding-state';
      // Each role acts only on its own side: shop and product decisions are the super admin's, catalog, checkout, channels and
      // policies the retailer's. Asking for or deciding portal access is open to both, as before.
      const standing=action==='access-request'||action==='access-decide'?undefined:await standingOf(session.accessToken);
      if(!standing&&action!=='access-request'&&action!=='access-decide')throw new AppError('operator_not_bound',403);
      if(standing)verified.set(request,{role:standing.role,shop:standing.sellerId??undefined});
      const shop=standing?.role==='operator'?standing.sellerId:undefined;
      if(action!=='access-request'&&action!=='access-decide'){
        const role=standing?.role;
        if(platformAction&&role!=='super_admin')throw new AppError('super_admin_required',403);
        const orderAction=action.startsWith('cod-');
        if(!platformAction&&!orderAction&&!['accept-terms','shop-visibility','shop-orders','store-policies','preview','approve','import'].includes(action)&&!/^(push|file|onboarding|adapter|feed|switch)-/.test(action)&&shop)throw new AppError('shop_scope_forbidden',403);
        if(!platformAction&&!orderAction&&role==='super_admin')throw new AppError('retailer_action_only',403);
      }
      if(action==='channels'){
        if(Object.keys(body).some(key=>!['csrf','expectedRevision','claude','web_agent','returnTo'].includes(key))||(body.returnTo!==undefined&&body.returnTo!=='/channels')||['claude','web_agent'].some(key=>body[key]!==undefined&&body[key]!=='on'))throw new AppError('invalid_input');
        ChannelPolicySchema.parse(await call(session.accessToken,'/admin/channels','PUT',{expectedRevision:Number(body.expectedRevision),channels:{claude:body.claude==='on',web_agent:body.web_agent==='on'}}));
        return reply.redirect('/channels#channel-settings');
      }
      if(action==='push-key'){
        const {label}=z.object({csrf:z.string(),label:z.string().trim().min(1).max(80)}).strict().parse(body);
        const {key}=z.object({key:z.string()}).parse(await call(session.accessToken,'/admin/ingestion-keys','POST',{label}));
        return reply.type('text/html').send(portalPage('/catalog',session,{},{state:'unavailable',fields:[]},undefined,[],undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,
          {role:'operator',shop:shop??undefined,issuedKey:key}));
      }
      if(action==='adapter-connect'){
        const {origin,token}=z.object({csrf:z.string(),origin:z.string().trim().min(1).max(200),token:z.string().trim().max(512)}).strict().parse(body);
        await call(session.accessToken,'/admin/catalog-source','PUT',{kind:'retailer_rest',origin,...(token?{token}:{})});
        // Fields chosen for another address do not apply to this one, whatever the check says.
        save(session.owner,{});
        const result=z.object({ok:z.boolean(),errorCode:z.string().regex(/^[a-z_]{1,80}$/).optional()}).parse(await call(session.accessToken,'/admin/catalog-source/test','POST',{}));
        return reply.redirect(result.ok?'/catalog?method=fields':`/catalog?adapter=${result.errorCode??'invalid_snapshot'}#adapter`);
      }
      if(action==='switch-compare'||action==='push-compare'){
        const form=z.object({csrf:z.string(),...(action==='push-compare'?{id:z.uuid()}:{mappingId:z.uuid()})}).strict().parse(body) as Record<string,string>;
        const answer=action==='push-compare'?await call(session.accessToken,`/admin/ingest-snapshots/${form.id}/verify`,'POST',{},1024*1024):
          await call(session.accessToken,'/admin/catalog-source/compare','POST',{mappingId:form.mappingId});
        const result=z.object({ok:z.boolean().default(true),errorCode:z.string().regex(/^[a-z_]{1,80}$/).optional()}).parse(answer);
        return reply.redirect(result.ok?'/catalog#switch':`/catalog?switch=${result.errorCode??'invalid_snapshot'}#switch`);
      }
      if(action==='switch-confirm'){
        const form=z.object({csrf:z.string(),sourceId:z.uuid(),previewId:z.uuid(),removals:z.string().regex(/^\d{1,5}$/)}).strict().parse(body);
        await call(session.accessToken,'/admin/catalog-source/confirm','POST',{sourceId:form.sourceId,previewId:form.previewId,acknowledgeRemovals:Number(form.removals)});
        // The columns chosen for the new source are in use now.
        save(session.owner,{});
        return reply.redirect('/catalog?switch=confirmed#switch');
      }
      if(action==='switch-cancel'){
        const {sourceId}=z.object({csrf:z.string(),sourceId:z.uuid()}).strict().parse(body);
        await call(session.accessToken,'/admin/catalog-source/cancel','POST',{sourceId});
        save(session.owner,{});
        return reply.redirect('/catalog');
      }
      if(action==='feed-connect'){
        const {csrf:_,refreshSeconds,authorization,observedColumn,...rest}=z.object({csrf:z.string(),url:z.string().trim().min(1).max(2048),mode:z.enum(['partial','full_snapshot']),observedColumn:z.string().trim().max(200).default(''),
          refreshSeconds:z.string().regex(/^\d{3,5}$/),authorization:z.string().trim().max(512).default('')}).strict().parse(body);
        const saved=z.object({state:z.string()}).parse(await call(session.accessToken,'/admin/catalog-feed','PUT',{...rest,refreshSeconds:Number(refreshSeconds),...(observedColumn?{observedColumn}:{}),...(authorization?{authorization}:{})}));
        if(saved.state!=='draft')return reply.redirect('/catalog?method=feed');
        const result=z.object({ok:z.boolean(),errorCode:z.string().regex(/^[a-z_]{1,80}$/).optional()}).parse(await call(session.accessToken,'/admin/catalog-feed/check','POST',{}));
        return reply.redirect(result.ok?'/catalog?method=feed':`/catalog?feed=${result.errorCode??'invalid_snapshot'}#feed`);
      }
      // The review forms of a feed's first file are the CSV ones, and return to the feed.
      const reviewed=body.back==='feed'&&action.startsWith('file-')?'/catalog?method=feed':'/catalog?method=csv';
      if(reviewed==='/catalog?method=feed')delete body.back;
      if(action==='onboarding-request'){
        const {csrf:_,...input}=z.object({csrf:z.string(),system:z.enum(onboardingSystems),catalogSize:z.enum(catalogSizes),contact:z.string().trim().min(3).max(200),note:z.string().trim().max(1000).default('')}).strict().parse(body);
        await call(session.accessToken,'/admin/onboarding-requests','POST',input);
        return reply.redirect('/catalog?method=help');
      }
      if(action==='onboarding-state'){
        const {csrf:_,...input}=z.object({csrf:z.string(),id:z.uuid(),status:z.enum(onboardingStates)}).strict().parse(body);
        await call(session.accessToken,'/admin/platform/onboarding-requests','PUT',input);
        return reply.redirect('/platform#onboarding-requests');
      }
      if(action==='file-columns'){
        const {csrf:_,id,inStock,outOfStock,...columns}=z.object({csrf:z.string(),id:z.uuid(),inStock:z.string(),outOfStock:z.string(),...Object.fromEntries(fileFields.map(f=>[f,z.string()]))}).strict().parse(body) as Record<string,string>;
        await call(session.accessToken,`/admin/catalog-file/${id}/columns`,'PUT',{columns:Object.fromEntries(Object.entries(columns).filter(([,name])=>name)),inStock,outOfStock});
        return reply.redirect(reviewed);
      }
      if(action==='file-confirm'){
        const form=z.object({csrf:z.string(),id:z.uuid(),previewId:z.uuid(),approve:z.literal('on').optional(),removals:z.string().regex(/^\d{1,5}$/).optional(),attest:z.literal('on').optional()}).strict().parse(body);
        if(form.approve)await call(session.accessToken,`/admin/catalog-file/${form.id}/approve-mapping`,'POST',{});
        await call(session.accessToken,`/admin/catalog-file/${form.id}/confirm`,'POST',{previewId:form.previewId,...(form.removals?{acknowledgeRemovals:Number(form.removals)}:{}),...(form.attest?{attestNewExport:true}:{})});
        return reply.redirect(reviewed);
      }
      if(action==='push-revoke'||action==='push-approve'||/^(push|file)-(retry|skip)$/.test(action)){
        const skip=action.endsWith('-skip');
        const form=z.object({csrf:z.string(),id:z.uuid(),...(skip?{reason:z.string().trim().min(1).max(200),confirm:z.literal('on')}:{})}).strict().parse(body);
        await call(session.accessToken,action==='push-revoke'?`/admin/ingestion-keys/${form.id}/revoke`:`/admin/ingest-snapshots/${form.id}/${action.slice(5)}`,'POST',
          skip?{reason:body.reason!.trim(),confirm:true}:{});
        return reply.redirect(action.startsWith('file-')?reviewed:'/catalog?method=push');
      }
      if(action==='seller-state'){
        const form=z.object({csrf:z.string(),sellerId:z.string().regex(/^[a-z0-9-]{1,40}$/),state:z.enum(['active','suspended','locked']),confirm:z.literal('locked').optional(),reason:z.string().trim().min(1).max(300)}).strict().parse(body);
        if(form.state==='locked'&&!form.confirm){
          const list=PlatformSellersSchema.parse(await call(session.accessToken,'/admin/platform/sellers','GET',undefined,1024*1024));
          const seller=list.sellers.find(row=>row.id===form.sellerId);
          if(!seller||seller.state!=='active')throw new AppError('seller_state_changed',409);
          return reply.type('text/html').send(portalPage('/platform',session,{},{state:'unavailable',fields:[]},undefined,[],
            undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,
            {role:'super_admin',lock:{id:seller.id,name:seller.name,reason:form.reason}}));
        }
        await call(session.accessToken,'/admin/platform/sellers','PUT',{sellerId:form.sellerId,state:form.state,reason:form.reason});
        return reply.redirect('/platform#retailers');
      }
      if(action==='shop-decide'){
        const form=z.object({csrf:z.string(),sellerId:z.string().regex(/^[a-z0-9][a-z0-9-]{2,39}$/),state:z.enum(['active','rejected']),reason:z.string().trim().max(300).optional()}).strict().parse(body);
        if(form.state==='rejected'&&!form.reason)throw new AppError('reason_required',400);
        await call(session.accessToken,'/admin/platform/shops','PUT',{sellerId:form.sellerId,state:form.state,...(form.reason?{reason:form.reason}:{})});
        return reply.redirect('/platform#registrations');
      }
      if(action==='review-approve'){
        const form=z.strictObject({csrf:z.string(),shop:z.string().regex(/^[a-z0-9][a-z0-9-]{2,39}$/),digest:z.string().regex(/^[0-9a-f]{64}$/),seen:z.literal('on')}).parse(body);
        const back=(query:string)=>reply.redirect(`/platform/catalog?review=${form.shop}&${query}#review`,303);
        try{return back('approved='+z.object({approved:z.int()}).parse(await call(session.accessToken,'/admin/platform/review','POST',{shop:form.shop,digest:form.digest})).approved)}
        catch(error){if(error instanceof AppError&&error.status===409)return back('error='+error.code);throw error}
      }
      if(action==='product-state'){
        const form=z.object({csrf:z.string(),productId:z.string().trim().min(1).max(120),state:z.enum(['visible','hidden','removed']),reason:z.string().trim().min(1).max(300)}).strict().parse(body);
        await call(session.accessToken,'/admin/platform/products','PUT',{productId:form.productId,state:form.state,reason:form.reason});
        return reply.redirect('/platform/catalog#products');
      }
      if(action==='access-request'&&body.joinShop!==undefined){
        const {csrf:_,...values}=body,form=z.strictObject({joinShop:ShopCodeSchema,contactName:z.string().trim().min(2).max(100),email:z.string().trim().email().max(254)}).safeParse(values);
        if(!form.success)return returnedForm(reply,session,{values,error:'invalid_input',joining:true});
        try{await call(session.accessToken,'/admin/access/request','POST',form.data)}
        catch(error){if(error instanceof AppError&&error.status===401)throw error;return returnedForm(reply,session,{values,error:error instanceof AppError?error.code:'portal_request_failed',joining:true})}
        return reply.redirect('/access');
      }
      if(action==='access-request'){
        // An empty optional field was not filled in. A field this form does not have is a broken request.
        const {csrf:_,...values}=body;
        if(Object.keys(values).some(name=>!(registrationFields as string[]).includes(name)))throw new AppError('invalid_input',400);
        const form=RegistrationFormSchema.safeParse(Object.fromEntries(Object.entries(values).filter(([,value])=>value.trim())));
        if(!form.success)return returnedForm(reply,session,{values,error:'invalid_input',problems:[...new Set(form.error.issues.map(issue=>String(issue.path[0])))]});
        try{await call(session.accessToken,'/admin/access/request','POST',{...form.data,acceptTerms:true})}
        catch(error){
          if(error instanceof AppError&&error.status===401)throw error;
          const code=error instanceof AppError?error.code:'portal_request_failed';
          return returnedForm(reply,session,{values,error:code,...(code==='shop_code_taken'?{problems:['shopCode']}:{})});
        }
        return reply.redirect('/access');
      }
      if(action==='accept-terms'){
        const form=z.strictObject({csrf:z.string(),version:z.string().max(40),acceptTerms:z.literal('on')}).parse(body);
        try{await call(session.accessToken,'/admin/shop-terms','POST',{version:form.version})}
        catch(error){if(error instanceof AppError&&['shop_owner_required','terms_changed'].includes(error.code))return reply.redirect('/readiness?terms='+error.code+'#blockers',303);throw error}
        return reply.redirect('/readiness#blockers',303);
      }
      if(action==='shop-visibility'){
        const form=z.discriminatedUnion('state',[z.strictObject({csrf:z.string(),state:z.literal('live'),products:z.coerce.number().int().min(0).max(10000),seen:z.literal('on')}),
          z.strictObject({csrf:z.string(),state:z.literal('paused')})]).parse(body);
        try{await call(session.accessToken,'/admin/shop-visibility','POST',form.state==='live'?{state:'live',products:form.products}:{state:'paused'})}
        catch(error){if(error instanceof AppError&&error.status===409)return reply.redirect('/readiness?visibility='+error.code+'#visibility',303);throw error}
        return reply.redirect('/readiness#visibility',303);
      }
      if(action.startsWith('cod-')){
        const step=action.slice(4) as NonNullable<CodPageData['done']>,at=standing?.role==='super_admin'?'/platform/orders':'/orders';
        const {csrf:_,id,revision,shippingFee,...text}=body;
        const change=ShopActionSchema.safeParse({action:step,...text,...(revision===undefined?{}:{revision:Number(revision)}),...(shippingFee===undefined?{}:{shippingFee:shippingFee.trim()?Number(shippingFee):NaN})});
        const failed=(code:string)=>reply.redirect(at+'?cod_error='+code+'#cod-orders',303);
        if(!change.success)return failed('invalid_input');
        try{await call(session.accessToken,'/admin/cod-orders/'+z.uuid().parse(id),'POST',change.data)}
        catch(error){if(error instanceof AppError&&[404,409].includes(error.status))return failed(error.code);throw error}
        return reply.redirect(at+'?cod_done='+step+'#cod-orders',303);
      }
      if(action==='shop-orders'){
        const form=z.discriminatedUnion('mode',[z.strictObject({csrf:z.string(),mode:z.literal('website'),website:z.string()}),z.strictObject({csrf:z.string(),mode:z.literal('showmeout')})]).parse(body);
        const website=form.mode==='website'?WebsiteSchema.safeParse(form.website):undefined;
        if(website&&!website.success)return reply.redirect('/readiness?orders=website_invalid#orders',303);
        try{await call(session.accessToken,'/admin/shop-orders','POST',{mode:form.mode,...(website?{website:website.data}:{})})}
        catch(error){if(error instanceof AppError&&error.status===409)return reply.redirect('/readiness?orders='+error.code+'#orders',303);throw error}
        return reply.redirect('/readiness#orders',303);
      }
      if(action==='access-decide'){
        const form=z.object({csrf:z.string(),subject:z.string().min(1).max(200),state:z.enum(['approved','revoked','rejected']),reason:z.string().trim().max(300).optional()}).strict().parse(body);
        if(form.state==='rejected'&&!form.reason)throw new AppError('reason_required',400);
        await call(session.accessToken,'/admin/operators','PUT',{subject:form.subject,state:form.state,...(form.reason?{reason:form.reason}:{})});
        return reply.redirect('/access#waiting');
      }
      if(action==='store-policies'){
        const rows=Array.from({length:storePolicyLimits.faq},(_,index)=>index);
        if(Object.keys(body).some(key=>!['csrf','expectedRevision','shipping','returns','contact',...rows.flatMap(index=>['question'+index,'answer'+index])].includes(key)))throw new AppError('invalid_input',400);
        const revision=StorePoliciesSchema.shape.revision.parse(Number(body.expectedRevision));
        const draft={revision,shipping:body.shipping??'',returns:body.returns??'',contact:body.contact??'',
          faq:rows.map(index=>({question:body['question'+index]??'',answer:body['answer'+index]??''}))};
        const used=rows.filter(i=>draft.faq[i]!.question.trim()||draft.faq[i]!.answer.trim());
        const {revision:expectedRevision,...fields}=draft;
        const parsed=StorePoliciesWriteSchema.safeParse({...fields,expectedRevision,faq:used.map(i=>draft.faq[i])});
        const recover=(status:number,code:string,issues:string[]=[])=>reply.code(status).type('text/html').send(
          portalPage('/policies',session,{},{state:'unavailable',fields:[]},undefined,[],code,undefined,undefined,undefined,undefined,undefined,
            {state:'connected',policies:draft},undefined,undefined,{role:'operator',shop:shop??undefined,policyFailure:{status,issues}}));
        if(!parsed.success)return recover(400,'invalid_input',parsed.error.issues.map(({path})=>
          path[0]==='faq'?String(path[2])+used[Number(path[1])]:String(path[0])));
        try{
          const result=storePoliciesSchema.safeParse(await call(session.accessToken,'/admin/store-policies','PUT',parsed.data));
          if(!result.success||result.data.state!=='connected')return recover(502,'invalid_response');
          const saved=result.data.policies.revision;
          savedRevision.set(session.id,saved);
          setTimeout(()=>{if(savedRevision.get(session.id)===saved)savedRevision.delete(session.id)},60000).unref();
        }catch(error){
          checkAccess(error);
          return error instanceof AppError?recover(error.status,error.code):recover(502,'portal_request_failed');
        }
        return reply.redirect('/policies#store-policies');
      }
      if(action==='checkout-policy'){
        if(Object.keys(body).some(key=>!['csrf','expectedRevision','mode',...recipientFields].includes(key)))throw new AppError('invalid_input',400);
        const policy=CheckoutPolicyWriteSchema.parse({expectedRevision:Number(body.expectedRevision),mode:body.mode,fields:Object.fromEntries(recipientFields.map(field=>[field,body[field]]))});
        z.object({state:z.literal('connected'),policy:CheckoutPolicySchema}).parse(await call(session.accessToken,'/admin/checkout-policy','PUT',policy));
        return reply.redirect('/checkout#checkout-settings');
      }
      const state=load(session.owner);
      if(action==='preview'){
        const keys=['productId','variantId','title','price','currency','availability','url','imageUrl','sourceRevision'],optional=['productTitle','category','size','color','rating','reviewCount','ratingUpdatedAt'];
        if(Object.keys(body).some(key=>!['csrf','inStock','outOfStock',...keys,...optional].includes(key)))throw new AppError('invalid_input',400);
        const mapping=MappingSchema.parse({version:2,fields:Object.fromEntries([...keys,...optional.filter(key=>body[key])].map(key=>[key,body[key]])),availabilityValues:{inStock:body.inStock,outOfStock:body.outOfStock}});
        save(session.owner,{mapping});
        const result=previewSchema.parse(await call(session.accessToken,'/admin/source/preview','POST',{mapping}));
        save(session.owner,{mapping,preview:result});
        return reply.redirect(shop?'/catalog?method=review':'/catalog#preview');
      }else{
        z.object({csrf:z.string()}).strict().parse(body);
        if(!state.mapping||!state.preview)throw new AppError('preview_required',409);
        if(action==='approve'){
          if(state.preview.total>0&&!state.preview.rows.some(row=>row.item))throw new AppError('valid_preview_required',409);
          const approved=z.object({id:z.string().uuid()}).parse(await call(session.accessToken,'/admin/mappings','POST',state.mapping));
          save(session.owner,{...state,approvedId:approved.id,jobId:undefined});
          return reply.redirect(shop?'/catalog?method=review':'/catalog#approval');
        }else{
          if(!state.approvedId)throw new AppError('approval_required',409);
          const approved=z.object({id:z.string().uuid(),definition:MappingSchema}).parse(await call(session.accessToken,'/admin/mappings/'+state.approvedId));
          if(approved.id!==state.approvedId||JSON.stringify(approved.definition)!==JSON.stringify(state.mapping))throw new AppError('mapping_not_found',404);
          const job=z.object({id:z.string().uuid()}).parse(await call(session.accessToken,'/admin/imports','POST',{mappingId:state.approvedId}));
          save(session.owner,{...state,jobId:job.id});
          return reply.redirect(shop?'/catalog?method=review':'/catalog#import');
        }
      }
    }finally{busy.delete(session.owner);}
  });
  app.setErrorHandler(async(error,request,reply)=>{
    const message=error instanceof Error?error.message:'';
    const code=error instanceof AppError?error.code:error instanceof ZodError?'invalid_input':message==='csrf_denied'?'csrf_denied':message==='sign_in_required'?'sign_in_required':'portal_request_failed';
    const status=error instanceof AppError?error.status:code==='csrf_denied'?403:code==='sign_in_required'?401:code==='invalid_input'?400:502;
    // Someone who signed in but has not been approved is not an error: send them to the page that explains it and lets them ask.
    if(code==='operator_not_bound'&&!/^\/(access|actions\/access-)/.test(request.url))return reply.redirect('/access',request.method==='GET'?302:303);
    const current=clientSession(journal,request,'operator');
    // The session ended before this request: sign in again and come back to this page or step (not for /logout, already done).
    if(!current&&code==='sign_in_required'&&request.url!=='/logout')return reply.redirect(signInAgain(returnFor(request.url)),303);
    // The middleware no longer accepts this session's token: drop it and sign in again. A session that only just began goes to the
    // error page instead, so a token the middleware never accepts cannot send the operator round the sign-in page for ever.
    if(current&&status===401&&Date.now()-(current.created??0)>60000){
      journal.db.prepare('DELETE FROM sessions WHERE id=?').run(current.id);
      return reply.header('set-cookie','__Host-smo_operator=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0').redirect(signInAgain(returnFor(request.url)),303);
    }
    // A registration or a decision that could not be saved goes back to its own form on the access page, with the reason.
    const accessForm=/^\/actions\/access-(request|decide)$/.exec(request.url.split('?')[0]!)?.[1];
    if(current&&accessForm&&code!=='csrf_denied')return reply.redirect('/access?error='+encodeURIComponent(code)+(accessForm==='request'?'#register':'#waiting'),303);
    if(current&&request.url.split('?')[0]==='/actions/shop-decide'&&code!=='csrf_denied'&&code!=='super_admin_required')return reply.redirect('/platform?error='+encodeURIComponent(code)+'#registrations',303);
    // The CSV forms keep their own place on the page, with the reason above them.
    const formAction=/^\/actions\/(file-[a-z]+|adapter-connect|feed-connect|switch-[a-z]+|push-compare)$/.exec(request.url.split('?')[0]!)?.[1];
    if(current&&formAction&&!['csrf_denied','retailer_action_only','shop_scope_forbidden'].includes(code)){
      const reason=(error as {statusCode?:number}).statusCode===413?'file_too_large':code;
      return reply.redirect(/^switch-|^push-compare$/.test(formAction)?`/catalog?switch=${encodeURIComponent(reason)}#switch`:formAction==='adapter-connect'?`/catalog?adapter=${encodeURIComponent(reason)}#adapter`:
        formAction==='feed-connect'||(request.body as {back?:unknown}|undefined)?.back==='feed'?`/catalog?feed=${encodeURIComponent(reason)}#feed`:'/catalog?error='+encodeURIComponent(reason)+'#catalog-file',303);
    }
    // A super admin who sends a retailer form is sent to the platform, never shown the shop's catalog connection page.
    if(current&&code==='retailer_action_only')return reply.redirect('/platform',303);
    // Without a session (signed out, or a sign-out whose session already expired) nothing of the workspace is shown.
    if(!current)return reply.code(code==='sign_in_required'||request.url==='/logout'?200:status).type('text/html').send(portalPage('/signed-out',undefined,{},{state:'unavailable',fields:[]}));
    const failedAction=/^\/actions\/(preview|approve|import)$/.exec(request.url)?.[1] as 'preview'|'approve'|'import'|undefined;
    const session=failedAction?current:undefined;
    if(failedAction&&session&&status!==401&&status!==403&&verified.has(request)){
      // Re-render the whole Catalog connection page so form, preview and status stay in place and the alert sits at the failed section.
      const attempt=async<T>(route:string,schema:z.ZodType<T>):Promise<T|undefined>=>{try{return schema.parse(await call(session.accessToken,route));}catch(error){checkAccess(error);return undefined;}};
      const source=await attempt('/admin/source',sourceSchema)??{state:'unavailable',fields:[]};
      const imports=await attempt('/admin/imports',statusSchema);
      const shop=verified.get(request)?.shop;
      const adapter=shop?await attempt('/admin/catalog-source',AdapterSchema):undefined;
      const connect:PlatformPageData['connect']=shop?{answers:{method:failedAction==='preview'?'fields':'review'},file:{},adapter}:undefined;
      return reply.code(status).type('text/html').send(portalPage('/catalog',session,load(session.owner),source,imports,[],code,undefined,undefined,undefined,failedAction,undefined,undefined,undefined,undefined,{shop,connect}));
    }
    const scope=status===401||status===403?undefined:verified.get(request);
    reply.code(status).type('text/html').send(portalPage('/error',current,{},{state:'unavailable',fields:[]},undefined,[],code,
      undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,
      {...scope,recovery:{back:returnFor(request.url),status,write:request.method==='POST'}}));
  });
  return app;
}
