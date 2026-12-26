import {productPath,shipping,slug} from '../../packages/contracts/heycupie-shop.ts';
import {buyerMoves,maxQuantity,shopMoves,type Catalog,type Offer,type Order,type PricedLine,type Product,type Status,type priceCart} from './store.ts';
import {cssFile,jsFile,knitHeart} from './style.ts';

export const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
export const money=(amount:number)=>amount.toLocaleString('vi-VN')+' ₫';
const colours:Record<string,string>={kem:'#efe6d2',xam:'#9b9da1','do-do':'#7a1f35','xanh-navy':'#24304f','nau-camel':'#b98a52',den:'#242124',be:'#cdb591',do:'#c8202b',hong:'#f2a7b5',nau:'#b5825d'};
const swatch=(key:string)=>`style="--c:${colours[key]??'#ccc'}"`;
const picture=(photo:string,alt:string,eager=false)=>`<img src="/images/${esc(photo)}.jpg" alt="${esc(alt)}"${eager?'':' loading="lazy"'} decoding="async">`;
export const sizeName=(size:string)=>size==='F'?'Một cỡ':size;
const rated=(product:Product)=>product.rating?`<span class="small muted"><span aria-hidden="true">★</span> ${product.rating.score.toLocaleString('vi-VN',{minimumFractionDigits:1})} (${product.rating.count.toLocaleString('vi-VN')} đánh giá mô phỏng)</span>`:'';
const burger='<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 8h16M4 16h16"/></svg>';
const searchIcon='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>';
const bag='<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/></svg>';

export type Frame={origin:string;catalog:Catalog;cartCount:number;path:string};
export const categoriesOf=(catalog:Catalog)=>[...new Map(catalog.products.map(product=>[product.categoryKey,product.category]))].map(([key,name])=>({key,name}));
export function layout(frame:Frame,page:{title:string;body:string;description?:string;image?:string;query?:string;category?:string;canonical?:string;hidden?:boolean}){
  const title=page.title==='HeyCupie'?'HeyCupie · Đồ len và phụ kiện':page.title+' · HeyCupie';
  const nav=`<nav class="nav" aria-label="Danh mục">${categoriesOf(frame.catalog).map(category=>`<a href="/products?category=${esc(category.key)}"${page.category===category.key?' aria-current="page"':''}>${esc(category.name)}</a>`).join('')}</nav>`;
  const search=(id:string)=>`<form class="search" action="/products" role="search"><label class="sr" for="${id}">Tìm sản phẩm</label><input id="${id}" name="q" type="search" maxlength="80" placeholder="Tìm đồ len" value="${esc(page.query)}"><button class="icon" aria-label="Tìm">${searchIcon}</button></form>`;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<meta name="description" content="${esc(page.description??'Áo len, khăn, mũ và phụ kiện cho ngày lạnh.')}"><meta name="theme-color" content="#120f1f">
${page.hidden?'<meta name="robots" content="noindex">':`<link rel="canonical" href="${esc(frame.origin+(page.canonical??frame.path))}"><meta property="og:site_name" content="HeyCupie"><meta property="og:title" content="${esc(page.title)}"><meta property="og:url" content="${esc(frame.origin+(page.canonical??frame.path))}">${page.image?`<meta property="og:image" content="${esc(frame.origin+'/images/'+page.image+'.jpg')}">`:''}`}
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/assets/${cssFile}"><script src="/assets/${jsFile}" defer></script></head><body>
<a class="skip" href="#content">Đến nội dung</a>
<header class="top"><a class="logo" href="/" aria-label="HeyCupie, trang chủ">HEY<b>CUPIE</b></a>
${nav}${search('q')}
<a class="icon" href="/cart" aria-label="Giỏ hàng, ${frame.cartCount} sản phẩm">${bag}${frame.cartCount?`<span class="badge">${frame.cartCount}</span>`:''}</a>
<button class="icon burger" type="button" popovertarget="menu" aria-label="Mở danh mục và tìm kiếm">${burger}</button></header>
<div class="menu" id="menu" popover>${search('q-menu')}${nav}</div>
<main id="content">${page.body}</main>
<footer class="foot"><div class="wrap"><div><h2>HeyCupie</h2><p>Đồ len và phụ kiện cho ngày lạnh.</p><p class="muted" style="margin-top:10px">Đây là cửa hàng trình diễn của một đồ án đại học. Đánh giá là mô phỏng, đơn hàng không được giao thật và không thu tiền.</p></div>
<div><h2>Mua sắm</h2><ul>${categoriesOf(frame.catalog).map(category=>`<li><a href="/products?category=${esc(category.key)}">${esc(category.name)}</a></li>`).join('')}</ul></div>
<div><h2>Giao hàng và đổi trả</h2><p>Giao trong 2–4 ngày, phí ${money(shipping.fee)}. Trả tiền khi nhận hàng. Đổi trả trong 7 ngày nếu sản phẩm còn nguyên tem.</p></div></div></footer></body></html>`;
}

const firstOffer=(product:Product)=>product.offers.find(offer=>offer.inStock)??product.offers[0]!;
const coloursOf=(product:Product)=>[...new Map(product.offers.map(offer=>[offer.colourKey,offer])).values()];
function card(product:Product){
  const offer=firstOffer(product),prices=product.offers.map(row=>row.price),low=Math.min(...prices);
  return `<li class="card" data-category="${esc(product.categoryKey)}"><div class="shot">${picture(offer.photo,product.name+', màu '+offer.colour)}</div>
<div class="dots" aria-hidden="true">${coloursOf(product).map(row=>`<span class="dot" ${swatch(row.colourKey)}></span>`).join('')}</div>
<h3><a href="${esc(productPath(product.id))}">${esc(product.name)}</a></h3><p class="price">${Math.max(...prices)>low?'Từ ':''}${money(low)}</p>${product.offers.some(row=>row.inStock)?rated(product):'<span class="stock out">Tạm hết hàng</span>'}</li>`;
}
const grid=(products:Product[])=>`<ul class="grid">${products.map(card).join('')}</ul>`;
// inPlace: the page already holds every product, so the script filters it without another load.
const pills=(catalog:Catalog,current?:string,inPlace=false)=>`<nav class="pills" aria-label="Lọc theo danh mục">${[{key:'',name:'Tất cả'},...categoriesOf(catalog)].map(category=>
  `<a href="/products${category.key?'?category='+esc(category.key):''}"${inPlace?` data-filter="${esc(category.key)}"`:''}${(current??'')===category.key?' aria-current="true"':''}>${esc(category.name)}</a>`).join('')}</nav>`;

export function homePage(frame:Frame){
  const {products}=frame.catalog,known=(ids:string[])=>ids.flatMap(id=>products.find(product=>product.id===id)??[]);
  const [face]=[...known(['ao-len-tron']),...products],found=known(['khan-len','mu-len','tui-deo-cheo']),chips=found.length===3?found:products.slice(1,4);
  const facts=[`Miễn phí giao hàng cho đơn từ ${money(shipping.freeFrom)}`,'Trả tiền khi nhận hàng','Giao trong 2–4 ngày','Đổi trả trong 7 ngày'];
  const names=products.map(product=>`${product.name}, ${money(Math.min(...product.offers.map(offer=>offer.price)))}`);
  return layout(frame,{title:'HeyCupie',canonical:'/',body:`<section class="wrap hero"><div class="hero-text"><h1>Lạnh rồi, quàng thêm <span class="lit">chút len</span></h1>
${names.length?`<p class="typing" aria-hidden="true"><span data-typing="${esc(JSON.stringify(names))}">${esc(names[0])}</span></p>`:''}
<p>Áo len, khăn, mũ và găng tay dệt dày, để trưa ngồi phòng lạnh hay tối chạy xe về vẫn ấm.</p>
<div class="row"><a class="btn" href="#san-pham">Xem sản phẩm</a><a class="btn plain" href="/products?category=phu-kien">Khăn, mũ, găng tay</a></div></div>
${face?`<div class="ring">${picture(firstOffer(face).photo,face.name,true)}${chips.map(product=>`<a class="chip" href="${esc(productPath(product.id))}">${picture(firstOffer(product).photo,'',true)}<span>${esc(product.name)}<small>${money(firstOffer(product).price)}</small></span></a>`).join('')}</div>`:''}</section>
<section class="strip" aria-label="Giao hàng và đổi trả"><div>${[0,1].map(copy=>`<ul${copy?' aria-hidden="true"':''}>${[...facts,...facts].map((fact,index)=>`<li${index>=facts.length&&!copy?' aria-hidden="true"':''}>${fact}</li>`).join('')}</ul>`).join('')}</div></section>
<section class="wrap section" id="san-pham" aria-labelledby="products-title"><h2 id="products-title">Tất cả <span class="lit">${products.length} món</span> đang bán</h2>${pills(frame.catalog,'',true)}${grid(products)}</section>`});
}
export function listPage(frame:Frame,found:{products:Product[];query:string;category?:string}){
  const name=categoriesOf(frame.catalog).find(category=>category.key===found.category)?.name;
  const title=found.query?`Kết quả cho “${found.query}”`:name??'Tất cả sản phẩm';
  return layout(frame,{title,query:found.query,category:found.category,hidden:!!found.query,canonical:'/products'+(name?'?category='+found.category:''),body:`<div class="wrap"><h1 class="title center">${esc(title)}</h1><p class="muted center" style="margin-top:8px">${found.products.length} sản phẩm</p>${pills(frame.catalog,found.query?'none':found.category)}
${found.products.length?grid(found.products):`<div class="empty"><p>Không có sản phẩm nào khớp. Thử một từ ngắn hơn, ví dụ “khăn” hoặc “áo len”.</p><a class="btn" href="/products">Xem tất cả sản phẩm</a></div>`}</div>`});
}

// The page a link from ShowMeOut lands on. The address names the colour and the size, so what the buyer picked there is picked here.
export function productPage(frame:Frame,product:Product,chosen:{offer:Offer;exact:boolean},state:{added:boolean;fromShowMeOut:boolean}){
  const {offer}=chosen,all=coloursOf(product),mine=product.offers.filter(row=>row.colourKey===offer.colourKey);
  const photos=[offer,...all.filter(row=>row.colourKey!==offer.colourKey)];
  // A colour keeps the picked size where it exists.
  const colourLink=(row:Offer)=>productPath(product.id,row.colour,(product.offers.find(other=>other.colourKey===row.colourKey&&other.sizeKey===offer.sizeKey)??row).size);
  return layout(frame,{title:product.name,description:product.text,image:offer.photo,canonical:productPath(product.id),category:product.categoryKey,body:`<div class="wrap" id="product">
<p class="crumbs"><a href="/">Trang chủ</a> / <a href="/products?category=${esc(product.categoryKey)}">${esc(product.category)}</a> / ${esc(product.name)}</p>
<div class="product"><ul class="photos" tabindex="0" aria-label="Ảnh sản phẩm">${photos.map((row,index)=>`<li>${picture(row.photo,product.name+', màu '+row.colour,!index)}${all.length>1?`<span>${esc(row.colour)}</span>`:''}</li>`).join('')}</ul>
<div class="buy">
${state.added?`<div class="note good" role="status"><span>Đã thêm vào giỏ.</span><span class="row"><a href="/cart">Xem giỏ</a><a href="/checkout">Đặt hàng</a></span></div>`:''}
${state.fromShowMeOut&&!state.added?`<p class="note" role="status">Bạn chuyển từ ShowMeOut sang. Từ đây bạn mua trực tiếp của HeyCupie.</p>`:''}
${chosen.exact?'':`<p class="note bad" role="status">Màu hoặc cỡ trong liên kết không còn bán. Bạn chọn lại giúp mình nhé.</p>`}
<div><h1>${esc(product.name)}</h1></div>
<fieldset class="choice"><legend>Màu: <b>${esc(offer.colour)}</b></legend><div class="row">${all.map(row=>`<a class="swatch" data-pick="color" href="${esc(colourLink(row))}" ${swatch(row.colourKey)} aria-label="Màu ${esc(row.colour)}"${row.colourKey===offer.colourKey?' aria-current="true"':''}></a>`).join('')}</div></fieldset>
<fieldset class="choice"><legend>Cỡ: <b>${esc(sizeName(offer.size))}</b></legend><div class="row">${mine.map(row=>`<a class="size${row.inStock?'':' out'}" data-pick="size" href="${esc(productPath(product.id,row.colour,row.size))}" aria-label="Cỡ ${esc(sizeName(row.size))}${row.inStock?'':', hết hàng'}"${row.id===offer.id?' aria-current="true"':''}>${esc(sizeName(row.size))}</a>`).join('')}</div></fieldset>
<div class="price-row"><span class="price">${money(offer.price)}</span>${rated(product)}</div>
<form class="act" method="post" action="/cart/add" data-once><input type="hidden" name="variant" value="${esc(offer.id)}">
<span class="step"><button type="button" data-step="-1" aria-label="Bớt một">−</button><input name="quantity" type="number" inputmode="numeric" min="1" max="${maxQuantity}" value="1" aria-label="Số lượng"><button type="button" data-step="1" aria-label="Thêm một">+</button></span>
<button class="btn" name="then" value="stay"${offer.inStock?'':' disabled'}>${offer.inStock?'Thêm vào giỏ':'Hết hàng'}</button>
${offer.inStock?'<button class="btn plain wide" name="then" value="checkout">Mua ngay</button>':''}</form>
<p class="stock${offer.inStock?'':' out'}">${offer.inStock?'Còn hàng':'Cỡ này đang hết. Bạn thử màu hoặc cỡ khác.'}</p>
<div class="facts"><details open><summary>Mô tả</summary><div><p>${esc(product.text)}</p>${product.material?`<p>Chất liệu: ${esc(product.material)}. ${esc(product.fit)}.</p>`:''}</div></details>
<details><summary>Giao hàng và đổi trả</summary><div><p>Giao trong 2–4 ngày. Phí ${money(shipping.fee)}, miễn phí cho đơn từ ${money(shipping.freeFrom)}. Trả tiền khi nhận hàng.</p><p>Đổi trả trong 7 ngày nếu sản phẩm còn nguyên tem.</p></div></details></div>
</div></div></div>`});
}

type Priced=ReturnType<typeof priceCart>;
const variantText=(line:PricedLine)=>[line.colour,sizeName(line.size)].filter(Boolean).join(' · ');
const totals=(cart:Pick<Priced,'subtotal'|'shipping'|'total'>)=>`<dl><div><dt>Tạm tính</dt><dd>${money(cart.subtotal)}</dd></div><div><dt>Phí giao hàng</dt><dd>${cart.shipping?money(cart.shipping):'Miễn phí'}</dd></div><div class="total"><dt>Tổng cộng</dt><dd>${money(cart.total)}</dd></div></dl>`;
export function cartPage(frame:Frame,cart:Priced){
  if(!cart.lines.length)return layout(frame,{title:'Giỏ hàng',hidden:true,body:'<div class="wrap"><h1 class="title">Giỏ hàng</h1><div class="empty"><p>Giỏ đang trống.</p><a class="btn" href="/products">Xem sản phẩm</a></div></div>'});
  const left=shipping.freeFrom-cart.subtotal;
  return layout(frame,{title:'Giỏ hàng',hidden:true,body:`<div class="wrap"><h1 class="title">Giỏ hàng</h1><div class="split"><ul class="lines">${cart.lines.map(line=>`<li class="line"><a href="${esc(productPath(line.productId,line.colour,line.size))}">${picture(line.photo,line.name)}</a>
<div class="grow"><a href="${esc(productPath(line.productId,line.colour,line.size))}"><b>${esc(line.name)}</b></a><span class="muted small">${esc(variantText(line))}</span>${line.inStock?'':'<span class="stock out">Vừa hết hàng. Bỏ món này để đặt các món còn lại.</span>'}
<form method="post" action="/cart/set"><input type="hidden" name="variant" value="${esc(line.id)}"><span class="step"><button type="button" data-step="-1" aria-label="Bớt một ${esc(line.name)}">−</button><input data-save name="quantity" type="number" inputmode="numeric" min="1" max="${maxQuantity}" value="${line.quantity}" aria-label="Số lượng ${esc(line.name)}"><button type="button" data-step="1" aria-label="Thêm một ${esc(line.name)}">+</button></span><noscript><button class="link">Cập nhật</button></noscript></form>
<form method="post" action="/cart/set"><input type="hidden" name="variant" value="${esc(line.id)}"><input type="hidden" name="quantity" value="0"><button class="link">Bỏ khỏi giỏ</button></form></div><span class="price">${money(line.price*line.quantity)}</span></li>`).join('')}</ul>
<aside class="sum" aria-label="Tóm tắt đơn">${totals(cart)}${left>0&&cart.subtotal?`<p class="small muted">Mua thêm ${money(left)} để được miễn phí giao hàng.</p>`:''}
${cart.ready?'<a class="btn" href="/checkout">Đặt hàng</a>':'<button class="btn" disabled>Đặt hàng</button>'}</aside></div></div>`});
}

// One sentence for each box, said by the page before sending and by the server after it.
export const recipientHelp={name:'Nhập họ tên người nhận.',phone:'Nhập số điện thoại Việt Nam, ví dụ 0901234567.',email:'Nhập email đúng, ví dụ ban@example.com.',address:'Nhập đủ số nhà, đường, phường và tỉnh hoặc thành phố.',note:'Ghi chú tối đa 300 ký tự.'};
export type CheckoutForm={values:Partial<Record<'name'|'phone'|'email'|'address'|'note',string>>;errors:Partial<Record<'name'|'phone'|'email'|'address'|'note',string>>;notice?:string;key:string};
const drawing=(paths:string)=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const drawings={name:drawing('<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-4 3.7-6 7.5-6s6.7 2 7.5 6"/>'),phone:drawing('<path d="M6.5 3.5h3l1.5 4-2 1.600a12 12 0 0 0 5.900 5.900l1.600-2 4 1.5v3a2 2 0 0 1-2.200 2A17 17 0 0 1 4.5 5.7a2 2 0 0 1 2-2.200z"/>'),
  email:drawing('<rect x="3" y="5.5" width="18" height="13.5" rx="3"/><path d="m4 8 8 5.5L20 8"/>'),address:drawing('<path d="M12 21s-7-6-7-11.5a7 7 0 0 1 14 0C19 15 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
  note:drawing('<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M13.5 7.5l3 3"/>'),cash:drawing('<rect x="2.5" y="6" width="19" height="12" rx="3"/><circle cx="12" cy="12" r="2.7"/><path d="M6 12h.01M18 12h.01"/>')};
const shots=(lines:PricedLine[])=>`<ul class="mini shots">${lines.map(line=>`<li>${picture(line.photo,'',true)}<span>${line.quantity} × ${esc(line.name)}<br><span class="muted small">${esc(variantText(line))}</span></span><span>${money(line.price*line.quantity)}</span></li>`).join('')}</ul>`;
export function checkoutPage(frame:Frame,cart:Priced,form:CheckoutForm){
  const control=(name:keyof CheckoutForm['values'],label:string,made:string,hint='')=>`<div class="field in">${drawings[name]}<label for="${name}">${label}</label>${made}${hint}${form.errors[name]?`<span class="err" id="${name}-e">${esc(form.errors[name])}</span>`:''}</div>`;
  const state=(name:keyof CheckoutForm['values'])=>form.errors[name]?` aria-invalid="true" aria-describedby="${name}-e"`:'';
  const field=(name:'name'|'phone'|'email'|'address',label:string,extra:string,hint='')=>control(name,label,`<input id="${name}" name="${name}" required value="${esc(form.values[name])}" data-wrong="${esc(recipientHelp[name])}" ${extra}${state(name)}>`,hint);
  return layout(frame,{title:'Đặt hàng',hidden:true,body:`<div class="wrap"><h1 class="title">Đặt hàng</h1><div class="split"><form class="form" method="post" action="/checkout" data-once novalidate>
${form.notice?`<p class="note bad" role="alert">${esc(form.notice)}</p>`:''}
<input type="hidden" name="key" value="${esc(form.key)}"><input type="hidden" name="total" value="${cart.total}">
<section class="panel"><h2>Giao cho ai, ở đâu?</h2><div class="pair">${field('name','Họ tên người nhận','autocomplete="name" minlength="2" maxlength="100"')}${field('phone','Số điện thoại','type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="0901 234 567" pattern="[ .\\(\\)\\-]*(\\+[ .\\(\\)\\-]*8[ .\\(\\)\\-]*4|0)([ .\\(\\)\\-]*[0-9]){9,10}[ .\\(\\)\\-]*"')}</div>
${field('email','Email','type="email" autocomplete="email" maxlength="254" placeholder="ban@example.com" pattern="[^@\\s]+@[^@\\s]+\\.[^@\\s]+"','<span class="hint">HeyCupie gửi thư xác nhận và link theo dõi đơn tới đây.</span>')}
${field('address','Địa chỉ nhận hàng','autocomplete="street-address" minlength="8" maxlength="300" placeholder="Số nhà, đường, phường, tỉnh/thành"')}
${control('note','Ghi chú cho shop (không bắt buộc)',`<textarea id="note" name="note" maxlength="300"${state('note')}>${esc(form.values.note)}</textarea>`)}</section>
<p class="pay">${drawings.cash}<span><b>Trả tiền khi nhận hàng</b><small>Bây giờ bạn chưa phải trả gì.</small></span></p>
<button class="btn send">Đặt hàng, ${money(cart.total)}</button>
<p class="small muted">Cửa hàng trình diễn: đơn không được giao thật và không thu tiền. Bạn nên nhập tên, số điện thoại và địa chỉ thử. Riêng email thì điền đúng để nhận thư.</p></form>
<aside class="sum" aria-label="Đơn của bạn">${shots(cart.lines)}${totals(cart)}<a class="small" href="/cart">Sửa giỏ hàng</a></aside></div></div>`});
}

export const statusText:Record<Status,string>={placed:'Chờ shop nhận đơn',accepted:'Shop đang chuẩn bị',sent:'Đang giao',done:'Đã nhận hàng',rejected:'Shop đã từ chối',canceled:'Đã hủy'};
const moveText:Record<Status,string>={placed:'',accepted:'Nhận đơn',sent:'Đã gửi hàng',done:'Đã giao xong',rejected:'Từ chối',canceled:'Hủy đơn'};
export function orderPage(frame:Frame,order:Order,token:string){
  const steps:Status[]=['placed','accepted','sent','done'],at=steps.indexOf(order.status),moves=buyerMoves[order.status]??[];
  const fresh=order.status==='placed',mail=order.recipient.email;
  return layout(frame,{title:'Đơn '+order.code,hidden:true,body:`<div class="wrap">${fresh?`<div class="thanks" role="status">${knitHeart}<h1 class="title">Đã đặt đơn <span class="lit">${esc(order.code)}</span></h1><p>${mail?`HeyCupie gửi thư xác nhận tới <b>${esc(mail)}</b>. Chưa thấy thì bạn xem cả mục thư rác nhé.`:statusText.placed}</p></div>`:
  `<h1 class="title">Đơn ${esc(order.code)}</h1><p style="margin-top:8px"><b>${statusText[order.status]}</b></p>`}
${at<0?'':`<ol class="track">${steps.map((status,index)=>`<li${index<=at?' class="on"':''}${index===at?' aria-current="step"':''}>${['Đã đặt','Shop nhận đơn','Đang giao','Đã nhận'][index]}</li>`).join('')}</ol>`}
<div class="split"><section class="panel"><h2>Giao tới</h2><p><b>${esc(order.recipient.name)}</b>, ${esc(order.recipient.phone)}<br>${esc(order.recipient.address)}${order.recipient.note?`<br><span class="muted">Ghi chú: ${esc(order.recipient.note)}</span>`:''}</p>${mail&&!fresh?`<p>HeyCupie gửi thư về đơn này tới <b>${esc(mail)}</b>.</p>`:''}
<p class="note">Lưu liên kết của trang này để xem lại đơn. Ai có liên kết cũng xem được, nên đừng chia sẻ. <button type="button" class="link" data-copy hidden>Chép liên kết</button></p>
${moves.map(move=>`<form method="post" action="/orders/${esc(token)}/${move==='done'?'received':'cancel'}"><button class="btn${move==='done'?'':' plain'}">${move==='done'?'Tôi đã nhận hàng':'Hủy đơn'}</button></form>`).join('')}</section>
<aside class="sum" aria-label="Sản phẩm trong đơn">${shots(order.lines)}${totals(order)}<p class="small muted">Trả tiền khi nhận hàng.</p></aside></div></div>`});
}
export const messagePage=(frame:Frame,title:string,text:string)=>layout(frame,{title,hidden:true,body:`<div class="wrap"><h1 class="title">${esc(title)}</h1><div class="empty"><p>${esc(text)}</p><a class="btn" href="/products">Xem sản phẩm</a></div></div>`});

// The shop's own back room.
export const signInPage=(frame:Frame,failed?:string)=>layout(frame,{title:'Quản lý shop',hidden:true,body:`<div class="wrap" style="max-width:440px"><h1 class="title">Quản lý shop</h1><form class="form" method="post" action="/admin/sign-in" style="margin-top:22px">${failed?`<p class="note bad" role="alert">${esc(failed)}</p>`:''}
<div class="field"><label for="password">Mật khẩu</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="200"></div><button class="btn">Đăng nhập</button></form></div>`});
const tabs=(on:'orders'|'products')=>`<div class="section-head" style="margin:34px 0 0"><h1 style="font-size:34px">Quản lý shop</h1><form method="post" action="/admin/sign-out"><button class="link">Đăng xuất</button></form></div>
<nav class="tabs" aria-label="Quản lý"><a href="/admin"${on==='orders'?' aria-current="page"':''}>Đơn hàng</a><a href="/admin/products"${on==='products'?' aria-current="page"':''}>Giá và tồn kho</a></nav>`;
export const ordersAdminPage=(frame:Frame,orders:Order[])=>layout(frame,{title:'Đơn hàng',hidden:true,body:`<div class="wrap">${tabs('orders')}${orders.length?`<div class="scroll"><table class="table"><thead><tr><th>Đơn</th><th>Sản phẩm</th><th>Người nhận</th><th>Tổng</th><th>Trạng thái</th></tr></thead><tbody>${orders.map(order=>`<tr><td><b>${esc(order.code)}</b><br><span class="muted small">${esc(order.createdAt.toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'}))}<br>${order.source==='showmeout'?'Từ ShowMeOut':'Vào thẳng web'}</span></td>
<td>${order.lines.map(line=>`${line.quantity} × ${esc(line.name)} <span class="muted">(${esc(variantText(line))})</span>`).join('<br>')}</td><td>${esc(order.recipient.name)}<br>${esc(order.recipient.phone)}${order.recipient.email?`<br>${esc(order.recipient.email)}`:''}<br>${esc(order.recipient.address)}${order.recipient.note?`<br><span class="muted">${esc(order.recipient.note)}</span>`:''}</td><td>${money(order.total)}</td>
<td>${statusText[order.status]}<div class="row" style="margin-top:8px">${(shopMoves[order.status]??[]).map(move=>`<form method="post" action="/admin/orders/${esc(order.code)}"><input type="hidden" name="to" value="${move}"><button class="btn small${move==='rejected'?' plain':''}">${moveText[move]}</button></form>`).join('')}</div></td></tr>`).join('')}</tbody></table></div>`:'<p class="empty">Chưa có đơn nào.</p>'}</div>`});
export const productsAdminPage=(frame:Frame,saved?:string)=>layout(frame,{title:'Giá và tồn kho',hidden:true,body:`<div class="wrap">${tabs('products')}<p class="muted" style="margin-bottom:18px">Thay đổi hiện ngay trên web này. ShowMeOut đọc cùng dữ liệu và cập nhật ở lần nhập kế tiếp.</p>${saved?`<p class="note good" role="status">Đã lưu ${esc(saved)}.</p>`:''}
<div class="scroll"><table class="table"><thead><tr><th>Sản phẩm</th><th>Màu, cỡ</th><th>Giá và tồn kho</th></tr></thead><tbody>${frame.catalog.products.flatMap(product=>product.offers.map(offer=>`<tr id="${esc(offer.id)}"><td>${esc(product.name)}</td><td>${esc(offer.colour)} · ${esc(sizeName(offer.size))}</td>
<td><form class="row" method="post" action="/admin/products"><input type="hidden" name="variant" value="${esc(offer.id)}"><input name="price" type="number" min="1000" step="1000" required value="${offer.price}" aria-label="Giá ${esc(product.name)}"><select name="stock" aria-label="Tồn kho ${esc(product.name)}"><option value="in"${offer.inStock?' selected':''}>Còn hàng</option><option value="out"${offer.inStock?'':' selected'}>Hết hàng</option></select><button class="btn small plain">Lưu</button></form></td></tr>`)).join('')}</tbody></table></div></div>`});
export const searchKey=(value:string)=>slug(value).replaceAll('-',' ');
