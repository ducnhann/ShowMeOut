import {createHash,createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import Fastify,{type FastifyReply,type FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {z} from 'zod';
import {boundHttpWork} from '../../packages/contracts/admission.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {heycupieOrigin,productPath} from '../../packages/contracts/heycupie-shop.ts';
import {matchesSearch,parseCatalogQuery} from '../../packages/contracts/search.ts';
import {websiteProofPath} from '../../packages/contracts/shop-checkout.ts';
import {normalizeSearch} from '../../packages/contracts/catalog.ts';
import {readProductPhoto} from '../../packages/contracts/product-photo-file.ts';
import {registerCatalogFeed} from '../mock-retailer/server.ts';
import {changeOffer,maxLines,maxQuantity,moveOrder,OfferChangeSchema,orderByToken,placeOrder,priceCart,readCatalog,recentOrders,RecipientSchema,siteSecret,statuses,type CartLine,type Product} from './store.ts';
import {siteMails} from './mails.ts';
import type {Mailer} from '../mock-retailer/mailer.ts';
import {css,cssFile,fontFiles,heart,js,jsFile,knit} from './style.ts';
import {cartPage,checkoutPage,homePage,listPage,messagePage,orderPage,ordersAdminPage,productPage,productsAdminPage,recipientHelp,signInPage,type CheckoutForm,type Frame} from './view.ts';

// HeyCupie's own website: its own address, its own database and its own orders. ShowMeOut only sends buyers here and imports the products.
export const heycupiePort=3103;
const cartCookie='__Host-cupie_cart',fromCookie='__Host-cupie_from',adminCookie='__Host-cupie_admin';
const cookieOf=(request:FastifyRequest,name:string)=>request.headers.cookie?.split(';').map(part=>part.trim().split('=')).find(([key])=>key===name)?.[1];
const setCookie=(reply:FastifyReply,name:string,value:string,seconds?:number)=>reply.header('set-cookie',`${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax${seconds===undefined?'':'; Max-Age='+seconds}`);
const same=(left:string,right:string)=>timingSafeEqual(createHash('sha256').update(left).digest(),createHash('sha256').update(right).digest());
const line=/^([a-z0-9-]{1,120})~([1-9][0-9]?)$/;
const cartOf=(request:FastifyRequest):CartLine[]=>{
  const lines=new Map<string,number>();
  for(const part of (cookieOf(request,cartCookie)??'').split('.').slice(0,maxLines)){const match=line.exec(part);if(match)lines.set(match[1]!,Math.min(maxQuantity,Number(match[2])))}
  return [...lines].map(([id,quantity])=>({id,quantity}));
};
const keepCart=(reply:FastifyReply,cart:CartLine[])=>setCookie(reply,cartCookie,cart.map(({id,quantity})=>id+'~'+quantity).join('.'),cart.length?30*86400:0);
const text=(product:Product)=>normalizeSearch([product.name,product.category,product.material,product.fit,...new Set(product.offers.map(offer=>offer.colour))].join(' '));

export type HeyCupieOptions={origin?:string;adminPassword?:string;feedToken?:string;
  // The line that shows ShowMeOut that this website belongs to the shop heycupie.
  proof?:string;
  // Sends the shop's emails. Without it they wait in the database.
  mailer?:Mailer};
export function heycupieSite(pool:Pool,options:HeyCupieOptions={}){
  const site=new URL(options.origin??heycupieOrigin);
  if(site.protocol!=='https:'||site.href!==site.origin+'/')throw new Error('HEYCUPIE_ORIGIN must be an HTTPS origin such as https://heycupie.cv');
  if(options.adminPassword!==undefined&&options.adminPassword.length<12)throw new Error('HEYCUPIE_ADMIN_PASSWORD must have at least 12 characters');
  if(options.feedToken!==undefined&&options.feedToken.length<32)throw new Error('HEYCUPIE_FEED_TOKEN must have at least 32 characters');
  const app=Fastify({logger:false,bodyLimit:16384,requestTimeout:10000,trustProxy:false});
  // The person who runs the site may also open it on their own machine.
  const local=(host:string)=>/^(127\.0\.0\.1|localhost):\d{2,5}$/.test(host);
  const ownHost=(host:string)=>host===site.host||local(host);
  const frameOf=async(request:FastifyRequest):Promise<Frame>=>{
    const catalog=await readCatalog(pool);
    return {origin:site.origin,catalog,cartCount:priceCart(catalog,cartOf(request)).count,path:request.url.split('?')[0]!};
  };
  const html=(reply:FastifyReply,page:string,status=200)=>reply.code(status).type('text/html; charset=utf-8').send(page);

  const mails=options.mailer&&siteMails(pool,site.origin,options.mailer),tell=()=>void mails?.run();
  if(mails){
    // What an earlier run could not send.
    const timer=setInterval(tell,30000);timer.unref();
    app.addHook('onClose',async()=>{clearInterval(timer);await mails.run()});
  }
  boundHttpWork(app,()=>true,1200);
  app.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string'},(_request,body,done)=>done(null,Object.fromEntries(new URLSearchParams(String(body)))));
  app.addHook('onRequest',async(request,reply)=>{
    reply.header('x-content-type-options','nosniff').header('referrer-policy','strict-origin-when-cross-origin').header('strict-transport-security','max-age=31536000')
      .header('content-security-policy',"default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    const host=request.headers.host??'';
    if(host==='www.'+site.host&&['GET','HEAD'].includes(request.method))return reply.redirect(site.origin+request.url,308);
    if(!ownHost(host))throw new AppError('wrong_host',421);
    if(request.method!=='GET'&&request.method!=='HEAD'){
      let from='';try{from=new URL(request.headers.origin??'').host}catch{/* no origin */}
      if(from!==host)throw new AppError('origin_denied',403);
    }
  });
  app.addHook('onSend',async(_request,reply)=>{if(!reply.hasHeader('cache-control'))reply.header('cache-control','no-store')});
  const failures:Record<string,[string,string]>={
    not_found:['Không tìm thấy trang','Trang này không có hoặc đã được gỡ.'],
    shopping_rate_limited:['Đang có quá nhiều lượt truy cập','Bạn đợi một phút rồi tải lại trang nhé.'],
    origin_denied:['Chưa gửi được','Bạn quay lại trang trước, tải lại rồi thử lần nữa.'],
  };
  const fail=async(request:FastifyRequest,reply:FastifyReply,code:string,status:number)=>{
    if(request.url.startsWith('/catalog/')||code==='wrong_host')return reply.code(status).send({error:code});
    const [title,detail]=failures[code]??['Có lỗi xảy ra','Bạn tải lại trang, hoặc thử lại sau ít phút.'];
    const frame=await frameOf(request).catch(():Frame=>({origin:site.origin,catalog:{revision:0,products:[],offers:new Map()},cartCount:0,path:'/'}));
    return html(reply,messagePage(frame,title,detail),status);
  };
  app.setNotFoundHandler((request,reply)=>fail(request,reply,'not_found',404));
  app.setErrorHandler((error,request,reply)=>{
    if(error instanceof AppError)return fail(request,reply,error.code,error.status);
    if(error instanceof z.ZodError)return fail(request,reply,'invalid_request',400);
    const status=(error as {statusCode?:number}).statusCode;
    if(status&&status<500)return fail(request,reply,'invalid_request',status);
    console.error('[heycupie]',error instanceof Error?error.message:'unknown_error');
    return fail(request,reply,'unavailable',500);
  });

  const forever='public, max-age=31536000, immutable';
  app.get('/health',async()=>({ok:true,service:'heycupie'}));
  app.get('/favicon.svg',async(_request,reply)=>reply.type('image/svg+xml').header('cache-control','public, max-age=86400').send(heart.replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" color="#e8743b" ')));
  if(options.proof){const proof=options.proof;app.get(websiteProofPath,async(_request,reply)=>reply.type('text/plain').send(proof+'\n'))}
  app.get('/robots.txt',async(_request,reply)=>reply.type('text/plain').send(`User-agent: *\nDisallow: /cart\nDisallow: /checkout\nDisallow: /orders/\nDisallow: /admin\nSitemap: ${site.origin}/sitemap.xml\n`));
  app.get('/sitemap.xml',async(_request,reply)=>{
    const paths=['/','/products',...(await readCatalog(pool)).products.map(product=>productPath(product.id))];
    return reply.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map(path=>`<url><loc>${site.origin}${path}</loc></url>`).join('')}</urlset>`);
  });
  app.get<{Params:{file:string}}>('/assets/:file',async(request,reply)=>{
    const {file}=request.params;
    if(file===cssFile)return reply.type('text/css; charset=utf-8').header('cache-control',forever).send(css);
    if(file===jsFile)return reply.type('text/javascript; charset=utf-8').header('cache-control',forever).send(js);
    if(file==='knit.svg')return reply.type('image/svg+xml').header('cache-control','public, max-age=86400').send(knit);
    if(!fontFiles.has(file))throw new AppError('not_found',404);
    return reply.type('font/woff2').header('cache-control',forever).send(await readFile(new URL('../../assets/heycupie/'+file,import.meta.url)));
  });
  // Only photographs of products on sale.
  app.get<{Params:{file:string}}>('/images/:file',async(request,reply)=>{
    const photo=/^([a-z0-9-]{1,80})\.jpg$/.exec(request.params.file)?.[1];
    if(!photo||![...(await readCatalog(pool)).offers.values()].some(offer=>offer.photo===photo))throw new AppError('not_found',404);
    return reply.type('image/jpeg').header('cache-control','public, max-age=86400').send(await readProductPhoto(photo));
  });

  app.get('/',async(request,reply)=>html(reply,homePage(await frameOf(request))));
  app.get<{Querystring:Record<string,string>}>('/products',async(request,reply)=>{
    const {q='',category}=z.object({q:z.string().trim().max(80).catch(''),category:z.string().max(60).optional().catch(undefined)}).parse(request.query);
    const frame=await frameOf(request),{terms,min,max}=parseCatalogQuery(q);
    const products=frame.catalog.products.filter(product=>(!category||product.categoryKey===category)&&matchesSearch(text(product),terms)&&
      product.offers.some(offer=>(min===undefined||offer.price>=min)&&(max===undefined||offer.price<=max)));
    return html(reply,listPage(frame,{products,query:q,category}));
  });
  app.get<{Params:{id:string};Querystring:Record<string,string>}>('/products/:id',async(request,reply)=>{
    const frame=await frameOf(request),product=frame.catalog.products.find(row=>row.id===request.params.id);
    if(!product)throw new AppError('not_found',404);
    const {color,size}=request.query;
    const matching=product.offers.filter(offer=>(!color||offer.colourKey===color)&&(!size||offer.sizeKey===size));
    // A colour or size that is gone still opens the product, and the page says so.
    const near=[matching,product.offers.filter(offer=>offer.colourKey===color),product.offers].find(rows=>rows.length)!;
    const from=request.query.utm_source==='showmeout';
    if(from)setCookie(reply,fromCookie,'showmeout');
    return html(reply,productPage(frame,product,{offer:near.find(offer=>offer.inStock)??near[0]!,exact:matching.length>0},{added:request.query.added==='1',fromShowMeOut:from}));
  });

  const LineSchema=z.object({variant:z.string().regex(/^[a-z0-9-]{1,120}$/),quantity:z.coerce.number().int().min(0).max(maxQuantity).catch(1)});
  app.post('/cart/add',async(request,reply)=>{
    const body=LineSchema.extend({then:z.enum(['stay','checkout']).catch('stay')}).parse(request.body),offer=(await readCatalog(pool)).offers.get(body.variant);
    if(!offer)throw new AppError('not_found',404);
    const cart=cartOf(request),mine=cart.find(row=>row.id===offer.id),quantity=Math.max(1,body.quantity);
    if(offer.inStock){
      if(mine)mine.quantity=Math.min(maxQuantity,body.then==='checkout'?Math.max(mine.quantity,quantity):mine.quantity+quantity);
      else if(cart.length<maxLines)cart.push({id:offer.id,quantity});
      keepCart(reply,cart);
    }
    const page=productPath(offer.productId,offer.colour,offer.size);
    return reply.redirect(!offer.inStock?page:body.then==='checkout'?'/checkout':page+'&added=1',303);
  });
  app.post('/cart/set',async(request,reply)=>{
    const {variant,quantity}=LineSchema.parse(request.body);
    keepCart(reply,cartOf(request).flatMap(row=>row.id!==variant?[row]:quantity?[{id:variant,quantity}]:[]));
    return reply.redirect('/cart',303);
  });
  app.get('/cart',async(request,reply)=>{const frame=await frameOf(request);return html(reply,cartPage(frame,priceCart(frame.catalog,cartOf(request))))});
  app.get('/checkout',async(request,reply)=>{
    const frame=await frameOf(request),cart=priceCart(frame.catalog,cartOf(request));
    return cart.ready?html(reply,checkoutPage(frame,cart,{values:{},errors:{},key:randomUUID()})):reply.redirect('/cart',303);
  });
  app.post('/checkout',async(request,reply)=>{
    const body=z.object({key:z.uuid(),total:z.coerce.number().int().min(0),name:z.string().catch(''),phone:z.string().catch(''),email:z.string().catch(''),address:z.string().catch(''),note:z.string().catch('')}).parse(request.body);
    const values={name:body.name,phone:body.phone,email:body.email,address:body.address,note:body.note},recipient=RecipientSchema.safeParse(values);
    // Ids that no longer exist leave the cart here, so what the buyer sees is what gets ordered.
    const offers=(await readCatalog(pool)).offers,lines=cartOf(request).filter(row=>offers.has(row.id));
    const again=async(form:Partial<CheckoutForm>)=>{
      const frame=await frameOf(request),cart=priceCart(frame.catalog,lines);
      return cart.ready?html(reply,checkoutPage(frame,cart,{values,errors:{},key:body.key,...form}),422):reply.redirect('/cart',303);
    };
    if(!recipient.success)return again({errors:Object.fromEntries(recipient.error.issues.map(issue=>[issue.path[0],recipientHelp[issue.path[0] as keyof typeof recipientHelp]]))});
    const placed=await placeOrder(pool,{key:body.key,cart:lines,total:body.total,recipient:recipient.data,source:cookieOf(request,fromCookie)==='showmeout'?'showmeout':'direct'});
    if('error' in placed)return again({notice:placed.error==='cart_changed'?'Giá hoặc tồn kho vừa thay đổi. Bạn xem lại tổng tiền rồi đặt lại nhé.':'Đang có quá nhiều đơn cùng lúc. Bạn đợi vài phút rồi đặt lại nhé.'});
    tell();keepCart(reply,[]);
    return reply.redirect('/orders/'+placed.token,303);
  });
  const token=(request:FastifyRequest)=>z.object({token:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).safeParse(request.params).data?.token;
  app.get('/orders/:token',async(request,reply)=>{
    const key=token(request),order=key?await orderByToken(pool,key):undefined;
    if(!key||!order)throw new AppError('not_found',404);
    // The address is the buyer's key to the order. It is never sent on to another site.
    reply.header('referrer-policy','same-origin');
    return html(reply,orderPage(await frameOf(request),order,key));
  });
  for(const [path,status] of [['cancel','canceled'],['received','done']] as const)app.post('/orders/:token/'+path,async(request,reply)=>{
    const key=token(request);
    if(!key||!await orderByToken(pool,key))throw new AppError('not_found',404);
    await moveOrder(pool,{token:key},status);tell();
    return reply.redirect('/orders/'+key,303);
  });

  // The shop's own pages. Without a password they do not exist.
  if(options.adminPassword!==undefined){
    const password=options.adminPassword;
    const seal=async(expires:string)=>createHmac('sha256',await siteSecret(pool)+password).update('admin:'+expires).digest('base64url');
    const signedIn=async(request:FastifyRequest)=>{
      const [expires='',proof='']=(cookieOf(request,adminCookie)??'').split('.');
      return /^\d{13}$/.test(expires)&&Number(expires)>Date.now()&&same(proof,await seal(expires));
    };
    let failed:number[]=[];
    app.register(async admin=>{
      admin.addHook('preHandler',async(request,reply)=>{if(!await signedIn(request))return reply.redirect('/admin/sign-in',303)});
      admin.get('/admin',async(request,reply)=>html(reply,ordersAdminPage(await frameOf(request),await recentOrders(pool))));
      admin.post('/admin/orders/:code',async(request,reply)=>{
        await moveOrder(pool,{code:z.object({code:z.string().max(20)}).parse(request.params).code},z.object({to:z.enum(statuses)}).parse(request.body).to);tell();
        return reply.redirect('/admin',303);
      });
      admin.get<{Querystring:{saved?:string}}>('/admin/products',async(request,reply)=>{
        const frame=await frameOf(request),saved=frame.catalog.offers.get(String(request.query.saved));
        return html(reply,productsAdminPage(frame,saved&&`${saved.product.name}, ${saved.colour}`));
      });
      admin.post('/admin/products',async(request,reply)=>{
        const change=OfferChangeSchema.parse(request.body);
        if(!await changeOffer(pool,change))throw new AppError('not_found',404);
        return reply.redirect('/admin/products?saved='+encodeURIComponent(change.variant),303);
      });
      admin.post('/admin/sign-out',async(_request,reply)=>setCookie(reply,adminCookie,'',0).redirect('/',303));
    });
    app.get('/admin/sign-in',async(request,reply)=>html(reply,signInPage(await frameOf(request))));
    app.post('/admin/sign-in',async(request,reply)=>{
      failed=failed.filter(at=>at>Date.now()-15*60000);
      if(failed.length>=10)return html(reply,signInPage(await frameOf(request),'Sai mật khẩu quá nhiều lần. Đợi 15 phút rồi thử lại.'),429);
      if(!same(z.object({password:z.string().max(200)}).parse(request.body).password,password)){
        failed.push(Date.now());
        return html(reply,signInPage(await frameOf(request),'Mật khẩu chưa đúng.'),401);
      }
      const expires=String(Date.now()+8*3600000);
      return setCookie(reply,adminCookie,expires+'.'+await seal(expires),8*3600).redirect('/admin',303);
    });
  }
  // On its own host the site also answers ShowMeOut's import, in the format of docs/RETAILER_CONTRACT.md.
  if(options.feedToken!==undefined){
    const expected='Bearer '+options.feedToken;
    app.register(async feed=>{
      feed.addHook('onRequest',async request=>{if(!same(request.headers.authorization??'',expected))throw new AppError('unauthorized',401)});
      registerCatalogFeed(feed as unknown as Parameters<typeof registerCatalogFeed>[0],pool);
    });
  }
  return app;
}
