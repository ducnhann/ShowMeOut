import {createHash} from 'node:crypto';

// The shop's mark: hearts knitted into a jumper. Every stitch is one V, drawn from the chart below.
const chart=[
  '........................',
  '..##.##.........##.##...',
  '.#######.......#######..',
  '.#######.......#######..',
  '..#####...o.o...#####...',
  '...###...o.o.o...###....',
  '....#.....o.o.....#.....',
  '...........o............',
  '.o..o..o..o..o..o..o..o.',
  '........................'];
const stitch=(x:number,y:number)=>`M${x} ${y}l5.6 5.6v5.6l-5.6-5.6zM${x+12} ${y}l-5.6 5.6v5.6l5.6-5.6z`;
const threads={'.':'#8f1640','#':'#ffd3de','o':'#ffcf5c'} as const;
export const knit=`<svg xmlns="http://www.w3.org/2000/svg" width="288" height="60" viewBox="0 0 288 60"><rect width="288" height="60" fill="#6d0f30"/>`+
  Object.entries(threads).map(([mark,colour])=>`<path fill="${colour}" d="${chart.flatMap((row,y)=>[...row].flatMap((cell,x)=>cell===mark?[stitch(x*12,y*6),...(y===chart.length-1?[stitch(x*12,-6)]:[])]:[])).join('')}"/>`).join('')+'</svg>';
export const heart='<svg class="heart" viewBox="0 0 24 22" width="24" height="22" aria-hidden="true"><path fill="currentColor" d="M12 21.5 2.6 12.2A6.3 6.3 0 0 1 11.5 3.3l.5.5.5-.5a6.3 6.3 0 0 1 8.9 8.9z"/><path d="m6 8.6 3 3 3-3 3 3 3-3M9 13.6l3 3 3-3" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const ranges={latin:'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext':'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
  vietnamese:'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB'};
const faces=[['Baloo 2','baloo-2',700],['Be Vietnam Pro','be-vietnam-pro',400],['Be Vietnam Pro','be-vietnam-pro',600]] as const;
export const fontFiles=new Set(faces.flatMap(([,file,weight])=>Object.keys(ranges).map(part=>`${file}-${part}-${weight}.woff2`)));

export const css=faces.flatMap(([family,file,weight])=>Object.entries(ranges).map(([part,range])=>
  `@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url(/assets/${file}-${part}-${weight}.woff2) format("woff2");unicode-range:${range}}`)).join('')+`
:root{color-scheme:light;--ink:#2c1722;--muted:#745a67;--line:#ead9e1;--blush:#fcf0f4;--rose:#c81e59;--rose-deep:#8f1640;--leaf:#1a6f4d;--photo:#f2f3ee;--round:14px;--wide:1240px}
*{box-sizing:border-box}
html{scroll-padding-top:90px}
body{margin:0;background:#fff;color:var(--ink);font:16px/1.55 "Be Vietnam Pro",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
h1,h2,h3,.logo{font-family:"Baloo 2","Be Vietnam Pro",sans-serif;font-weight:700;line-height:1.15;margin:0;text-wrap:balance}
h2{font-size:28px}p{margin:0}a{color:inherit}img{display:block;max-width:100%}
button,input,textarea,select{font:inherit;color:inherit}
button{cursor:pointer}
:focus-visible{outline:3px solid var(--rose);outline-offset:3px;border-radius:6px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.skip{position:absolute;left:16px;top:-60px;background:#fff;padding:10px 14px;z-index:20}.skip:focus{top:10px}
.wrap{width:min(100% - 40px,var(--wide));margin-inline:auto}
.bar{background:var(--rose-deep);color:#fff;font-size:14px;text-align:center;padding:8px 16px}
.top{position:sticky;top:0;z-index:10;background:#fff;border-bottom:1px solid var(--line)}
.top .wrap{display:flex;align-items:center;gap:28px;min-height:72px}
.logo{display:inline-flex;align-items:center;gap:8px;font-size:27px;text-decoration:none;color:var(--rose-deep);line-height:1}
.logo .heart{color:var(--rose);width:28px;height:26px}
.nav{display:flex;gap:22px;flex:1;overflow-x:auto;scrollbar-width:none}
.nav a{text-decoration:none;white-space:nowrap;padding:8px 0;border-bottom:2px solid transparent}
.nav a:hover,.nav a[aria-current]{border-color:var(--rose)}
.search{display:flex;align-items:center;border:1px solid var(--line);border-radius:99px;background:var(--blush);padding-left:16px}
.search input{border:0;background:none;width:150px;height:44px;outline:0}
.search:focus-within{outline:3px solid var(--rose);outline-offset:2px}
.icon{display:inline-grid;place-items:center;width:44px;height:44px;border:0;background:none;border-radius:50%;position:relative;text-decoration:none}
.badge{position:absolute;top:2px;right:0;min-width:20px;height:20px;padding:0 5px;border-radius:99px;background:var(--rose);color:#fff;font-size:12px;font-weight:600;line-height:20px;text-align:center}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:52px;padding:0 28px;border-radius:99px;border:2px solid var(--ink);background:var(--ink);color:#fff;font-weight:600;text-decoration:none;text-align:center}
.btn:hover{background:var(--rose-deep);border-color:var(--rose-deep)}
.btn.plain{background:none;color:var(--ink)}.btn.plain:hover{background:var(--blush)}
.btn.light{background:#fff;border-color:#fff;color:var(--rose-deep)}.btn.light:hover{background:#ffd3de;border-color:#ffd3de}
.btn[disabled]{background:#eee6ea;border-color:#eee6ea;color:var(--muted);cursor:not-allowed}
.btn.small{min-height:44px;padding:0 18px;font-size:14px}
.link{border:0;background:none;padding:0;min-height:32px;text-decoration:underline;text-underline-offset:3px;color:var(--muted)}.link:hover{color:var(--rose)}
.hero{background:#8f1640 url(/assets/knit.svg) top center;color:#fff}
.hero .wrap{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);align-items:stretch;gap:0;padding-block:60px}
.hero-text{background:var(--rose-deep);padding:clamp(24px,4vw,52px);border-radius:var(--round) 0 0 var(--round);display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:18px}
.hero h1{font-size:clamp(38px,5vw,62px);line-height:1.04}
.hero p{max-width:38ch;color:#ffe6ec}
.hero-photos{display:grid;grid-template-columns:repeat(2,1fr);background:var(--photo);border-radius:0 var(--round) var(--round) 0;overflow:hidden}
.hero-photos a{aspect-ratio:1}.hero-photos img{width:100%;height:100%;object-fit:cover}
main{padding-bottom:72px}
.section{margin-top:52px}
.section-head{display:flex;align-items:baseline;justify-content:space-between;gap:16px;margin-bottom:20px}
.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:32px 20px;list-style:none;margin:0;padding:0}
.card{position:relative;display:flex;flex-direction:column;gap:6px}
.card a{text-decoration:none}.card a::after{content:"";position:absolute;inset:0}
.shot{aspect-ratio:4/5;background:var(--photo);border-radius:var(--round);overflow:hidden;margin-bottom:6px}
.shot img{width:100%;height:100%;object-fit:cover;transition:transform .35s}
@media(hover:hover){.card:hover .shot img{transform:scale(1.035)}}
.card h3{font:600 16px/1.35 "Be Vietnam Pro",sans-serif}
.dots{display:flex;gap:6px}.dot{width:14px;height:14px;border-radius:50%;background:var(--c);box-shadow:inset 0 0 0 1px rgba(44,23,34,.22)}
.price{font-weight:600;font-variant-numeric:tabular-nums}
.muted{color:var(--muted)}.small{font-size:14px}
.crumbs{font-size:14px;color:var(--muted);padding:18px 0}.crumbs a:hover{color:var(--rose)}
.product{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(320px,1fr);gap:48px;align-items:start}
.photos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;list-style:none;margin:0;padding:0}
.photos li{aspect-ratio:3/4;background:var(--photo);position:relative}
.photos li:first-child:nth-last-child(odd){grid-column:1/-1;aspect-ratio:4/3.4}
.photos img{width:100%;height:100%;object-fit:cover}.photos li:first-child:nth-last-child(odd) img{object-fit:contain}
.photos span{position:absolute;left:12px;bottom:12px;background:#fff;border-radius:99px;padding:4px 12px;font-size:13px}
.buy{position:sticky;top:96px;display:grid;gap:22px}
.buy h1{font-size:34px}
.choice{border:0;margin:0;padding:0}.choice legend{padding:0;margin-bottom:10px;color:var(--muted);font-size:15px}.choice legend b{color:var(--ink);font-weight:600}
.row{display:flex;flex-wrap:wrap;gap:12px}
.swatch{width:46px;height:46px;border-radius:50%;background:var(--c);box-shadow:inset 0 0 0 1px rgba(44,23,34,.25)}
.swatch[aria-current]{outline:2px solid var(--ink);outline-offset:4px}
.swatch:focus-visible{outline:3px solid var(--rose);outline-offset:4px;border-radius:50%}
.size{min-width:52px;height:48px;padding:0 14px;display:grid;place-items:center;border:1px solid var(--ink);border-radius:10px;text-decoration:none;font-weight:600}
.size:hover{background:var(--blush)}.size[aria-current]{background:var(--ink);color:#fff}
.size.out{color:var(--muted);border-color:var(--line);text-decoration:line-through}.size.out[aria-current]{background:#eee6ea;color:var(--ink)}
.price-row{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px}.price-row .price{font:700 34px/1 "Baloo 2",sans-serif;color:var(--rose-deep)}
.act{display:grid;grid-template-columns:auto 1fr;gap:12px}.act .wide{grid-column:1/-1}
.step{display:inline-flex;align-items:center;background:var(--blush);border-radius:99px}
.step button{width:48px;height:52px;border:0;background:none;font-size:22px;line-height:1;border-radius:50%}
.step input{width:44px;border:0;background:none;text-align:center;font-weight:600;appearance:textfield;-moz-appearance:textfield}.step input::-webkit-inner-spin-button{appearance:none;margin:0}
.stock{font-size:14px;color:var(--leaf);font-weight:600}.stock.out{color:var(--rose)}
.facts{border-top:1px solid var(--line)}.facts details{border-bottom:1px solid var(--line)}
.facts summary{padding:16px 0;font-weight:600;cursor:pointer}.facts details>div{padding:0 0 18px;display:grid;gap:8px;color:var(--muted)}
.note{background:var(--blush);border-radius:var(--round);padding:14px 18px;font-size:15px}
.note.good{background:#e6f4ec;color:#0f4a32;display:flex;flex-wrap:wrap;gap:6px 18px;align-items:center;justify-content:space-between}
.note.bad{background:#ffe3e3;color:#7c1020}
.split{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(300px,1fr);gap:48px;align-items:start;margin-top:26px}
.title{font-size:38px;padding-top:34px}
.lines{list-style:none;margin:0;padding:0}.line{display:grid;grid-template-columns:96px minmax(0,1fr) auto;gap:18px;padding:18px 0;border-bottom:1px solid var(--line)}
.line img{width:96px;height:116px;object-fit:cover;border-radius:10px;background:var(--photo)}
.line .grow{display:grid;gap:6px;align-content:start;justify-items:start}.line .price{text-align:right}
.line .step button{height:40px;width:40px}.line .step input{width:36px}
.sum{background:var(--blush);border-radius:var(--round);padding:26px;display:grid;gap:14px}
.sum dl{margin:0;display:grid;gap:10px}.sum dl div{display:flex;justify-content:space-between;gap:16px}.sum dd{margin:0;font-variant-numeric:tabular-nums}
.sum .total{border-top:1px solid #ecc9d6;padding-top:14px;font-weight:600;font-size:20px}
.mini{list-style:none;margin:0;padding:0;display:grid;gap:12px;font-size:15px}.mini li{display:flex;justify-content:space-between;gap:14px}
.form{display:grid;gap:18px}.field{display:grid;gap:6px}.field label{font-weight:600;font-size:15px}
.field input,.field textarea{width:100%;border:1px solid #bfa5b1;border-radius:10px;padding:13px 14px;background:#fff}.field textarea{min-height:92px;resize:vertical}
.field [aria-invalid=true]{border-color:#b3122f;box-shadow:0 0 0 1px #b3122f}.field .err{color:#a30f2a;font-size:14px}
.track{display:grid;grid-template-columns:repeat(4,1fr);list-style:none;margin:26px 0;padding:0;gap:6px}
.track li{border-top:5px solid var(--line);padding-top:10px;font-size:15px;color:var(--muted)}.track li.on{border-color:var(--rose);color:var(--ink);font-weight:600}
.empty{padding:56px 0;display:grid;justify-items:start;gap:16px}
.foot{background:var(--blush);padding:40px 0;font-size:15px}.foot .wrap{display:grid;grid-template-columns:1.3fr 1fr 1fr;gap:32px}.foot h2{font-size:18px;margin-bottom:8px}.foot ul{list-style:none;margin:0;padding:0;display:grid;gap:4px}
.table{width:100%;border-collapse:collapse;font-size:15px}.table th{text-align:left;font-weight:600;color:var(--muted);font-size:14px}.table th,.table td{padding:12px 14px 12px 0;border-bottom:1px solid var(--line);vertical-align:top}
.scroll{overflow-x:auto}
/* On a phone each order or product is one block, so its buttons are never scrolled out of view. */
@media(max-width:640px){.table thead{display:none}.table tr{display:block;padding:14px 0;border-bottom:1px solid var(--line)}.table td{display:block;padding:3px 0;border:0}}
.table input,.table select{border:1px solid #bfa5b1;border-radius:8px;padding:8px 10px;background:#fff}.table input{width:120px}
.tabs{display:flex;gap:22px;margin:18px 0 26px;border-bottom:1px solid var(--line)}.tabs a{padding:10px 0;text-decoration:none;border-bottom:3px solid transparent}.tabs a[aria-current]{border-color:var(--rose);font-weight:600}
@media(max-width:960px){.product,.split{grid-template-columns:minmax(0,1fr);gap:28px}.buy{position:static}.grid{grid-template-columns:repeat(3,minmax(0,1fr))}.hero .wrap{grid-template-columns:1fr;padding-block:20px}.hero-text{border-radius:var(--round) var(--round) 0 0}.hero-photos{border-radius:0 0 var(--round) var(--round);grid-template-columns:repeat(4,1fr)}}
@media(max-width:720px){.wrap{width:min(100% - 32px,var(--wide))}.top .wrap{flex-wrap:wrap;gap:0 10px;padding-block:8px;min-height:0}.logo{flex:none;font-size:22px}.nav{order:3;flex:0 0 100%;gap:20px}.search{flex:1;min-width:0}.search input{width:100%;min-width:0;height:42px}
  .grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:24px 14px}.hero-photos{grid-template-columns:repeat(2,1fr)}
  .photos{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;margin-inline:-16px;padding-inline:16px;scroll-padding-inline:16px}.photos li,.photos li:first-child:nth-last-child(odd){flex:0 0 84%;aspect-ratio:3/4;scroll-snap-align:start}.photos li:only-child{flex-basis:100%}
  .photos li:first-child:nth-last-child(odd) img{object-fit:cover}
  .line{grid-template-columns:80px minmax(0,1fr)}.line img{width:80px;height:98px}.line .price{grid-column:2;text-align:left}.foot .wrap{grid-template-columns:1fr}.title{font-size:32px;padding-top:24px}.track{grid-template-columns:repeat(2,1fr)}.section{margin-top:40px}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}`;

// Everything works without this. It keeps the page in place while a colour or size is picked, and runs the quantity buttons.
export const js=`(()=>{
const swap=async(url,keep)=>{const reply=await fetch(url,{headers:{accept:'text/html'}});if(!reply.ok)throw 0;
  const page=new DOMParser().parseFromString(await reply.text(),'text/html'),next=page.getElementById('product'),now=document.getElementById('product');
  if(!next||!now)throw 0;now.replaceWith(next);document.title=page.title;history.replaceState(null,'',url);
  if(keep)next.querySelector('[data-pick="'+keep+'"][aria-current]')?.focus({preventScroll:true})};
document.addEventListener('click',event=>{
  const pick=event.target.closest('a[data-pick]');
  if(pick&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&event.button===0){event.preventDefault();swap(pick.href,pick.dataset.pick).catch(()=>{location.href=pick.href});return}
  const step=event.target.closest('[data-step]');if(!step)return;
  const input=step.parentElement.querySelector('input'),value=Math.min(+input.max,Math.max(+input.min,(+input.value||1)+ +step.dataset.step));
  if(value===+input.value)return;input.value=value;input.dispatchEvent(new Event('change',{bubbles:true}))});
document.addEventListener('change',event=>{if(event.target.matches('[data-save]'))event.target.form.requestSubmit()});
document.addEventListener('submit',event=>{const form=event.target;if(form.dataset.sent){event.preventDefault();return}if(form.matches('[data-once]'))form.dataset.sent='1'});
addEventListener('pageshow',()=>document.querySelectorAll('[data-sent]').forEach(form=>delete form.dataset.sent));
document.querySelectorAll('[data-copy]').forEach(button=>{button.hidden=false;button.addEventListener('click',()=>navigator.clipboard.writeText(location.href).then(()=>{button.textContent='Đã chép liên kết'}))});
})();`;
const version=(text:string)=>createHash('sha256').update(text).digest('hex').slice(0,10);
export const cssFile=`site-${version(css+knit)}.css`,jsFile=`site-${version(js)}.js`;
