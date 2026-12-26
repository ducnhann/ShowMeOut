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
const threads={'.':'#2b2145','#':'#e8743b','o':'#ffb36b'} as const;
export const knit=`<svg xmlns="http://www.w3.org/2000/svg" width="288" height="60" viewBox="0 0 288 60"><rect width="288" height="60" fill="#1a1430"/>`+
  Object.entries(threads).map(([mark,colour])=>`<path fill="${colour}" d="${chart.flatMap((row,y)=>[...row].flatMap((cell,x)=>cell===mark?[stitch(x*12,y*6),...(y===chart.length-1?[stitch(x*12,-6)]:[])]:[])).join('')}"/>`).join('')+'</svg>';
// The first heart of the pattern, knitted row by row when an order is placed.
const heartRows=chart.slice(1,7).map(row=>row.slice(1,8));
export const knitHeart=`<svg class="knit-heart" viewBox="-2 -2 88 66" aria-hidden="true">${heartRows.map((row,y)=>`<path style="--row:${heartRows.length-1-y}" fill="${y%2?'#ffb36b':'#e8743b'}" d="${[...row].flatMap((cell,x)=>cell==='#'?[stitch(x*12,y*10)]:[]).join('')}"/>`).join('')}</svg>`;
export const heart='<svg class="heart" viewBox="0 0 24 22" width="24" height="22" aria-hidden="true"><path fill="currentColor" d="M12 21.5 2.6 12.2A6.3 6.3 0 0 1 11.5 3.3l.5.5.5-.5a6.3 6.3 0 0 1 8.9 8.9z"/><path d="m6 8.6 3 3 3-3 3 3 3-3M9 13.6l3 3 3-3" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const ranges={latin:'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext':'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
  vietnamese:'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB'};
const faces=[['Manrope','manrope','200 800'],['JetBrains Mono','jetbrains-mono','500']] as const;
export const fontFiles=new Set(faces.flatMap(([,file])=>Object.keys(ranges).map(part=>`${file}-${part}.woff2`)));

// Night plum, lit in orange from the top right. Photographs keep their own light ground, so a product's colour is never tinted.
export const css=faces.flatMap(([family,file,weight])=>Object.entries(ranges).map(([part,range])=>
  `@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url(/assets/${file}-${part}.woff2) format("woff2");unicode-range:${range}}`)).join('')+`
:root{color-scheme:dark;--night:#120f1f;--plum:#251c3a;--orange:#e8743b;--amber:#ffb36b;--peach:#ffd7a8;--ink:#fff3e6;--muted:#c9b6b0;--line:rgba(255,215,168,.14);--edge:rgba(255,215,168,.34);--card:rgba(37,28,58,.55);--field:rgba(18,15,31,.72);--photo:#f2f3ee;--good:#9fe0b8;--bad:#ffb0a6;--glow:linear-gradient(120deg,var(--peach),var(--amber));--round:22px;--wide:1180px}
*{box-sizing:border-box}
html{scroll-padding-top:110px;background:var(--night)}
body{margin:0;padding-top:16px;overflow-x:clip;min-height:100vh;color:var(--ink);font:16px/1.6 Manrope,system-ui,sans-serif;-webkit-font-smoothing:antialiased;
  background:linear-gradient(rgba(255,215,168,.028) 1px,transparent 1px) 0 0/48px 48px,linear-gradient(90deg,rgba(255,215,168,.028) 1px,transparent 1px) 0 0/48px 48px,radial-gradient(900px 620px at 88% -80px,rgba(232,116,59,.34),transparent 70%) no-repeat,radial-gradient(820px 640px at -8% 420px,rgba(112,72,190,.3),transparent 70%) no-repeat}
h1,h2,h3{font-weight:800;line-height:1.18;letter-spacing:-.025em;margin:0;text-wrap:balance}
h2{font-size:30px}p{margin:0}a{color:inherit}img{display:block;max-width:100%}
button,input,textarea,select{font:inherit;color:inherit}
button{cursor:pointer}
:focus-visible{outline:3px solid var(--amber);outline-offset:3px;border-radius:8px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.skip{position:absolute;left:16px;top:-60px;background:var(--peach);color:var(--night);padding:10px 14px;border-radius:10px;z-index:20}.skip:focus{top:10px}
.wrap{width:min(100% - 48px,var(--wide));margin-inline:auto}
.lit{background:linear-gradient(100deg,var(--peach),var(--amber) 45%,var(--orange));-webkit-background-clip:text;background-clip:text;color:transparent}

.top{position:sticky;top:16px;z-index:10;width:min(100% - 32px,1080px);margin:0 auto;display:flex;align-items:center;gap:8px;min-height:60px;padding:7px 8px 7px 24px;border:1px solid var(--line);border-radius:99px;background:rgba(24,19,41,.78);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);box-shadow:0 14px 40px rgba(0,0,0,.35)}
.logo{font-size:19px;font-weight:600;letter-spacing:.04em;text-decoration:none;line-height:1}.logo b{font-weight:800;color:var(--amber)}
.nav{display:flex;gap:2px;flex:1;justify-content:center}
.nav a{text-decoration:none;white-space:nowrap;font-size:15px;font-weight:600;color:var(--muted);padding:10px 14px;border-radius:99px;transition:background .2s,color .2s}
.nav a:hover{color:var(--ink);background:rgba(255,215,168,.08)}.nav a[aria-current]{color:var(--night);background:var(--glow)}
.search{display:flex;align-items:center;border:1px solid var(--line);border-radius:99px;background:var(--field);padding-left:16px}
.search input{border:0;background:none;width:116px;height:42px;outline:0;font-size:15px}.search input::placeholder{color:var(--muted);opacity:1}
.search:focus-within{outline:3px solid var(--amber);outline-offset:2px}
.icon{display:inline-grid;place-items:center;flex:none;width:44px;height:44px;border:0;background:none;border-radius:50%;position:relative;text-decoration:none}.icon:hover{background:rgba(255,215,168,.1)}
.badge{position:absolute;top:0;right:-2px;min-width:20px;height:20px;padding:0 5px;border-radius:99px;background:var(--amber);color:var(--night);font-size:12px;font-weight:800;line-height:20px;text-align:center}
.burger{display:none}
.menu{position:fixed;inset:88px 16px auto;width:auto;margin:0;border:1px solid var(--line);border-radius:var(--round);background:#1b152d;color:var(--ink);padding:18px;box-shadow:0 24px 60px rgba(0,0,0,.5)}
.menu .nav{display:grid;justify-content:stretch;margin-top:12px}.menu .nav a{font-size:18px;padding:12px 16px}.menu .search input{flex:1;min-width:0;height:48px;font-size:16px}

.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:52px;padding:0 28px;border-radius:99px;border:1px solid transparent;background:var(--glow) border-box;color:#22132b;font-weight:800;text-decoration:none;text-align:center;box-shadow:0 10px 28px rgba(232,116,59,.26);transition:transform .2s,box-shadow .2s,border-color .2s}
.btn:hover{transform:translateY(-2px);box-shadow:0 14px 34px rgba(232,116,59,.42)}
.btn.plain{background:rgba(255,215,168,.05);border-color:var(--edge);color:var(--ink);box-shadow:none}.btn.plain:hover{border-color:var(--amber)}
.btn[disabled]{background:var(--plum);color:var(--muted);box-shadow:none;transform:none;cursor:not-allowed}
.btn.small{min-height:44px;padding:0 18px;font-size:14px}
.link{border:0;background:none;padding:0;min-height:32px;text-decoration:underline;text-underline-offset:3px;color:var(--muted)}.link:hover{color:var(--amber)}

.hero{display:grid;grid-template-columns:minmax(0,1.08fr) minmax(0,1fr);align-items:center;gap:40px;padding-block:72px 84px}
.hero h1{font-size:clamp(42px,5.7vw,70px);line-height:1.14;letter-spacing:-.04em}
.hero-text{display:grid;grid-template-columns:minmax(0,1fr);gap:24px;justify-items:start}.hero-text>p{max-width:44ch;color:var(--muted);font-size:18px}
.hero-text .typing{font:500 16px/1.6 "JetBrains Mono",monospace;color:var(--peach);min-height:1.6em}.typing::after{content:"";display:inline-block;width:9px;height:1.1em;margin-left:4px;vertical-align:-.16em;background:var(--amber);animation:blink 1.1s steps(1) infinite}
.ring{position:relative;width:min(100%,430px);aspect-ratio:1;margin-inline:auto}
.ring::before{content:"";position:absolute;inset:0;border-radius:50%;background:conic-gradient(from 0deg,var(--orange),var(--peach),rgba(112,72,190,.7),var(--amber),var(--orange));animation:turn 14s linear infinite}
.ring::after{content:"";position:absolute;inset:-34px;z-index:-1;border-radius:50%;background:radial-gradient(closest-side,rgba(232,116,59,.5),transparent)}
.ring>img{position:absolute;inset:10px;width:calc(100% - 20px);height:calc(100% - 20px);object-fit:cover;border-radius:50%;border:8px solid var(--night);background:var(--photo)}
.chip{position:absolute;display:flex;align-items:center;gap:10px;padding:8px 18px 8px 8px;border:1px solid var(--edge);border-radius:99px;background:rgba(27,21,45,.92);text-decoration:none;font-size:14px;font-weight:700;line-height:1.35;box-shadow:0 14px 34px rgba(0,0,0,.4);animation:float 6s ease-in-out infinite}
.chip:hover{border-color:var(--amber)}.chip img{width:44px;height:44px;border-radius:50%;object-fit:cover}.chip span{display:grid}.chip small{font-size:13px;font-weight:600;color:var(--amber)}
.chip:nth-of-type(1){top:7%;left:-7%}.chip:nth-of-type(2){top:45%;right:-9%;animation-delay:-2s}.chip:nth-of-type(3){bottom:4%;left:1%;animation-delay:-4s}
@keyframes turn{to{transform:rotate(1turn)}}@keyframes float{50%{transform:translateY(-10px)}}@keyframes blink{50%{opacity:0}}@keyframes run{to{transform:translateX(-50%)}}
.strip{overflow:hidden;border-block:1px solid var(--line);background:rgba(37,28,58,.4);padding:16px 0}
.strip div{display:flex;width:max-content;animation:run 34s linear infinite}.strip:hover div{animation-play-state:paused}
.strip ul{display:flex;list-style:none;margin:0;padding:0;font-weight:700;font-size:15px}.strip li{white-space:nowrap;padding:0 26px;position:relative}.strip li::after{content:"";position:absolute;right:-4px;top:50%;width:8px;height:8px;margin-top:-4px;border-radius:50%;background:var(--orange)}

main{padding-bottom:88px;min-height:52vh}
.section{padding-top:72px}
.section>h2,.center{text-align:center}
.pills{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin:24px 0 34px}
.pills a{padding:10px 20px;border:1px solid var(--line);border-radius:99px;text-decoration:none;font-weight:700;font-size:15px;color:var(--muted);transition:border-color .2s,color .2s}
.pills a:hover{border-color:var(--amber);color:var(--ink)}.pills a[aria-current]{background:var(--glow);border-color:transparent;color:#22132b}
/* Flex, not grid: a last row that is not full sits in the middle. */
.grid{--n:4;--gap:20px;display:flex;flex-wrap:wrap;justify-content:center;gap:var(--gap);list-style:none;margin:0;padding:0}
.card{position:relative;flex:0 0 calc((100% - var(--gap)*(var(--n) - 1))/var(--n));display:flex;flex-direction:column;gap:6px;padding:10px 10px 18px;border:1px solid var(--line);border-radius:var(--round);background:var(--card);transition:transform .25s,border-color .25s,box-shadow .25s,opacity .5s}
.card[hidden]{display:none}.card>:not(.shot){margin-inline:8px}
.card a{text-decoration:none}.card a::after{content:"";position:absolute;inset:0;border-radius:var(--round)}
.shot{aspect-ratio:4/5;background:var(--photo);border-radius:14px;overflow:hidden;margin-bottom:8px}
.shot img{width:100%;height:100%;object-fit:cover}
@media(hover:hover){.card:hover{transform:translateY(-6px);border-color:var(--edge);box-shadow:0 22px 44px rgba(0,0,0,.38)}}
.card.wait{opacity:0;transform:translateY(20px)}
.card h3{font-size:16px;font-weight:700;letter-spacing:-.01em;line-height:1.4}
.dots{display:flex;gap:6px}.dot{width:14px;height:14px;border-radius:50%;background:var(--c);box-shadow:0 0 0 1px rgba(255,243,230,.35)}
.price{font-weight:800;font-variant-numeric:tabular-nums;color:var(--amber)}
.muted{color:var(--muted)}.small{font-size:14px}
.crumbs{font-size:14px;color:var(--muted);padding:34px 0 20px}.crumbs a:hover{color:var(--amber)}
.product{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(340px,1fr);gap:36px;align-items:start}
.photos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;list-style:none;margin:0;padding:0}
.photos li{aspect-ratio:3/4;background:var(--photo);position:relative;border-radius:var(--round);overflow:hidden}
.photos li:first-child:nth-last-child(odd){grid-column:1/-1;aspect-ratio:4/3.4}
.photos img{width:100%;height:100%;object-fit:cover}.photos li:first-child:nth-last-child(odd) img{object-fit:contain}
.photos span{position:absolute;left:12px;bottom:12px;background:rgba(18,15,31,.84);border-radius:99px;padding:4px 14px;font-size:13px;font-weight:700}
.buy{position:sticky;top:100px;display:grid;gap:22px;padding:28px;border:1px solid var(--line);border-radius:var(--round);background:var(--card)}
.buy h1{font-size:32px}
.choice{border:0;margin:0;padding:0}.choice legend{padding:0;margin-bottom:12px;color:var(--muted);font-size:15px}.choice legend b{color:var(--ink);font-weight:700}
.row{display:flex;flex-wrap:wrap;gap:12px}
.swatch{width:44px;height:44px;border-radius:50%;background:var(--c);box-shadow:inset 0 0 0 1px rgba(255,243,230,.3)}
.swatch[aria-current]{outline:2px solid var(--amber);outline-offset:4px}
.swatch:focus-visible{outline:3px solid var(--ink);outline-offset:4px;border-radius:50%}
.size{min-width:52px;height:46px;padding:0 16px;display:grid;place-items:center;border:1px solid var(--edge);border-radius:99px;text-decoration:none;font-weight:700}
.size:hover{border-color:var(--amber)}.size[aria-current]{background:var(--glow);border-color:transparent;color:#22132b}
.size.out{color:var(--muted);border-color:var(--line);text-decoration:line-through}.size.out[aria-current]{background:var(--plum);color:var(--ink)}
.price-row{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px}.price-row .price{font-size:34px;line-height:1.1;letter-spacing:-.03em}
.act{display:grid;grid-template-columns:auto 1fr;gap:12px}.act .wide{grid-column:1/-1}
.step{display:inline-flex;align-items:center;background:var(--field);border:1px solid var(--line);border-radius:99px}
.step button{width:44px;height:50px;border:0;background:none;font-size:22px;line-height:1;border-radius:50%}.step button:hover{color:var(--amber)}
.step input{width:40px;border:0;background:none;text-align:center;font-weight:700;appearance:textfield;-moz-appearance:textfield}.step input::-webkit-inner-spin-button{appearance:none;margin:0}
.stock{font-size:14px;color:var(--good);font-weight:700}.stock.out{color:var(--bad)}
.facts{border-top:1px solid var(--line)}.facts details{border-bottom:1px solid var(--line)}.facts details:last-child{border:0}
.facts summary{padding:16px 0;font-weight:700;cursor:pointer}.facts details>div{padding:0 0 18px;display:grid;gap:8px;color:var(--muted)}
.note{background:rgba(255,215,168,.08);border:1px solid var(--line);border-radius:16px;padding:14px 18px;font-size:15px}
.note.good{background:rgba(110,210,150,.12);border-color:rgba(159,224,184,.32);color:#d3f5df;display:flex;flex-wrap:wrap;gap:6px 18px;align-items:center;justify-content:space-between}
.note.bad{background:rgba(255,110,90,.13);border-color:rgba(255,176,166,.4);color:#ffd9d3}
.split{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(300px,1fr);gap:36px;align-items:start;margin-top:28px}
.title{font-size:40px;padding-top:52px}
.lines{list-style:none;margin:0;padding:0;display:grid;gap:12px}.line{display:grid;grid-template-columns:96px minmax(0,1fr) auto;gap:18px;padding:14px 20px 14px 14px;border:1px solid var(--line);border-radius:var(--round);background:var(--card)}
.line img{width:96px;height:116px;object-fit:cover;border-radius:14px;background:var(--photo)}.line a{text-decoration:none}.line a:hover{color:var(--amber)}
.line .grow{display:grid;gap:6px;align-content:start;justify-items:start}.line .price{text-align:right}
.line .step button{height:40px;width:40px}.line .step input{width:34px}
.sum{background:var(--card);border:1px solid var(--line);border-radius:var(--round);padding:26px;display:grid;gap:14px}
.sum dl{margin:0;display:grid;gap:10px}.sum dl div{display:flex;justify-content:space-between;gap:16px}.sum dd{margin:0;font-variant-numeric:tabular-nums}
.sum .total{border-top:1px solid var(--edge);padding-top:14px;font-weight:800;font-size:20px}.sum .total dd{color:var(--amber)}
.mini{list-style:none;margin:0;padding:0;display:grid;gap:12px;font-size:15px}.mini li{display:flex;justify-content:space-between;gap:14px}
.form{display:grid;gap:18px}.field{display:grid;gap:6px}.field label{font-weight:700;font-size:15px}
.field input,.field textarea{width:100%;border:1px solid rgba(255,215,168,.42);border-radius:14px;padding:13px 16px;background:var(--field)}.field textarea{min-height:92px;resize:vertical}
.field [aria-invalid=true]{border-color:var(--bad);box-shadow:0 0 0 1px var(--bad)}.field .err{color:var(--bad);font-size:14px}
.track{display:grid;grid-template-columns:repeat(4,1fr);list-style:none;margin:32px 0;padding:0}
.track li{position:relative;padding:38px 8px 0 0;font-size:15px;line-height:1.35;color:var(--muted)}.track li::before{content:"";position:absolute;left:0;top:0;width:28px;height:28px;border-radius:50%;background:var(--plum);box-shadow:inset 0 0 0 2px var(--edge)}
.track li+li::after{content:"";position:absolute;right:100%;top:12px;width:calc(100% - 40px);margin-right:6px;height:4px;border-radius:4px;background:var(--plum)}
.track li.on{color:var(--ink);font-weight:700}.track li.on::before{background:var(--glow);box-shadow:none}.track li.on+li.on::after{background:var(--glow)}.track li[aria-current]::before{box-shadow:0 0 0 6px rgba(232,116,59,.28)}
.panel{display:grid;gap:18px;padding:26px;border:1px solid var(--line);border-radius:var(--round);background:var(--card)}.panel h2{font-size:20px}
/* The label rests inside its box, beside a drawing of what goes in. */
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}
.field.in{position:relative}.field.in>svg{position:absolute;left:17px;top:20px;width:24px;height:24px;color:var(--amber);pointer-events:none;transition:transform .25s}.field.in:focus-within>svg{transform:scale(1.14) rotate(-6deg)}
.field.in>label{position:absolute;left:55px;right:14px;top:9px;font-size:13px;line-height:18px;font-weight:600;color:var(--muted);pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.field.in:focus-within>label{color:var(--amber)}
.field.in input,.field.in textarea{padding:29px 16px 9px 55px;min-height:64px;border-radius:18px;font-weight:600;transition:border-color .2s,box-shadow .2s,background .2s}.field.in textarea{min-height:92px}.field.in ::placeholder{color:#a08f98;font-weight:500;opacity:1}
.field.in input:hover,.field.in textarea:hover{border-color:rgba(255,215,168,.7)}.field.in input:focus,.field.in textarea:focus{outline:0;border-color:var(--amber);box-shadow:0 0 0 4px rgba(255,179,107,.2);background:#1b152d}
.field.in input:-webkit-autofill{-webkit-text-fill-color:var(--ink);box-shadow:inset 0 0 0 80px #2a2042}
.field .err{display:flex;gap:8px;align-items:baseline;font-weight:700}.field .err::before{content:"";flex:none;width:7px;height:7px;border-radius:50%;background:var(--bad);transform:translateY(-2px)}.hint{font-size:14px;color:var(--muted)}
.pay{display:flex;align-items:center;gap:14px;padding:14px 18px;border:1px solid var(--edge);border-radius:18px;background:rgba(255,179,107,.09);line-height:1.4}.pay svg{flex:none;width:30px;height:30px;color:var(--amber)}.pay small{display:block;font-size:14px;color:var(--muted)}
.btn.send{min-height:60px;font-size:17px;position:relative;overflow:hidden}.btn.send::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 35%,rgba(255,255,255,.55) 50%,transparent 65%);transform:translateX(-100%)}.btn.send:hover::after{transform:translateX(100%);transition:transform .7s}form[data-sent] .btn.send{opacity:.65;cursor:progress}
.mini.shots li{display:grid;grid-template-columns:56px minmax(0,1fr) auto;align-items:center}.mini.shots img{width:56px;height:66px;object-fit:cover;border-radius:12px;background:var(--photo)}
.thanks{display:grid;justify-items:center;gap:12px;text-align:center;padding-top:44px}.thanks .title{padding:0}.thanks>p{max-width:46ch;color:var(--muted);font-size:17px}.thanks>p b{color:var(--ink);overflow-wrap:anywhere}.knit-heart{width:136px;height:auto;filter:drop-shadow(0 14px 34px rgba(232,116,59,.45))}
.toast{position:fixed;z-index:60;left:50%;top:92px;width:min(100% - 24px,30rem);transform:translateX(-50%);padding:16px 54px 17px 70px;border:1px solid var(--edge);border-radius:22px;background:#2a2042;box-shadow:0 26px 70px rgba(0,0,0,.6);transition:opacity .24s,transform .24s}.toast.off{opacity:0;transform:translate(-50%,-16px);pointer-events:none}
.toast>svg{position:absolute;left:20px;top:18px;width:34px;height:31px;color:var(--orange)}.toast b{display:block;line-height:1.45}.toast div{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.toast button{border:0;border-radius:99px;min-height:36px;padding:4px 14px;font-size:14px;font-weight:700;background:rgba(255,215,168,.13)}.toast button:hover{background:rgba(255,215,168,.26)}.toast .close{position:absolute;right:8px;top:8px;width:40px;height:40px;padding:0;font-size:22px;line-height:1;background:none}
@media(prefers-reduced-motion:no-preference){.split>*,.thanks>*{animation:arrive .5s cubic-bezier(.23,1,.32,1) backwards}.split>:nth-child(2),.thanks>:nth-child(2){animation-delay:.1s}.thanks>:nth-child(3){animation-delay:.18s}@keyframes arrive{from{opacity:0;transform:translateY(18px)}}
  .toast{animation:drop .32s cubic-bezier(.23,1,.32,1)}@keyframes drop{from{opacity:0;transform:translate(-50%,-22px)}}.knit-heart path{animation:knit .34s ease-out backwards;animation-delay:calc(var(--row)*.13s + .15s)}@keyframes knit{from{opacity:0;transform:translateY(-9px)}}}
.empty{padding:56px 0;display:grid;justify-items:start;gap:16px}
.foot{border-top:1px solid var(--line);background:rgba(18,15,31,.7);font-size:15px}.foot::before{content:"";display:block;height:60px;background:url(/assets/knit.svg) top center;border-bottom:1px solid var(--line)}
.foot .wrap{display:grid;grid-template-columns:1.3fr 1fr 1fr;gap:36px;padding-block:44px}.foot h2{font-size:17px;letter-spacing:0;margin-bottom:10px}.foot p,.foot li{color:var(--muted)}.foot ul{list-style:none;margin:0;padding:0;display:grid;gap:6px}.foot li a:hover{color:var(--amber)}
.table{width:100%;border-collapse:collapse;font-size:15px}.table th{text-align:left;font-weight:700;color:var(--muted);font-size:14px}.table th,.table td{padding:12px 14px 12px 0;border-bottom:1px solid var(--line);vertical-align:top}
.scroll{overflow-x:auto}
/* On a phone each order or product is one block, so its buttons are never scrolled out of view. */
@media(max-width:640px){.table thead{display:none}.table tr{display:block;padding:14px 0;border-bottom:1px solid var(--line)}.table td{display:block;padding:3px 0;border:0}}
.table input,.table select{border:1px solid rgba(255,215,168,.42);border-radius:12px;padding:8px 12px;background:#1b152d}.table input{width:120px}
.tabs{display:flex;gap:10px;margin:18px 0 26px}.tabs a{padding:10px 20px;border:1px solid var(--line);border-radius:99px;text-decoration:none;font-weight:700;color:var(--muted)}.tabs a[aria-current]{background:var(--glow);color:#22132b;border-color:transparent}
.section-head{display:flex;align-items:baseline;justify-content:space-between;gap:16px}
@media(max-width:1100px){.chip:nth-of-type(1){left:-2%}.chip:nth-of-type(2){right:-2%}.nav a{padding:10px 11px}}
@media(max-width:960px){.top>.nav,.top>.search{display:none}.top{justify-content:flex-end}.logo{margin-right:auto}.burger{display:inline-grid}.product,.split{grid-template-columns:minmax(0,1fr);gap:24px}.buy{position:static}.grid{--n:3}.hero{grid-template-columns:minmax(0,1fr);gap:56px;padding-block:52px 64px}}
@media(max-width:720px){.wrap{width:min(100% - 32px,var(--wide))}.hero-text .typing{font-size:min(14px,3.6vw);white-space:nowrap}h2{font-size:26px}.grid{--n:2;--gap:12px}.card{padding:6px 6px 14px;border-radius:18px}.card>:not(.shot){margin-inline:6px}.shot{border-radius:13px}
  .ring{width:min(78%,340px)}.chip{font-size:13px;padding-right:14px}.chip img{width:36px;height:36px}.chip:nth-of-type(1){left:-14%}.chip:nth-of-type(2){right:-14%}.chip:nth-of-type(3){left:-8%}
  .pills{flex-wrap:nowrap;justify-content:flex-start;overflow-x:auto;scrollbar-width:none;margin-inline:-16px;padding:4px 16px}.pills a{flex:none}
  .photos{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;margin-inline:-16px;padding-inline:16px;scroll-padding-inline:16px}.photos li,.photos li:first-child:nth-last-child(odd){flex:0 0 84%;aspect-ratio:3/4;scroll-snap-align:start}.photos li:only-child{flex-basis:100%}
  .photos li:first-child:nth-last-child(odd) img{object-fit:cover}.buy{padding:22px 18px}.act .btn{padding:0 18px}
  .line{grid-template-columns:80px minmax(0,1fr)}.line img{width:80px;height:98px}.line .price{grid-column:2;text-align:left}.foot .wrap{grid-template-columns:1fr}.title{font-size:32px;padding-top:36px}.track li{font-size:13px}.pair{grid-template-columns:minmax(0,1fr)}.panel{padding:20px 16px}.toast{top:84px}.toast div{flex-wrap:nowrap;overflow-x:auto;margin-right:-46px;scrollbar-width:none}.toast div button{flex:none}.section{padding-top:52px}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}.strip div{width:auto;justify-content:center}.strip ul{flex-wrap:wrap;justify-content:center}.strip ul+ul{display:none}}`;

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
// What is missing is said in the shop's own words and look, never in the browser's grey bubble.
let shown;
const hush=()=>{if(!shown)return;const old=shown;shown=undefined;old.classList.add('off');setTimeout(()=>old.remove(),260)};
const labelOf=field=>(field.labels?.[0]?.textContent??field.getAttribute('aria-label')??'').trim();
const wrongOf=field=>{if(!field.willValidate||field.type==='hidden'||field.tagName==='BUTTON'||(field.validity.valid&&!(field.required&&!field.value.trim())))return '';
  const {min,max}=field;return field.dataset.wrong??(field.required&&!field.value.trim()?'Bạn chưa điền ô này.':min&&max?'Nhập số từ '+min+' đến '+max+'.':min?'Nhập số từ '+(+min).toLocaleString('vi-VN')+(field.validity.stepMismatch?', tròn '+(+field.step).toLocaleString('vi-VN'):'')+'.':'Ô này chưa đúng, bạn xem lại.')};
const mark=(field,text)=>{const spot=field.closest('.field');let note=spot?.querySelector('.err');
  if(!text){field.removeAttribute('aria-invalid');field.removeAttribute('aria-describedby');note?.remove();return}
  field.setAttribute('aria-invalid','true');if(!spot)return;
  if(!note){note=document.createElement('span');note.className='err';note.id=field.id+'-e';spot.append(note)}
  note.textContent=text;field.setAttribute('aria-describedby',note.id)};
const reach=field=>{field.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});field.focus({preventScroll:true})};
const toast=(text,fields)=>{shown?.remove();const box=document.createElement('div'),title=document.createElement('b'),close=document.createElement('button');
  box.className='toast';box.setAttribute('role','alert');box.innerHTML=${JSON.stringify(heart)};title.textContent=text;box.append(title);
  if(fields.length>1){const row=document.createElement('div');fields.forEach(field=>{const go=document.createElement('button');go.type='button';go.textContent=labelOf(field);go.addEventListener('click',()=>reach(field));row.append(go)});box.append(row)}
  close.type='button';close.className='close';close.textContent='×';close.setAttribute('aria-label','Đóng');close.addEventListener('click',hush);box.append(close);document.body.append(box);shown=box};
document.querySelectorAll('form').forEach(form=>{form.noValidate=true});
document.addEventListener('submit',event=>{const found=[...event.target.elements].map(field=>[field,wrongOf(field)]);found.forEach(([field,text])=>{if(text||field.getAttribute('aria-invalid'))mark(field,text)});
  const bad=found.filter(([,text])=>text);if(!bad.length){hush();return}
  event.preventDefault();event.stopImmediatePropagation();toast(bad.length>1?'Còn '+bad.length+' ô cần bạn điền':bad[0][1],bad.map(([field])=>field));reach(bad[0][0])});
// A marked field is looked at again while it changes, never before.
document.addEventListener('input',event=>{const field=event.target;if(field.getAttribute('aria-invalid')&&!wrongOf(field)){mark(field,'');if(!document.querySelector('[aria-invalid=true]'))hush()}});
document.addEventListener('submit',event=>{const form=event.target;if(form.dataset.sent){event.preventDefault();return}if(form.matches('[data-once]'))form.dataset.sent='1'});
addEventListener('pageshow',()=>document.querySelectorAll('[data-sent]').forEach(form=>delete form.dataset.sent));
// The catalogue on the home page is filtered in place; elsewhere the same links open the list.
const pills=[...document.querySelectorAll('[data-filter]')];
pills.forEach(pill=>pill.addEventListener('click',event=>{if(event.metaKey||event.ctrlKey||event.shiftKey)return;event.preventDefault();
  pills.forEach(other=>other===pill?other.setAttribute('aria-current','true'):other.removeAttribute('aria-current'));
  document.querySelectorAll('.card[data-category]').forEach(card=>{card.hidden=!!pill.dataset.filter&&card.dataset.category!==pill.dataset.filter;card.classList.remove('wait')})}));
if(!matchMedia('(prefers-reduced-motion:reduce)').matches){
  // Only what is still below the fold waits to appear, so nothing on screen ever blinks.
  const seen=new IntersectionObserver(entries=>entries.forEach(entry=>{if(entry.isIntersecting){entry.target.classList.remove('wait');seen.unobserve(entry.target)}}),{rootMargin:'0px 0px -40px'});
  document.querySelectorAll('.card').forEach(card=>{if(card.getBoundingClientRect().top>innerHeight){card.classList.add('wait');seen.observe(card)}});
  const line=document.querySelector('[data-typing]');
  if(line){const words=JSON.parse(line.dataset.typing);let word=0,at=words[0].length,step=-1;
    const tick=()=>{const text=words[word];at+=step;line.textContent=text.slice(0,at);
      if(at<=0){word=(word+1)%words.length;step=1}else if(at>=text.length)step=-1;
      setTimeout(tick,document.hidden?1000:at>=text.length?2200:step>0?55:24)};
    setTimeout(tick,2200)}
}
document.querySelectorAll('[data-copy]').forEach(button=>{button.hidden=false;button.addEventListener('click',()=>navigator.clipboard.writeText(location.href).then(()=>{button.textContent='Đã chép liên kết'}))});
})();`;
const version=(text:string)=>createHash('sha256').update(text).digest('hex').slice(0,10);
export const cssFile=`site-${version(css+knit)}.css`,jsFile=`site-${version(js)}.js`;
