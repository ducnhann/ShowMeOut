// Trusted static CSS inlined in the web Agent and the sandboxed MCP App.
export const shoppingTheme = `
:root{color-scheme:light dark;--buy:light-dark(#1d56db,#96baff);--buy-hover:light-dark(#1644b6,#b5ceff);--buy-text:light-dark(#fff,#091f40);--column:1000px;--ink:light-dark(#222624,#e9eee9);--on-ink:light-dark(#fff,#171c19);--muted:light-dark(#626a63,#a7b2aa);--line:light-dark(#dce1d9,#363f39);--paper:light-dark(#f7f8f4,#151a17);--side:light-dark(#eff1ea,#1a201c);--card:light-dark(#fff,#1f2622);--raised:light-dark(#f7f8f4,#242c27);--placeholder:light-dark(#757575,#98a39b);--yellow:#eeef79;--on-yellow:#222624;
--star:light-dark(#a15e00,#ffc763);--peach:linear-gradient(135deg,#fff5da,#e5cfbd);--sky:linear-gradient(135deg,#eff9ff,#bed4df);--mint:linear-gradient(135deg,#f5f9df,#c9dfd1);--soft:light-dark(#e9ece4,#2b332e);--tint:light-dark(#f0f3e7,#252d26);--note:light-dark(#f0f2eb,#262d28);--notice:light-dark(#eef0dc,#31351f);--chip:light-dark(#eceee3,#2b332e);--row:light-dark(#fbfcf9,#222924);--hover:light-dark(#e3e6dc,#28302a);--current:light-dark(#dde1d4,#313b34);--field:light-dark(#cbd1c4,#4a564e);--chip-line:light-dark(#d7dbd0,#434e47);--hover-line:light-dark(#aeb6a4,#6b786f);--scroll:light-dark(#c3c9bb,#4a564e);--danger:light-dark(#8a1c1c,#ffb3ab);--danger-bg:light-dark(#fbeaea,#3d2221);--danger-pill:light-dark(#f3e9e9,#3d2221);--good:light-dark(#2f6b3a,#93d8a3);--good-bg:light-dark(#e3f1e6,#1f3626);--alert-dot:light-dark(#c2410c,#fb8a4c);--picked:light-dark(#40532d,#bcd39c);--body-text:light-dark(#4a514b,#c3ccc5);--focus:light-dark(#566e40,#b3cc93);--shine:light-dark(#f3f5ef,#39433c);--focus-glow:light-dark(rgba(86,110,64,.25),rgba(179,204,147,.3));--scrim:light-dark(rgba(34,38,36,.42),rgba(0,0,0,.62))}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
`;

export const shoppingProductStyles = `
.product-rail{display:flex;gap:14px;overflow-x:auto;padding:5px 4px 14px;scroll-padding-inline:16px;overscroll-behavior-x:contain}
.product-card{flex:0 0 clamp(176px,51vw,224px);border:1px solid var(--line);background:var(--card);border-radius:16px;padding:0;overflow:hidden;text-align:left;display:flex;flex-direction:column;min-width:0}
.product-card:hover{border-color:var(--hover-line)}
.product-card img,.detail-image{width:100%;object-fit:contain;background:#f2f2ef}
.card-photo{width:100%;aspect-ratio:1;overflow:hidden;isolation:isolate}
.card-photo img{display:block;height:100%;object-fit:cover}
.card-photo.studio{background:var(--peach)}
.product-card:nth-child(3n+2) .studio{background:var(--sky)}
.product-card:nth-child(3n) .studio{background:var(--mint)}
.studio img{mix-blend-mode:multiply}
.card-rating::first-letter{color:var(--star)}
.card-copy{display:flex;flex-direction:column;align-items:start;flex:1;padding:12px 14px 14px;font-size:15px;line-height:1.36;max-width:100%}
.card-copy small,.detail-options small{color:var(--muted);font-size:13px;display:block;margin-top:3px}
.card-copy small:first-of-type{margin-bottom:13px;text-transform:capitalize}
.card-price{margin-top:auto;font-size:16px;font-weight:650}
.shop-row{display:flex;align-items:center;text-align:left;width:100%;gap:10px;border-radius:12px;padding:11px;background:var(--row)}
.shop-row[hidden]{display:none}
.shop-row[aria-pressed=true]{border-color:var(--focus);box-shadow:inset 0 0 0 1px var(--focus);background:var(--tint)}
.shop-avatar{display:grid;place-items:center;flex:none;width:34px;height:34px;background:var(--soft);border-radius:10px;font-weight:700}
.shop-info{flex:1;min-width:0}.shop-info small{font-size:12px;line-height:1.35}.shop-price{font-size:14px;font-weight:600}
.detail-actions .add-button,.detail-actions .shop-link{flex:1;min-height:48px;font-weight:650;border:0;border-radius:12px;background:var(--buy);color:var(--buy-text)}
.detail-actions .shop-link{display:flex;align-items:center;justify-content:center;padding:0 16px;text-align:center;text-decoration:none}
.detail-actions .add-button:enabled:hover,.detail-actions .shop-link:hover{background:var(--buy-hover)}
`;
