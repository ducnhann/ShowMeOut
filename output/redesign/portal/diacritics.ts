const { chromium } = await import('file:///C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const b = await chromium.launch({ channel: 'msedge', headless: true });
const p = await b.newPage({ viewport: { width: 1100, height: 330 } });
await p.goto('file:///C:/Users/Admin/OneDrive/Desktop/ShowMeOut/ShowMeOut/output/redesign/portal/diacritics.html');
await p.screenshot({ path: 'output/redesign/portal/diacritics.png' });
console.log(await p.evaluate(() => getComputedStyle(document.querySelector('.d')!).fontFamily));
await b.close();
