import {language,messages,theme,ui} from './i18n/preferences.ts';

// The public first page of the Portal: what ShowMeOut does for a shop, and the two ways in (sign in, register a shop).
// The Portal's policy allows no script and no image, so every drawing is inline SVG and every fold is a <details>.
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const icon=(path:string,size=24)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const icons={
  csv:icon('<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/>'),
  feed:icon('<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  adapter:icon('<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>'),
  push:icon('<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>')
};
// Three drawn garments for the example conversation; no shop's product is shown as if it were real.
const shirt=(fill:string,detail='')=>`<svg viewBox="0 0 80 72" aria-hidden="true"><path d="M28 8 10 18l6 16 8-3v33h32V31l8 3 6-16-18-10c-3 6-21 6-24 0Z" fill="${fill}" stroke="#1f2a25" stroke-opacity=".35" stroke-linejoin="round"/>${detail}</svg>`;
const garments=[shirt('#7fa6cf'),shirt('#35577f','<path d="M40 14v50" stroke="#fff" stroke-opacity=".5"/>'),shirt('#c9dbea','<path d="M30 24v40M36 24v40M44 24v40M50 24v40" stroke="#35577f" stroke-opacity=".55"/>')];

const register='/login?next=%2Faccess%23register';
export function landingPage(preferences:string,next?:string){
  const t=messages().landing,w=messages().wizard;
  // Whoever was on the way to a page signs in to it from every Sign in link.
  const signIn='/login'+(next?'?next='+encodeURIComponent(next).replace(/'/g,'%27'):'');
  const enter=(kind:string)=>`<a class="${kind}" href="${signIn}">${ui().signIn}</a>`;
  const join=`<a class="button" href="${register}">${t.register}</a>`;
  return `<!doctype html><html lang="${language()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.page}</title><meta name="description" content="${t.lead}"><style>
:root{color-scheme:${theme()==='auto'?'light dark':theme()};${landingStyle}</style></head><body><a class="skip" href="#content">${ui().skipToContent}</a>
<header class="top wrap"><a class="brand" href="/signed-out">ShowMeOut<span>.</span></a><div class="account">${preferences}${enter('sign-in')}</div></header>
<main id="content" tabindex="-1">
${next?`<p class="resume wrap" role="status">${t.resume}</p>`:''}
<section class="hero"><div class="wrap"><div><h1>${t.title.replace('. ','.<br>')}</h1><p class="lead">${t.lead}</p><div class="actions">${join}${enter('ghost')}</div><p class="small">${t.demo}</p></div>
<figure class="chat"><figcaption>${t.example}</figcaption><p class="ask">${t.ask}</p><p class="answer">${t.answer}</p><ul>${t.products.map((item,n)=>`<li>${garments[n]}<strong>${item.name}</strong><span>${item.price}</span><small>${item.shop}</small></li>`).join('')}</ul></figure></div></section>
<section class="wrap" id="how"><h2>${t.howTitle}</h2><ol class="path">${t.how.map(step=>`<li><h3>${step.title}</h3><p>${step.text}</p></li>`).join('')}</ol></section>
<section class="band"><div class="wrap split"><div><h2>${t.connectTitle}</h2><p>${t.connectLead}</p><p class="small">${w.notYet}</p></div><dl>${(['csv','feed','adapter','push'] as const).map(key=>`<div>${icons[key]}<dt>${w[key]}</dt><dd>${w[`${key}Hint`]}</dd></div>`).join('')}</dl></div></section>
<section class="wrap split"><div><h2>${t.channelsTitle}</h2><p>${t.channelsLead}</p></div><div class="channels">${t.channels.map(channel=>`<div><h3>${channel.name}</h3><p>${channel.text}</p></div>`).join('')}</div></section>
<section class="wrap split"><h2>${t.faqTitle}</h2><div class="faq">${t.faq.map(entry=>`<details><summary>${entry.q}</summary><p>${entry.a}</p></details>`).join('')}</div></section>
<section class="closing"><div class="wrap"><h2>${t.closingTitle}</h2><p>${t.closing}</p><div class="actions">${join}${enter('ghost')}</div></div></section>
</main><footer class="wrap"><span>${escape('© ShowMeOut')} · ${t.footer}</span><a href="/terms">${messages().access.termsTitle}</a></footer></body></html>`;
}

const landingStyle=`--paper:light-dark(#fbfcf9,#101913);--band:light-dark(#eef3ec,#17231c);--surface:light-dark(#fff,#1b2921);--ink:light-dark(#1c2520,#e7f2eb);--muted:light-dark(#55635a,#b0c3b8);--line:light-dark(#d9e1da,#354a3f);--brand:light-dark(#176441,#87dbac);--lime:#eeef79;--deep:#1f2a25}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:17px/1.6 'Segoe UI',system-ui,sans-serif;overflow-wrap:break-word}a{color:var(--brand);text-underline-offset:4px}:focus-visible{outline:3px solid #cc8617;outline-offset:3px}main:focus{outline:none}
.wrap{width:min(1240px,100% - 48px);margin-inline:auto}.skip{position:absolute;left:12px;top:-60px;background:var(--surface);padding:10px;z-index:4}.skip:focus{top:12px}
h1,h2,h3,p{margin:0}h1{font-size:clamp(34px,3.9vw,56px);line-height:1.1;letter-spacing:-.032em;font-weight:650;text-wrap:balance}h2{font-size:clamp(27px,2.6vw,38px);line-height:1.2;letter-spacing:-.022em;font-weight:650;text-wrap:balance}h3{font-size:19px;line-height:1.35}.small{font-size:14px;color:var(--muted)}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 0}.brand{font-size:23px;font-weight:700;letter-spacing:-.5px;color:var(--ink);text-decoration:none}.brand span{color:var(--brand)}
.account,.preferences{display:flex;align-items:center;gap:8px}.account form{margin:0}.account button{display:flex;align-items:center;justify-content:center;gap:6px;min-width:42px;height:42px;padding:0 10px;font:600 14px 'Segoe UI',system-ui,sans-serif;color:var(--ink);background:transparent;border:1px solid var(--line);border-radius:9px;cursor:pointer}.account button:hover{border-color:var(--brand)}
.sign-in{display:grid;place-items:center;height:42px;padding:0 18px;border-radius:9px;font-weight:600;font-size:15px;text-decoration:none;color:var(--paper);background:var(--brand);white-space:nowrap}.sign-in:hover{filter:brightness(1.1)}
.theme-action.auto [value=light]{display:none}@media(prefers-color-scheme:dark){.theme-action.auto [value=light]{display:flex}.theme-action.auto [value=dark]{display:none}}
#language-options{margin:auto;padding:4px;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:12px;box-shadow:0 8px 24px #0003}@supports(position-area:bottom){#language-options{inset:auto;position-area:bottom span-right;justify-self:start;margin:6px 0}}#language-options button{width:100%;justify-content:flex-start;min-width:140px;border:0}#language-options button[aria-pressed=true]{color:var(--brand);background:var(--band)}#language-options button[aria-pressed=true]::after{content:"✓";margin-left:auto}
.resume{margin-bottom:14px;padding:12px 16px;border:1px solid var(--line);border-radius:10px;background:var(--surface);font-size:15px}
.hero{background:var(--deep);color:#f1f6f2}.hero .wrap{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);align-items:center;gap:clamp(32px,5vw,88px);padding-block:clamp(48px,7vw,104px)}.lead{font-size:clamp(18px,1.4vw,21px);line-height:1.55;margin:22px 0 30px;max-width:34em;color:#c9d6ce}.hero .small{margin-top:20px;color:#a9bbb0}
.actions{display:flex;flex-wrap:wrap;gap:12px}.button,.ghost{display:inline-block;padding:14px 26px;border-radius:10px;font-weight:650;text-decoration:none}.button{background:var(--lime);color:#1f2a25}.button:hover{background:#f7f8a3}.ghost{color:#f1f6f2;border:1px solid #64796d}.ghost:hover{border-color:#f1f6f2}
.chat{margin:0;padding:22px;border-radius:20px;background:#f7f8f4;color:#222624;font-size:15px}.chat figcaption{font-size:13px;color:#626a63;margin-bottom:14px}.ask{width:fit-content;max-width:85%;margin:0 0 14px auto;padding:10px 16px;border-radius:18px 18px 3px 18px;background:#e2e7db}.answer{max-width:92%;margin-bottom:16px}.chat ul{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:0;padding:0;list-style:none}.chat li{display:flex;flex-direction:column;padding:12px;border:1px solid #dce1d9;border-radius:12px;background:#fff;line-height:1.4}.chat svg{width:100%;height:auto;max-height:100px;margin-bottom:10px}.chat strong{font-size:14px;font-weight:600}.chat li span{font-weight:650}.chat small{color:#626a63;font-size:12.5px}
main>.wrap:not(.resume),.band>.wrap{padding-block:clamp(56px,6vw,96px)}.band{background:var(--band)}.split{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,8fr);gap:32px clamp(32px,6vw,96px);align-items:start}.split>div>h2+p{margin:14px 0;color:var(--muted)}
/* The four steps hang on one line: it is the order a shop really goes through. */
.path{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:44px 0 0;padding:0;list-style:none;counter-reset:step}.path li{position:relative;padding:30px 28px 0 0;border-top:2px solid var(--brand);counter-increment:step}.path li::before{content:counter(step);position:absolute;top:-17px;left:0;display:grid;place-items:center;width:32px;height:32px;border-radius:50%;background:var(--brand);color:var(--paper);font-size:15px;font-weight:700}.path p{margin-top:6px;color:var(--muted);font-size:16px}
dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:32px 40px;margin:0}dl>div{display:grid;align-content:start;grid-template-columns:24px 1fr;gap:4px 16px}dl svg{grid-row:span 2;margin-top:2px;color:var(--brand)}dt{font-weight:650;font-size:18px}dd{margin:0;color:var(--muted);font-size:16px}
main>.split+.split{padding-top:0}.channels>div{padding:22px 0;border-top:1px solid var(--line)}.channels>div:first-child{padding-top:0;border:0}.channels p{margin-top:4px;color:var(--muted)}
.faq details{border-bottom:1px solid var(--line)}.faq details:first-child{border-top:1px solid var(--line)}summary{display:flex;justify-content:space-between;gap:16px;padding:18px 0;font-weight:600;font-size:18px;cursor:pointer;list-style:none}summary::-webkit-details-marker{display:none}summary::after{content:"+";color:var(--brand);font-size:22px;line-height:1.3}details[open] summary::after{content:"−"}.faq p{padding:0 40px 20px 0;color:var(--muted)}
.closing{background:var(--deep);color:#f1f6f2}.closing .wrap{padding-block:clamp(48px,5vw,80px)}.closing p{margin:12px 0 26px;color:#c9d6ce;max-width:38em}footer{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 24px;padding:24px 0;font-size:14px;color:var(--muted)}
@media(max-width:900px){.hero .wrap,.split{grid-template-columns:minmax(0,1fr)}.path{grid-template-columns:minmax(0,1fr);margin-top:28px}.path li{padding:0 0 26px 50px;border:0}.path li::before{top:0}.path li:not(:last-child)::after{content:"";position:absolute;left:15px;top:32px;bottom:0;width:2px;background:var(--line)}}
@media(max-width:600px){body{font-size:16px}.wrap{width:calc(100% - 32px)}dl{grid-template-columns:minmax(0,1fr);gap:24px}.chat{padding:16px}.chat li{padding:8px}.account,.preferences{gap:6px}.account button{min-width:44px;height:44px;padding:0 8px}.sign-in{height:44px;padding:0 12px}.brand{font-size:19px}.actions a{flex:1 1 auto;text-align:center}}
`;
