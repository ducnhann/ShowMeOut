import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import {z} from 'zod';
import {adjusted,CaseActionSchema,CaseFileSchema,CasePageSchema,CodOrderSchema,CodStageSchema,NoticeListSchema,ShopActionSchema,shopReasons} from '../../packages/contracts/cod-orders.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {fieldNotesScript} from '../../packages/contracts/field-notes.ts';
import {placePickerScript,wardsOf} from '../../packages/contracts/place-picker.ts';
import {DraftSchema,policyTopics,ShopCheckoutViewSchema,type Draft,type ShopCheckoutView} from '../../packages/contracts/shop-checkout.ts';
import {WebsiteSchema} from '../../packages/contracts/shop-profile.ts';
import {provinceOf,wardOf} from '../../packages/contracts/vn-places.ts';
import type {Access} from '../api/operators.ts';
import {CaseAnswerSchema} from '../api/cod-orders.ts';
import {OwnReadinessSchema} from '../api/readiness.ts';
import {LinkTriesSchema,ShopWebsiteSchema} from '../api/shop-website.ts';
import type {ClientSession} from '../demo-client/auth.ts';
import {CodPageSchema,linesOf,link,tableFields,toQuery,type CodPageData,type TableQuery} from './cod-orders-view.ts';
import {caseFields,type CaseTableQuery,type ComplaintsData} from './complaints-view.ts';
import {messages} from './i18n/preferences.ts';
import {sellingView,type SellingData} from './selling-view.ts';
import {complaintsView,noticesView} from './complaints-view.ts';
import {portalPage,type PlatformPageData} from './view.ts';

// The pages where a shop sets up how it sells and handles its orders, and where ShowMeOut looks after complaints (ADR 0016).
const channelSchema=z.enum(['claude','web_agent','unknown']),isoSchema=z.string().datetime();
const ordersSchema=z.object({synthetic:z.literal(true),days:z.union([z.literal(7),z.literal(30),z.literal(90)]),channel:channelSchema.nullable(),status:z.enum(['placed','canceled']).nullable(),seller:z.string().max(64).nullable(),sellers:z.array(z.object({id:z.string().max(64),name:z.string().max(120)}).strict()).max(50),from:isoSchema,to:isoSchema,
  orders:z.array(z.object({order_id:z.string().uuid(),status:z.enum(['placed','canceled']),stage:CodStageSchema.nullable(),amount:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),currency:z.literal('VND'),placed_at:isoSchema,channel:channelSchema,seller_id:z.string().max(64).nullable(),seller_name:z.string().max(120).nullable()}).strict()).max(100),truncated:z.boolean(),
  uncertain:z.array(z.object({id:z.string().uuid(),state:z.enum(['executing','unknown_outcome']),channel:channelSchema,dispatched_at:isoSchema}).strict()).max(100),uncertainTruncated:z.boolean(),
  failedCheckouts:z.array(z.object({error:z.string().regex(/^[a-z][a-z0-9_]{0,119}$/),channel:channelSchema,count:z.number().int().positive(),last_at:isoSchema}).strict()).max(50).default([])}).strict();
export type Orders=z.infer<typeof ordersSchema>;

export type Who={session:ClientSession;standing:Access;shop?:string};
export type PortalTools={call:(token:string,route:string,method?:'GET'|'POST'|'PUT',body?:unknown,maxBytes?:number)=>Promise<unknown>;checkAccess:(error:unknown)=>void;contentPolicy:string;
  // Someone signed in with an approved role. Otherwise the answer has already been sent to them.
  enter:(request:FastifyRequest,reply:FastifyReply)=>Promise<Who|undefined>;
  // One form at a time, sent from this Portal by someone with an approved role.
  act:<T>(request:FastifyRequest,csrf:string|undefined,run:(who:Who)=>Promise<T>)=>Promise<T>;unread:(token:string)=>Promise<number|undefined>};
const word=z.string().regex(/^[a-z_]{1,80}$/),short=z.string().max(100),big=2*1024*1024;
const tableShape={tab:short,q:short,from:short,to:short,via:short,sort:short,page:short};
const caseShape={q:short,seller:short,reason:short,state:short,overdue:short,from:short,to:short,page:short};
// Reads the list that a form came from. Anything else in it is dropped.
const listed=<T extends string>(text:string|undefined,fields:readonly T[])=>{const search=new URLSearchParams(text??'');return Object.fromEntries(fields.map(name=>[name,search.get(name)??'']).filter(([,value])=>value)) as Partial<Record<T,string>>};
// A refusal that the form can show. Anything else is an error page.
const refusal=(error:unknown)=>{if(error instanceof AppError&&[400,404,409].includes(error.status))return error;throw error};

export function registerCommercePages(app:FastifyInstance,{call,checkAccess,contentPolicy,enter,act,unread}:PortalTools){
  const optional=async<T>(token:string,route:string,schema:z.ZodType<T>):Promise<T|undefined>=>{try{return schema.parse(await call(token,route,'GET',undefined,big))}catch(error){checkAccess(error);return undefined}};
  const show=async(reply:FastifyReply,who:Who,route:string,platform:PlatformPageData,orders?:Orders,policy=contentPolicy+"; img-src 'self'")=>reply.type('text/html').header('content-security-policy',policy).send(portalPage(route,who.session,{},{state:'connected',fields:[]},undefined,[],undefined,undefined,undefined,undefined,undefined,orders,undefined,undefined,undefined,
    {role:who.standing.role,...(who.shop?{shop:who.shop}:{}),unread:await unread(who.session.accessToken),...platform}));
  const boss=(who:Who)=>who.standing.role==='super_admin';

  // Orders: the table, with the chosen order in a drawer over it, and the report of ShowMeOut's channels below.
  const pageOf=(who:Who)=>boss(who)?'/platform/orders':'/orders';
  async function ordersPage(reply:FastifyReply,who:Who,query:TableQuery,report:Record<string,string|undefined>={},id?:string,more:Partial<CodPageData>={}){
    const {accessToken}=who.session,path=pageOf(who);
    const search=(values:Record<string,string|undefined>)=>new URLSearchParams(Object.entries(values).filter((entry):entry is [string,string]=>!!entry[1]));
    const [page,found,orders]=await Promise.all([optional(accessToken,'/admin/cod-orders?'+search(toQuery(query)),CodPageSchema),
      id?call(accessToken,'/admin/cod-orders/'+id,'GET',undefined,big).then(body=>CodOrderSchema.parse(body)).catch(error=>{checkAccess(error);return null}):undefined,
      optional(accessToken,'/admin/orders?'+search({days:'7',...report}),ordersSchema)]);
    return show(reply,who,path,{cod:{path,query,page,...(found?{order:found}:found===null?{missing:true}:{}),...more}},orders);
  }
  for(const route of ['/orders','/platform/orders'] as const)app.get(route,async(request,reply)=>{
    const who=await enter(request,reply);
    if(!who)return reply;
    if(pageOf(who)!==route)return reply.redirect(boss(who)?'/platform':'/');
    const {order,act:move,done,error,days,channel,status,seller,...table}=z.object({...z.object({...tableShape,act:word,done:word,error:word}).partial().shape,order:z.uuid().optional(),days:z.enum(['7','30','90']).optional(),channel:z.enum(['','claude','web_agent','unknown']).optional(),status:z.enum(['','placed','canceled']).optional(),seller:z.string().regex(/^(|unknown|[a-z0-9][a-z0-9_-]{0,63})$/).optional()}).strict().parse(request.query);
    return ordersPage(reply,who,listed(new URLSearchParams(table as Record<string,string>).toString(),tableFields),{days,channel,status,seller},order,{act:move,done,error});
  });
  const textOf=(value:string|undefined)=>value?.trim()?{text:value.trim()}:{};
  app.post('/actions/cod-order',{bodyLimit:131072},async(request,reply)=>{
    const body=z.record(z.string(),z.string().max(2000)).parse(request.body);
    return act(request,body.csrf,async who=>{
      const {csrf:_,back,id:rawId,revision,act:move='',step,...typed}=body,id=z.uuid().parse(rawId),query=listed(back,tableFields),token=who.session.accessToken;
      const again=(error?:string,status=409,more:Partial<CodPageData>={})=>{reply.code(status);return ordersPage(reply,who,query,{},id,{act:move,typed,error,...more})};
      const needs=move in shopReasons?shopReasons[move as keyof typeof shopReasons] as readonly string[]:undefined;
      if(step==='edit')return again(undefined,200);
      if(needs&&!needs.includes(typed.reason??''))return again('reason_required',400);
      if(needs&&typed.reason==='other'&&(typed.text?.trim().length??0)<3)return again('reason_text_required',400);
      const reason=needs?{reason:{code:typed.reason,...textOf(typed.text)}}:{};
      let lines;
      if(move==='adjust'){
        const order=CodOrderSchema.parse(await call(token,'/admin/cod-orders/'+id,'GET',undefined,big));
        if(order.revision!==Number(revision)||order.stage!=='requested')return again('order_changed');
        lines=linesOf(order,typed);
        if(lines.some(line=>Number.isNaN(line.quantity)||line.quantity>20))return again('adjust_only_lower',400);
        const change=adjusted(order,lines);
        if('error' in change)return again('adjust_'+change.error,400);
        if(step!=='send')return again(undefined,200,{reviewed:true});
      }
      const action=ShopActionSchema.safeParse({action:move,revision:Number(revision),...reason,...(lines?{lines}:{}),...(typed.message?.trim()?{message:typed.message}:{})});
      if(!action.success)return again('invalid_input',400);
      try{await call(token,'/admin/cod-orders/'+id,'POST',action.data,big)}catch(error){return again(refusal(error).code)}
      return reply.redirect(link(pageOf(who),query,{order:id,done:move}),303);
    });
  });

  // Complaints. A shop answers in the drawer of its order; ShowMeOut has a page of its own.
  async function complaintsPage(reply:FastifyReply,who:Who,query:CaseTableQuery,id?:string,more:Partial<ComplaintsData>={}){
    const {accessToken}=who.session,file=id?await optional(accessToken,'/admin/complaints/'+id,CaseFileSchema):undefined;
    const list=file?undefined:await optional(accessToken,'/admin/complaints?'+new URLSearchParams(query as Record<string,string>),CasePageSchema);
    const data:ComplaintsData={query,list,file,missing:!!id&&!file,...more};
    return show(reply,who,'/platform/complaints',{page:{title:messages().cases.title,html:complaintsView(data,csrfOf(who))}});
  }
  app.get('/platform/complaints',async(request,reply)=>{
    const who=await enter(request,reply);
    if(!who)return reply;
    if(!boss(who))return reply.redirect('/');
    const {case:id,done,warn,error,...query}=z.strictObject({...z.object({...caseShape,done:word,error:word,warn:z.literal('1')}).partial().shape,case:z.uuid().optional()}).parse(request.query);
    return complaintsPage(reply,who,listed(new URLSearchParams(query as Record<string,string>).toString(),caseFields),id,{done,warn:!!warn,error});
  });
  app.post('/actions/case',{bodyLimit:131072},async(request,reply)=>{
    const body=z.record(z.string(),z.string().max(4000)).parse(request.body);
    return act(request,body.csrf,async who=>{
      const {csrf:_,back,order,caseId:rawId,revision,seen,...typed}=body,id=z.uuid().parse(rawId),admin=boss(who),token=who.session.accessToken;
      const shopOrder=admin?undefined:z.uuid().parse(order);
      const again=(error:string,status=409)=>{reply.code(status);return admin?complaintsPage(reply,who,listed(back,caseFields),id,{typed,error}):ordersPage(reply,who,listed(back,tableFields),{},shopOrder,{typed:{...typed,caseId:id},error})};
      if(typed.action==='reply'&&typed.kind==='offer'&&!typed.offer)return again('offer_required',400);
      const products=Object.entries(typed).filter(([name])=>/^product\d+$/.test(name)).map(([,value])=>value);
      const fields=Object.fromEntries(Object.entries(typed).filter(([name,value])=>!/^product\d+$/.test(name)&&value.trim()&&!(name==='offer'&&typed.kind!=='offer')));
      const action=CaseActionSchema.safeParse({...fields,revision:Number(revision)});
      if(!action.success||action.data.action==='decide'&&seen!=='on')return again('invalid_input',400);
      let answer:z.infer<typeof CaseAnswerSchema>;
      try{answer=CaseAnswerSchema.parse(await call(token,'/admin/complaints/'+id,'POST',{...action.data,...(action.data.action==='decide'&&action.data.sanction==='hide_product'?{products}:{})},big))}catch(error){return again(refusal(error).code)}
      return reply.redirect(admin?'/platform/complaints?'+new URLSearchParams({...listed(back,caseFields) as Record<string,string>,case:id,done:action.data.action,...(answer.sanctionFailed?{warn:'1'}:{})}):link('/orders',listed(back,tableFields),{order:shopOrder!,done:action.data.action})+'#case-'+id,303);
    });
  });
  const picture=(reply:FastifyReply,body:unknown)=>{
    const {image}=z.strictObject({image:z.base64()}).parse(body);
    return reply.type('image/webp').header('content-security-policy',"default-src 'none'; sandbox").send(Buffer.from(image,'base64'));
  };
  app.get('/case-photos/:id',async(request,reply)=>{
    const who=await enter(request,reply);
    if(!who)return reply;
    const {id}=z.object({id:z.uuid()}).parse(request.params);
    return picture(reply,await call(who.session.accessToken,'/admin/case-photos/'+id,'GET',undefined,8*1024*1024));
  });

  app.get('/notices',async(request,reply)=>{
    const who=await enter(request,reply);
    if(!who)return reply;
    const list=await optional(who.session.accessToken,'/admin/notices',NoticeListSchema);
    return show(reply,who,'/notices',{unread:list?.unread,page:{title:messages().notices.title,html:noticesView({list,admin:boss(who)},csrfOf(who))}});
  });
  app.post('/actions/notices-read',async(request,reply)=>{
    const {csrf}=z.strictObject({csrf:z.string()}).parse(request.body);
    return act(request,csrf,async who=>{await call(who.session.accessToken,'/admin/notices/read','POST',{},big);return reply.redirect('/notices',303)});
  });

  // How the shop sells.
  app.get('/assets/fields.js',async(_request,reply)=>reply.type('text/javascript').header('cache-control','public, max-age=300').send(fieldNotesScript));
  app.get('/assets/places.js',async(_request,reply)=>reply.type('text/javascript').header('cache-control','public, max-age=300').send(placePickerScript+filterScript));
  app.get('/assets/places/:province',async(request,reply)=>{
    const {province}=z.object({province:z.string()}).parse(request.params);
    if(!provinceOf(province))throw new AppError('not_found',404);
    return reply.header('cache-control','public, max-age=3600').send({wards:wardsOf(province)});
  });
  const settingsOf=async(token:string)=>ShopCheckoutViewSchema.parse(await call(token,'/admin/shop-checkout','GET',undefined,big));
  async function sellingPage(reply:FastifyReply,who:Who,query:SellingData['query'],more:Partial<SellingData>={},fresh?:ShopCheckoutView){
    const token=who.session.accessToken;
    let notConfigured=false;
    const [site,settings]=await Promise.all([optional(token,'/admin/shop-website?'+new URLSearchParams(Object.entries({q:query.q,broken:query.broken,page:query.page}).filter((entry):entry is [string,string]=>!!entry[1])),ShopWebsiteSchema),
      fresh??settingsOf(token).catch(error=>{checkAccess(error);notConfigured=error instanceof AppError&&error.code==='cod_orders_not_configured';return undefined})]);
    // Read after the settings: the step is done as soon as they are.
    const readiness=await optional(token,'/admin/readiness',OwnReadinessSchema);
    return show(reply,who,'/selling',{steps:{readiness,live:readiness?.visibility.state==='live',selling:readiness?.orders.ready},page:{title:messages().selling.title,html:sellingView({mode:site?.mode??'showmeout',website:site,settings,notConfigured,query,...more},csrfOf(who))}},undefined,contentPolicy+"; img-src 'self'; connect-src 'self'");
  }
  // What a finished step says when the page comes back.
  const saved=():Record<string,string>=>{const s=messages().selling;return {email:s.email.done,activate:s.activate.done,paused:s.activate.paused,resumed:s.activate.resumed,'website-address':s.website.saved,'website-verify':s.website.verifiedNow,'website-use':s.website.used}};
  app.get('/selling',async(request,reply)=>{
    const who=await enter(request,reply);
    if(!who)return reply;
    if(!who.shop)return reply.redirect(boss(who)?'/platform':'/');
    const {done,...query}=z.strictObject({view:z.enum(['showmeout','website']),zone:z.string().regex(/^(new|\d{1,2})$/),in:z.string().max(5),list:z.literal('wards'),q:short,broken:z.string().max(1),page:z.string().regex(/^\d{0,4}$/),try_province:z.string().max(5),try_ward:z.string().max(5),goods:z.string().max(12),
      done:z.string().regex(/^[a-z-]{1,30}$/)}).partial().parse(request.query);
    const texts=saved(),step=done==='paused'||done==='resumed'?'activate':done;
    return sellingPage(reply,who,query,done?{step,done:Object.hasOwn(texts,done)?texts[done]:messages().selling.saved}:{});
  });
  app.get('/selling/logo',async(request,reply)=>{
    const who=await enter(request,reply);
    return who?picture(reply,await call(who.session.accessToken,'/admin/shop-logo','GET',undefined,big)):reply;
  });
  const back=(reply:FastifyReply,step:string,view='showmeout',done=step)=>reply.redirect(`/selling?view=${view}&done=${done}#${step}`,303);
  // Picks the ticked boxes out of a form: w12345 and p01.
  const ticked=(body:Record<string,string>,letter:string)=>Object.keys(body).filter(name=>name[0]===letter&&/^.\d{2,5}$/.test(name)).map(name=>name.slice(1));
  const sellingForms=['profile','origin','coverage','wards','fee','zone','zone-remove','policies'] as const;
  for(const form of sellingForms)app.post('/actions/selling-'+form,{bodyLimit:131072},async(request,reply)=>{
    const body=z.record(z.string(),z.string().max(1000)).parse(request.body);
    return act(request,body.csrf,async who=>{
      if(!who.shop)throw new AppError('shop_required',403);
      const {csrf:_,revision,...typed}=body,token=who.session.accessToken,now=await settingsOf(token),shipping=now.draft.shipping??{},zones=[...shipping.zones??[]];
      const step={wards:'coverage',zone:'zones','zone-remove':'zones'}[form as 'wards']??form;
      const again=(error:string,status=400)=>{reply.code(status);return sellingPage(reply,who,{view:'showmeout',...(form==='zone'?{zone:typed.zone,in:typed.in}:{})},{step,typed,error})};
      const amount=(text:string|undefined)=>text?.trim()&&/^\d{1,8}$/.test(text.trim())&&Number(text)<=10_000_000?Number(text):undefined;
      const filled=(names:readonly string[])=>Object.fromEntries(names.map(name=>[name,typed[name]?.trim()??'']));
      let draft:Record<string,unknown>;
      if(form==='profile')draft={profile:filled(['description','address','phone','email','support'])};
      else if(form==='policies')draft={policies:filled(policyTopics)};
      else if(form==='origin'){
        const {province='',ward='',street=''}=typed,known=wardOf(ward)?.province.code===province;
        draft={cod:typed.cod==='on',shipping:{...shipping,origin:{...(provinceOf(province)?{province}:{}),...(known?{ward}:{}),street:street.trim()}}};
      }else if(form==='coverage'){
        const was=shipping.coverage?.kind==='list'?shipping.coverage:undefined,kind=typed.kind;
        draft={shipping:{...shipping,coverage:kind==='list'?{kind,provinces:ticked(typed,'p'),wards:was?.wards??[]}:{kind}}};
      }else if(form==='wards'){
        const was=shipping.coverage;
        if(was?.kind!=='list')return again('shop_checkout_conflict',409);
        draft={shipping:{...shipping,coverage:{...was,wards:[...was.wards.filter(code=>wardOf(code)?.province.code!==typed.in),...ticked(typed,'w')]}}};
      }else if(form==='fee'){
        const blank=(name:string)=>!typed[name]?.trim(),same=amount(typed.same),other=amount(typed.other),flat=amount(typed.amount),free=typed.freeFrom?.trim();
        if(typed.kind==='flat'?flat===undefined:!blank('same')&&same===undefined||!blank('other')&&other===undefined)return again('fee_invalid');
        draft={shipping:{...shipping,fee:typed.kind==='flat'?{kind:'flat',amount:flat}:{kind:typed.kind,same:same??null,other:other??null},freeFrom:free?Number(free):null}};
      }else{
        const at=typed.zone==='new'?-1:Number(typed.zone),was=zones[at];
        // The numbers only mean the same zones while nobody else has saved.
        if(now.revision!==Number(revision)||at!==-1&&!was)return again('shop_checkout_conflict',409);
        if(form==='zone-remove')zones.splice(at,1);
        else{
          const wards=[...(was?.wards??[]).filter(code=>wardOf(code)?.province.code!==typed.in),...ticked(typed,'w')],fee=amount(typed.fee);
          if(!typed.name?.trim())return again('zone_name');
          if(fee===undefined)return again('fee_invalid');
          if(!wards.length)return again('zone_wards');
          if(zones.some((zone,index)=>index!==at&&zone.wards.some(code=>wards.includes(code))))return again('zone_overlap');
          zones.splice(at===-1?zones.length:at,at===-1?0:1,{name:typed.name.trim(),wards,fee});
        }
        draft={shipping:{...shipping,zones}};
      }
      const parsed=DraftSchema.safeParse(draft);
      if(!parsed.success)return again('invalid_input');
      try{await call(token,'/admin/shop-checkout','POST',{action:'save',revision:Number(revision),draft:parsed.data satisfies Draft},big)}catch(error){return again(refusal(error).code,409)}
      return back(reply,step);
    });
  });
  // The other steps send one small change each.
  type Step={body:z.ZodType<Record<string,string>>;step:string;view?:'website';run:(token:string,body:Record<string,string>,who:Who,reply:FastifyReply)=>Promise<unknown>};
  const change=(token:string,body:unknown)=>call(token,'/admin/shop-checkout','POST',body,big);
  const fields=<T extends z.ZodRawShape>(shape:T)=>z.strictObject({csrf:z.string(),...shape}) as unknown as z.ZodType<Record<string,string>>;
  const small:Record<string,Step>={
    send:{body:fields({email:z.string().trim().max(254)}),step:'email',run:async(token,{email},who,reply)=>{await change(token,{action:'send_code',email});return sellingPage(reply,who,{view:'showmeout'},{step:'email',typed:{email:email!}})}},
    check:{body:fields({email:z.string().max(254),code:z.string().trim().max(12)}),step:'email',run:async(token,{email,code})=>{await change(token,{action:'check_code',email,code})}},
    accepting:{body:fields({on:z.enum(['0','1'])}),step:'activate',run:async(token,{on},_who,reply)=>{await change(token,{action:'accepting',on:on==='1'});return back(reply,'activate','showmeout',on==='1'?'resumed':'paused')}},
    activate:{body:fields({revision:z.string(),confirm:z.literal('on')}),step:'activate',run:async(token,{revision})=>{await change(token,{action:'activate',revision:Number(revision),confirm:true})}},
    'logo-remove':{body:fields({}),step:'profile',run:async token=>{await change(token,{action:'logo',image:null})}},
    'website-save':{body:fields({website:z.string().max(300)}),step:'website-address',view:'website',run:async(token,{website})=>{
      const parsed=WebsiteSchema.safeParse(website);
      if(!parsed.success)throw new AppError('website_invalid',400);
      const {mode}=ShopWebsiteSchema.parse(await call(token,'/admin/shop-website','GET',undefined,big));
      await call(token,'/admin/shop-orders','POST',{mode,website:parsed.data});
    }},
    'website-verify':{body:fields({}),step:'website-verify',view:'website',run:async token=>{await call(token,'/admin/shop-website/verify','POST',{})}},
    'website-use':{body:fields({confirm:z.literal('on')}),step:'website-use',view:'website',run:async token=>{await call(token,'/admin/shop-orders','POST',{mode:'website'})}},
    'website-try':{body:z.record(z.string().regex(/^(csrf|q|broken|page|id\d{1,2})$/),z.string().max(200)),step:'website-links',view:'website',run:async(token,body,who,reply)=>{
      const ids=Object.entries(body).filter(([name])=>name.startsWith('id')).map(([,id])=>id);
      const {tried}=LinkTriesSchema.parse(await call(token,'/admin/shop-website/try','POST',{ids}));
      return sellingPage(reply,who,{view:'website',q:body.q,broken:body.broken,page:body.page},{step:'website-links',tried});
    }},
  };
  for(const [name,{body:schema,step,view,run}] of Object.entries(small))app.post('/actions/selling-'+name,async(request,reply)=>{
    const {csrf}=z.looseObject({csrf:z.string()}).parse(request.body);
    return act(request,csrf,async who=>{
      if(!who.shop)throw new AppError('shop_required',403);
      const body=schema.parse(request.body);
      try{return await run(who.session.accessToken,body,who,reply)??back(reply,step,view)}
      catch(error){
        const refused=error instanceof AppError&&['email_code_failed','rate_limited'].includes(error.code)?error:refusal(error);
        reply.code(refused.status);
        // Asking for a code that did not go out leads back to the address, not to the box for the code.
        const typed:Record<string,string>=name==='send'?{}:body;
        return sellingPage(reply,who,{view:view??'showmeout'},{step,typed,error:name==='send'&&refused.code==='invalid_request'?'invalid_input':refused.code});
      }
    });
  });
  app.post('/actions/selling-logo',{bodyLimit:620_000},async(request,reply)=>{
    if(!Buffer.isBuffer(request.body))throw new AppError('invalid_input');
    let form:FormData;
    try{form=await new Response(new Uint8Array(request.body),{headers:{'content-type':request.headers['content-type']!}}).formData()}catch{throw new AppError('invalid_input')}
    const csrf=form.get('csrf'),file=form.get('logo');
    return act(request,typeof csrf==='string'?csrf:undefined,async who=>{
      if(!who.shop)throw new AppError('shop_required',403);
      const again=(error:string)=>{reply.code(400);return sellingPage(reply,who,{view:'showmeout'},{step:'profile',error})};
      if(!(file instanceof File)||!file.size)return again('logo_unreadable');
      if(file.size>500_000)return again('logo_too_large');
      try{await change(who.session.accessToken,{action:'logo',image:Buffer.from(await file.arrayBuffer()).toString('base64')})}catch(error){return again(refusal(error).code)}
      return back(reply,'profile');
    });
  });
}
const csrfOf=(who:Who)=>`<input type="hidden" name="csrf" value="${who.session.csrf.replace(/[^A-Za-z0-9_-]/g,'')}">`;
// Finds a commune in a long list of boxes, written with or without accents.
const filterScript=String.raw`(function(){'use strict';
function plain(t){return t.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'d').toLowerCase().trim()}
document.querySelectorAll('input[data-filter]').forEach(function(input){var box=document.getElementById(input.dataset.filter);
  input.addEventListener('input',function(){var q=plain(input.value);box.querySelectorAll('label').forEach(function(l){l.hidden=!!q&&plain(l.textContent).indexOf(q)<0})});
  input.addEventListener('keydown',function(e){if(e.key==='Enter')e.preventDefault()})});
})();`;
