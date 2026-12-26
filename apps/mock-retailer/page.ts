import {createHash} from 'node:crypto';
import {checkoutScript} from '../../packages/contracts/place-picker.ts';
import {buyerLanguage,formatMoney,tr} from '../../packages/contracts/buyer-locale.ts';
import {defaultSeller} from '../../packages/contracts/commerce.ts';

// What every buyer page of the retailer is made of: the shell, the shop's name at the top, its items and its own terms.
export const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
// Every page of one checkout is branded with the shop (marketplace seller) the checkout belongs to.
export const shopName=(row?:{seller_name?:string|null}):string=>row?.seller_name||defaultSeller.name;
// A cart line carries its shop's name, for a cart of several shops. Under that shop's own heading the name says nothing new.
export const plainTitle=(title:string,shop:string)=>title.endsWith(' · '+shop)?title.slice(0,-shop.length-3):title;
const shopHeader=(shop:string,via?:string)=>`<div class="shop"><span class="mark" aria-hidden="true">${escape([...shop.trim()][0]?.toUpperCase()??'S')}</span><div><p class="shop-name">${escape(shop)}</p><p class="via">${via??(`${tr('Hosted checkout · ','Xác nhận tại shop · ')}${shop===defaultSeller.name?tr('synthetic demo store','shop mô phỏng'):tr(`sold by ${escape(shop)} on ShowMeOut demo retailer`,`shop ${escape(shop)} trên ShowMeOut`)}`)}</p></div></div>`;
// The shop's shipping, returns and contact text, on the page where the buyer decides. Folded away so it never pushes the
// confirm button down the page, and left out entirely when the shop has written nothing.
export const policySummary=(policies:{shipping:string;returns:string;contact:string;faq:{question:string;answer:string}[]},shop?:string)=>{
  const facts=([[tr('Delivery','Giao hàng'),'shipping'],[tr('Returns','Đổi trả'),'returns'],[tr('Contact','Liên hệ'),'contact']] as const)
    .map(([label,key])=>[label,String(policies[key]??'').trim()] as const).filter(([,text])=>text);
  if(!facts.length&&!policies.faq.length)return '';
  const questions=policies.faq.slice(0,10).map(entry=>`<details><summary>${escape(entry.question)}</summary><p>${escape(entry.answer)}</p></details>`).join('');
  return `<details class="shop-policies"><summary>${shop?tr('','Chính sách của ')+escape(shop)+tr('’s terms',''):tr('Shipping, returns and contact','Giao hàng, đổi trả và liên hệ')}</summary>`+
    facts.map(([label,text])=>`<div class="policy-fact"><h3>${label}</h3><p>${escape(text)}</p></div>`).join('')+
    (questions?`<div class="policy-questions"><h3>${tr('Questions this shop answers','Câu hỏi thường gặp')}</h3>${questions}</div>`:'')+
    `<p class="muted">${tr('Written by ','Nội dung do ')}${shop?escape(shop):tr('the shop','shop')}${tr('. Each shop on ShowMeOut sets its own delivery, returns and contact terms.',' cung cấp. Mỗi shop có chính sách giao hàng, đổi trả và liên hệ riêng.')}</p></details>`;
};
export const itemsSummary=(items:{title:string;quantity:number;unitPrice:number}[]=[])=>items.length?`<h2>${tr('Items from this shop','Sản phẩm của shop')}</h2><ul class="items">${items.map(line=>`<li><span>${escape(line.quantity)} × ${escape(line.title)}</span><span>${formatMoney(line.quantity*line.unitPrice,'VND',buyerLanguage())}</span></li>`).join('')}</ul>`:'';
// Manrope, the family the repository already carries for the shop website, in the three parts that Vietnamese and English need.
const fontParts={latin:'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext':'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
  vietnamese:'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB'};
export const fontFiles=new Set(Object.keys(fontParts).map(part=>`manrope-${part}.woff2`));
// The look of every buyer page is a market stall: a striped awning, a deep green front lit in mango, and goods on coloured cloth.
const shell=Object.entries(fontParts).map(([part,range])=>`@font-face{font-family:Manrope;font-weight:200 800;font-display:swap;src:url(/assets/fonts/manrope-${part}.woff2) format("woff2");unicode-range:${range}}`).join('')+`
[hidden]{display:none!important}
:root{color-scheme:light;--paper:#eef8f2;--surface:#fff;--ink:#0f3431;--muted:#4a6762;--line:#cde4d9;--field:#7fa398;--pine:#0a4a44;--pine-deep:#063430;--mango:#ffbe3d;--coral:#f4623f;--cta:#cf3a1a;--cta-deep:#ae2c10;--link:#0b6b60;--blue:var(--link);--butter:#fff3cf;--peach:#ffe9dd;--tag:#b3261e;--tag-bg:#ffece7;--ok:#137a52;--ok-bg:#d9f5e6;--soft:#e3f4eb;--yellow-soft:var(--butter);--ease:cubic-bezier(.23,1,.32,1)}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;color:var(--ink);font:500 16px/1.5 Manrope,"Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased;background:radial-gradient(700px 520px at 100% 420px,#ffe3cf,transparent 70%) no-repeat,radial-gradient(760px 620px at -6% 760px,#c9eedb,transparent 70%) no-repeat,var(--paper)}
.front{color:#fff;background:radial-gradient(520px 300px at 88% 110%,#f4623fb8,transparent 70%),radial-gradient(460px 280px at 62% -20%,#ffbe3d70,transparent 70%),radial-gradient(600px 380px at 0 100%,#138b74,transparent 70%),var(--pine);padding-bottom:58px}
.awning{height:25px;background:radial-gradient(14px 13px at 14px 12px,var(--coral) 97%,transparent) 0 0/56px 25px repeat-x,radial-gradient(14px 13px at 42px 12px,#fff3dc 97%,transparent) 0 0/56px 25px repeat-x,linear-gradient(90deg,var(--coral) 50%,#fff3dc 50%) 0 0/56px 12px repeat-x}
.wrap,main{width:min(100% - 32px,40rem);margin-inline:auto}.wide .wrap,.wide main{width:min(100% - 32px,68rem)}
main{position:relative;margin-top:-34px;padding-bottom:56px}
.bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px 32px;padding-top:14px}
.shop{display:flex;align-items:center;gap:12px;min-width:0}.shop>div{min-width:0}.mark{flex:none;display:grid;place-items:center;width:42px;height:42px;border-radius:13px;background:var(--mango);color:var(--pine-deep);font-size:21px;font-weight:800;transform:rotate(-5deg)}
.shop-name{margin:0;font-size:17px;line-height:1.3;font-weight:800;overflow-wrap:anywhere}.via{margin:0;font-size:13.5px;line-height:1.4;color:#cfeadf}
h1{font-size:clamp(28px,5vw,40px);line-height:1.18;font-weight:800;letter-spacing:-.035em;margin:18px 0 0;text-wrap:balance}.lead{margin:6px 0 0;color:#dff3ea;font-size:16px}
.steps{display:flex;gap:6px;list-style:none;margin:0;padding:0;font-size:14px;font-weight:700;color:#bfe0d3}.steps li{display:flex;align-items:center;gap:8px}.steps li+li::before{content:"";width:20px;height:2px;border-radius:2px;background:#ffffff4d;margin-right:2px}.steps i{flex:none;display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:#ffffff24;color:#fff;font-style:normal;font-size:14px;font-weight:800;line-height:1}.steps .past i{background:#ffffff;color:var(--ok)}.steps [aria-current]{color:#fff}.steps [aria-current] i{background:var(--mango);color:var(--pine-deep)}
h2{font-size:20px;line-height:1.3;font-weight:800;letter-spacing:-.02em;margin:30px 0 12px}h3{font-weight:800}strong{font-weight:800}
p{margin:10px 0}a{color:var(--link);font-weight:700;text-underline-offset:3px}.muted{color:var(--muted);font-size:14px}
:focus-visible{outline:3px solid var(--mango);outline-offset:3px;border-radius:8px}
form{margin:0}label{display:block;font-weight:700;font-size:14px;margin:0 0 6px}
input,textarea,select{display:block;width:100%;margin:0;padding:12px 15px;min-height:52px;font:inherit;font-weight:600;border-radius:14px;background:#fff;color:var(--ink);border:1.5px solid var(--line);transition:border-color 150ms ease,box-shadow 150ms ease,background-color 150ms ease}
textarea{resize:vertical;min-height:88px}input::placeholder,textarea::placeholder{color:#6b857f;font-weight:500;opacity:1}
input:focus,textarea:focus,select:focus{outline:0;border-color:var(--link);box-shadow:0 0 0 4px #12a58433}[aria-invalid=true]{border-color:var(--coral)!important;background:#fff7f4}
input:disabled{background:#f1f8f4;color:var(--muted);cursor:not-allowed}
button{display:block;width:100%;margin:20px 0 0;padding:14px 26px;min-height:54px;font:inherit;font-weight:800;border-radius:99px;background:var(--cta);color:#fff;border:0;cursor:pointer;touch-action:manipulation;box-shadow:0 10px 24px #cf3a1a47;transition:background-color 150ms ease,transform 160ms var(--ease),box-shadow 200ms ease,opacity 150ms ease}
button:active{transform:scale(.97)}button.secondary{background:#fff;color:var(--link);box-shadow:inset 0 0 0 2px var(--link)}form[data-sent] button{opacity:.6;cursor:progress}
@media(hover:hover) and (pointer:fine){button:hover{background:var(--cta-deep);box-shadow:0 14px 30px #cf3a1a59}button.secondary:hover{background:var(--soft);box-shadow:inset 0 0 0 2px var(--link)}input:hover:enabled,textarea:hover,select:hover{border-color:var(--field)}}
.card,.lone{background:var(--surface);border-radius:24px;padding:20px;margin:0 0 18px;box-shadow:0 1px 0 #0a4a4414,0 18px 44px #0a4a441f}.lone .card{background:var(--soft);border-radius:18px;padding:16px 18px;margin:16px 0;box-shadow:none}.lone>:first-child{margin-top:0}.lone>:last-child{margin-bottom:0}.form-grid{display:grid;gap:14px}.field{min-width:0}
.tag{font-weight:600;font-size:13px;margin-left:8px;color:var(--muted)}.tag.req{color:var(--tag)}
.shop-policies{background:var(--soft);border-radius:18px;margin:16px 0}.shop-policies>summary{cursor:pointer;min-height:50px;padding:10px 18px;font-weight:700;font-size:15px;list-style:none;display:flex;justify-content:space-between;align-items:center;gap:12px}
.shop-policies>summary::-webkit-details-marker{display:none}.shop-policies>summary::after{content:'Show';flex:none;font-size:14px;color:var(--link)}.shop-policies[open]>summary::after{content:'Hide'}html[lang=vi] .shop-policies>summary::after{content:'Xem'}html[lang=vi] .shop-policies[open]>summary::after{content:'Thu gọn'}
.policy-fact{padding:0 18px 12px}.policy-fact h3,.policy-questions h3{font-size:14px;margin:0 0 2px}.policy-fact p{margin:0;font-size:14px;white-space:pre-wrap;overflow-wrap:anywhere}.policy-questions{padding:0 18px}.policy-questions details{padding:8px 0;border-top:1px solid var(--line)}.policy-questions summary{cursor:pointer;font-size:14px;font-weight:700}.policy-questions details p{margin:6px 0 0;font-size:14px;color:var(--muted);white-space:pre-wrap}.shop-policies .muted{padding:0 18px 14px;margin:0}
.ledger{margin:8px 0 4px}.ledger div{display:flex;align-items:baseline;gap:16px;padding:6px 0}.ledger dt{flex:0 0 auto;color:var(--muted);font-size:15px}.ledger dd{flex:1;margin:0;text-align:right;overflow-wrap:anywhere;font-weight:700}
.recipient-facts{background:var(--butter);border-radius:20px;padding:12px 18px;margin:12px 0}.recipient-facts div{padding:4px 0}.recipient-facts dt{width:88px;font-size:14px}.recipient-facts dd{text-align:left}
.total{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 16px;margin:14px 0;padding:14px 20px;border-radius:18px;background:var(--pine);color:#fff}.total span{font-size:15px;font-weight:700}.total strong{font-size:27px;line-height:1.2;letter-spacing:-.03em;margin-left:auto;color:var(--mango)}
.items{list-style:none;margin:8px 0;padding:0}.items li{display:flex;justify-content:space-between;gap:16px;padding:10px 0;border-bottom:1px solid var(--line);font-weight:600}.items li span:first-child{overflow-wrap:anywhere;min-width:0}.items li span:last-child{white-space:nowrap}
.stamp{display:inline-block;border-radius:99px;padding:3px 12px;font-size:14px;font-weight:800;color:var(--ok);background:var(--ok-bg)}.mono{font-family:Consolas,Menlo,monospace;font-size:14px}
[role=alert]{position:relative;border-radius:18px;background:var(--tag-bg);box-shadow:inset 0 0 0 1.5px #f4623f66;color:#8d1f10;font-weight:700;padding:13px 16px 13px 50px;margin:0 0 14px}[role=alert]::before{content:"!";position:absolute;left:14px;top:12px;width:25px;height:25px;border-radius:50%;background:var(--coral);color:#fff;font-weight:800;line-height:25px;text-align:center}
.wrong{display:flex;gap:6px;color:var(--tag);font-size:13.5px;line-height:1.4;margin:6px 2px 0;font-weight:700}.wrong::before{content:"";flex:none;width:7px;height:7px;margin-top:6px;border-radius:50%;background:var(--coral)}
.toast{position:fixed;z-index:50;left:50%;top:18px;width:min(100% - 24px,30rem);translate:-50% 0;padding:15px 52px 16px 66px;border-radius:22px;background:var(--pine-deep);color:#fff;box-shadow:0 22px 60px #06343080;transition:opacity 240ms var(--ease),transform 240ms var(--ease)}.toast.off{opacity:0;transform:translateY(-18px);pointer-events:none}@starting-style{.toast{opacity:0;transform:translateY(-18px)}}
.toast::before{content:"!";position:absolute;left:16px;top:15px;width:36px;height:36px;border-radius:12px;background:var(--mango);color:var(--pine-deep);font-size:21px;font-weight:800;line-height:36px;text-align:center;transform:rotate(-5deg)}.toast strong{display:block;font-size:16px;line-height:1.4}.toast div{display:flex;flex-wrap:wrap;gap:7px;margin-top:9px}
.toast button{width:auto;min-width:0;min-height:34px;margin:0;padding:5px 13px;font-size:14px;font-weight:700;background:#ffffff1f;box-shadow:none}.toast .close{position:absolute;right:8px;top:8px;min-height:40px;width:40px;padding:0;font-size:22px;line-height:1;background:none}@media(hover:hover){.toast button:hover{background:#ffffff3d;box-shadow:none}}
.divider{display:flex;align-items:center;gap:12px;margin:24px 0;color:var(--muted);font-size:14px}.divider:before,.divider:after{content:"";flex:1;height:1px;background:var(--line)}.divider+h2{margin-top:0}.back{display:inline-block;margin-top:12px;padding:8px 0}
@media(min-width:700px){.card,.lone{padding:26px}.form-grid{grid-template-columns:1fr 1fr}.field.wide{grid-column:1/-1}button{width:auto;min-width:14rem}}
@media(max-width:699px){.toast{padding-left:62px}.toast div{flex-wrap:nowrap;overflow-x:auto;margin-right:-44px;padding-right:12px;scrollbar-width:none}.toast div button{flex:none}.front{padding-bottom:50px}.bar{gap:12px}h1{margin-top:14px}.steps{width:100%;justify-content:space-between;gap:4px;font-size:13px}.steps li{gap:6px}.steps li+li::before{display:none}.steps i{width:24px;height:24px;font-size:13px}}
@media(prefers-reduced-motion:no-preference){.lone{animation:lone 520ms var(--ease) backwards}@keyframes lone{from{opacity:0;transform:translateY(18px)}}.awning{animation:awning 900ms var(--ease) backwards;transform-origin:top}@keyframes awning{from{transform:scaleY(.2)}}}
@media(prefers-reduced-motion:reduce){button:active{transform:none}.toast,.toast.off{transform:none;transition:opacity 150ms}}`;
// lead: one line under the title. bar: what stands beside the shop's name. card: false when the body draws its own cards.
export const buyerScript=`<script src="/assets/checkout.js?v=${createHash('sha256').update(checkoutScript).digest('hex').slice(0,10)}" defer></script>`;
export const page=(title:string,body:string,shop:string=defaultSeller.name,via?:string,look:{lead?:string;bar?:string;mark?:string;wide?:boolean;card?:boolean}={})=>`<!doctype html><html lang="${buyerLanguage()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#f4623f"><title>${escape(title)} · ${escape(shop)}</title><style>${shell}</style></head><body${look.wide?' class="wide"':''}><header class="front"><div class="awning" aria-hidden="true"></div><div class="wrap"><div class="bar">${shopHeader(shop,via)}${look.bar??''}</div>${look.mark??''}<h1>${escape(title)}</h1>${look.lead?`<p class="lead">${look.lead}</p>`:''}</div></header><main>${look.card===false?body:`<div class="lone">${body}</div>`}</main></body></html>`;
// script: the page also runs ShowMeOut's own script file. It works without it. Nothing else is ever allowed to run.
export const secure=(reply:{header(name:string,value:string):unknown},script=false)=>{
  reply.header('cache-control','no-store');reply.header('referrer-policy','same-origin');
  reply.header('content-security-policy',`default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; ${script?"script-src 'self'; connect-src 'self'; ":''}form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
};
export const csrfInput=(csrf:string)=>`<input type="hidden" name="csrf" value="${escape(csrf)}">`;
