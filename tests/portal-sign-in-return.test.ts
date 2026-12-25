import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { retailerPortal } from '../apps/retailer-portal/server.ts';
import { safeNext } from '../apps/demo-client/auth.ts';
import { CommerceJournal } from '../apps/demo-client/journal.ts';

test('a sign-in comes back only to a path on this portal', () => {
  for (const good of ['/', '/catalog', '/catalog#approval', '/platform/catalog#products']) assert.equal(safeNext(good), good);
  for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example/', '/%2F%2Fevil', '/catalog?x=1', 'catalog', '/a/../b', '/catalog#a b', undefined, 42, '/' + 'a'.repeat(200)])
    assert.equal(safeNext(bad), undefined, String(bad));
});

type Remote = (pathname: string, token: string, method: string, body?: unknown) => { status: number; body: unknown } | undefined;
const portal = async (remote: Remote | ((...args:Parameters<Remote>)=>Promise<ReturnType<Remote>>), created?: number) => {
  const journalPath = path.resolve('.cache/r2', randomUUID() + '.sqlite');
  const app = await retailerPortal({ origin: 'https://operator.example', middlewareOrigin: 'https://api.example', journalPath,
    login: { issuer: 'https://identity.example/', clientId: 'portal', clientSecret: 'secret-client', audience: 'api' },
    registerLogin: (app, journal) => { app.get('/login', async (_request, reply) => {
      const raw = randomBytes(32).toString('base64url');
      journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires,account,created) VALUES(?,?,?,?,?,?,?)')
        .run(createHash('sha256').update(raw).digest('hex'), 'operator', 'tok', 'csrf-fixture', Date.now() + 60000, 'op', created ?? 0);
      return reply.header('set-cookie', `__Host-smo_operator=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax`).redirect('/catalog');
    }); },
    remote: async (endpoint, token, method, body) => await remote(endpoint.pathname, token, method, body) ?? (
      endpoint.pathname === '/admin/access' ? {status:200,body:{subject:'operator',access:{subject:'operator',email:null,role:'operator',state:'approved',requestedAt:'2026-10-01T10:00:00.000Z',decidedAt:null}}} :
      endpoint.pathname === '/admin/source' ? { status: 200, body: { state: 'connected', fields: ['secret_catalog_column'] } } :
      endpoint.pathname === '/admin/imports' ? { status: 200, body: { catalog: null, imports: [], jobs: [], quarantine: [] } } :
      endpoint.pathname === '/admin/mappings' ? { status: 200, body: { mappings: [] } } : { status: 403, body: { error: 'insufficient_scope' } }) });
  const signIn = async () => String((await app.inject({ url: '/login', headers: { host: 'operator.example' } })).headers['set-cookie']).split(';')[0]!;
  const form = { host: 'operator.example', origin: 'https://operator.example', 'content-type': 'application/x-www-form-urlencoded' };
  const post = (name: string, cookie: string, fields: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url: '/actions/' + name, headers: { ...form, cookie }, payload: new URLSearchParams({ csrf: 'csrf-fixture', ...fields }).toString() });
  return { app, journalPath, signIn, post };
};
const stale = '__Host-smo_operator=' + 'x'.repeat(43); // A session cookie whose session has ended.

test('an ended session goes to sign-in and comes back to the same page or form step', async () => {
  const { app, post } = await portal(() => undefined);
  try {
    const headers = { host: 'operator.example' };
    // Never signed in (or signed out on purpose): the signed-out page, whose Sign in returns to where the operator was going.
    assert.equal((await app.inject({ url: '/orders', headers })).headers.location, '/signed-out');
    const out = (await app.inject({ url: '/signed-out?next=%2Forders', headers })).body;
    assert.match(out, /href="\/login\?next=%2Forders">Đăng nhập/); assert.doesNotMatch(out, /href="\/login">/, 'every Sign in link keeps the way back');
    assert.match(out, /Đăng nhập xong, bạn sẽ quay lại đúng trang đó/);
    assert.match((await app.inject({ url: '/signed-out?next=%2F%2Fevil.example', headers })).body, /href="\/login">Đăng nhập/);
    // The public page is the only one that may load images, and only the shipped photographs are served.
    const landing = await app.inject({ url: '/signed-out', headers });
    assert.match(String(landing.headers['content-security-policy']), /img-src 'self'/);
    assert.doesNotMatch(String((await app.inject({ url: '/terms', headers })).headers['content-security-policy']), /img-src/);
    const photos = [...landing.body.matchAll(/<img src="([^"]+)"/g)].map(match => match[1]!);
    assert.equal(photos.length, 3);
    for (const url of photos) { const photo = await app.inject({ url, headers }); assert.equal(photo.statusCode, 200); assert.equal(photo.headers['content-type'], 'image/jpeg'); }
    assert.equal((await app.inject({ url: '/assets/landing/..%2F..%2Fpackage.json', headers })).statusCode, 404);
    // A cookie whose session ran out: straight to sign-in, then back to the same page.
    assert.equal((await app.inject({ url: '/orders', headers: { ...headers, cookie: stale } })).headers.location, '/login?next=%2Forders');
    // A form sent after the session ran out returns to its step of Catalog connection, not to an error page.
    for (const [action, next] of [['preview', '/catalog'], ['approve', '/catalog#preview'], ['import', '/catalog#approval'], ['channels', '/channels#channel-settings']]) {
      const sent = await post(action!, stale);
      assert.equal(sent.statusCode, 303, action); assert.equal(sent.headers.location, '/login?next=' + encodeURIComponent(next!));
      assert.doesNotMatch(sent.body, /Không hoàn tất được yêu cầu/);
    }
  } finally { await app.close(); }
});

test('a token the middleware stops accepting drops the session and signs in again, but a brand-new session never loops', async () => {
  const unauthorized: Remote = pathname => pathname === '/admin/source' ? { status: 401, body: { error: 'unauthorized' } } : undefined;
  const old = await portal(unauthorized);
  try {
    const cookie = await old.signIn();
    const page = await old.app.inject({ url: '/catalog', headers: { host: 'operator.example', cookie } });
    assert.equal(page.statusCode, 303); assert.equal(page.headers.location, '/login?next=%2Fcatalog');
    assert.match(String(page.headers['set-cookie']), /__Host-smo_operator=; .*Max-Age=0/);
    const journal = new CommerceJournal(old.journalPath);
    try { assert.equal(journal.db.prepare('SELECT count(*) AS n FROM sessions').get()!.n, 0); } finally { journal.close(); }
  } finally { await old.app.close(); }
  const fresh = await portal(unauthorized, Date.now());
  try {
    const cookie = await fresh.signIn();
    const page = await fresh.app.inject({ url: '/catalog', headers: { host: 'operator.example', cookie } });
    assert.equal(page.statusCode, 401); assert.match(page.body, /unauthorized/); // Shown, so a token that never works cannot bounce for ever.
  } finally { await fresh.app.close(); }
});

test('the super admin never sees the retailer\'s catalog connection, even through a failed form or an unreadable standing', async () => {
  const superAdmin: Remote = pathname => pathname === '/admin/access' ? { status: 200, body: { subject: 'admin', access: { subject: 'admin', role: 'super_admin', state: 'approved', requestedAt: '2026-11-01T00:00:00Z', decidedAt: '2026-11-01T00:00:00Z', email: null } } } : undefined;
  const admin = await portal(superAdmin);
  try {
    const cookie = await admin.signIn();
    assert.equal((await admin.app.inject({ url: '/catalog', headers: { host: 'operator.example', cookie } })).headers.location, '/platform');
    const preview = await admin.post('preview', cookie, { productId: 'a', variantId: 'a', title: 'a', price: 'a', currency: 'a', availability: 'a', inStock: 'x', outOfStock: 'y' });
    assert.equal(preview.headers.location, '/platform'); assert.doesNotMatch(preview.body, /secret_catalog_column|Catalog connection/);
  } finally { await admin.app.close(); }
  const broken = await portal(pathname => pathname === '/admin/access' ? { status: 502, body: { error: 'middleware_request_failed' } } : undefined);
  try {
    const cookie = await broken.signIn();
    const page = await broken.app.inject({ url: '/catalog', headers: { host: 'operator.example', cookie } });
    assert.equal(page.statusCode, 502); assert.doesNotMatch(page.body, /secret_catalog_column/);
  } finally { await broken.app.close(); }
});

test('the real sign-in keeps a safe place to come back to, and drops any other', async () => {
  const journalPath = path.resolve('.cache/r2', randomUUID() + '.sqlite');
  const app = await retailerPortal({ origin: 'https://operator.example', middlewareOrigin: 'https://api.example', journalPath,
    login: { issuer: 'https://identity.example/', clientId: 'portal', clientSecret: 'secret-client', audience: 'api' } });
  try {
    for (const next of ['%2Fcatalog%23approval', '%2F%2Fevil.example', '']) {
      const started = await app.inject({ url: '/login' + (next ? '?next=' + next : ''), headers: { host: 'operator.example' } });
      assert.equal(started.statusCode, 302); assert.match(String(started.headers.location), /^https:\/\/identity\.example\/authorize\?/);
    }
    const journal = new CommerceJournal(journalPath);
    try { assert.deepEqual(journal.db.prepare('SELECT next FROM logins ORDER BY rowid').all().map(row => row.next), ['/catalog#approval', null, null]); }
    finally { journal.close(); }
  } finally { await app.close(); }
});

test('the registration form sends every shop detail, and a form that is not valid comes back to it with the reason', async () => {
  const sent: unknown[] = [];
  const { app, signIn, post } = await portal((pathname, _token, method, body) => pathname === '/admin/access' ? {status:200,body:{subject:'operator',access:null}} : pathname === '/admin/access/request' && method === 'POST'
    ? (sent.push(body), { status: 200, body: { access: null } }) : undefined);
  try {
    const cookie = await signIn();
    const shop = { shopCode: 'saigon-street', shopName: 'Saigon Street Style', contactName: 'Lan Nguyen', email: 'owner@shop.example', phone: '0901 234 567', orderMode: 'website', website: 'shop.example', industry: 'fashion' };
    const ok = await post('access-request', cookie, { ...shop, acceptTerms: 'on' });
    assert.equal(ok.headers.location, '/access'); assert.deepEqual(sent, [{ ...shop, acceptTerms: true }]);
    // Without accepting the terms nothing is sent.
    assert.equal((await post('access-request', cookie, shop)).statusCode, 400); assert.equal(sent.length, 1);
    const bad = await post('access-request', cookie, { ...shop, acceptTerms: 'on', email: 'not-an-email' });
    assert.equal(bad.statusCode, 400); assert.match(bad.body, /id="email-error"/); assert.match(bad.body, /value="not-an-email"/); assert.equal(sent.length, 1);
    const missing = await post('access-request', cookie, { shopName: 'X' });
    assert.equal(missing.statusCode, 400); assert.match(missing.body, /id="orderMode-error"/);
    assert.match((await post('access-request', cookie, { ...shop, website: '', acceptTerms: 'on' })).body, /id="website-error"/); assert.equal(sent.length, 1);
    // A wrong CSRF token stays a plain refusal, never a friendly redirect.
    const forged = await app.inject({ method: 'POST', url: '/actions/access-request', headers: { host: 'operator.example', origin: 'https://operator.example',
      'content-type': 'application/x-www-form-urlencoded', cookie }, payload: new URLSearchParams({ csrf: 'wrong', ...shop, acceptTerms: 'on' }).toString() });
    assert.equal(forged.statusCode, 403);
  } finally { await app.close(); }
});

test('a registration keeps what was typed when the middleware cannot be reached', async () => {
  const { app, signIn, post } = await portal(pathname => { if (pathname.startsWith('/admin/access')) throw new Error('connect ECONNREFUSED'); return undefined; });
  try {
    const sent = await post('access-request', await signIn(), { shopName: 'Saigon Street Style', contactName: 'Lan', email: 'owner@shop.example', phone: '0901 234 567', orderMode: 'website', website: 'shop.example', industry: 'fashion', acceptTerms: 'on' });
    assert.equal(sent.statusCode, 400); assert.match(sent.body, /value="Saigon Street Style"/); assert.match(sent.body, /Hãy thử lại sau ít phút/);
    assert.doesNotMatch(sent.body, /ECONNREFUSED/);
  } finally { await app.close(); }
});

test('language packs have identical keys and placeholders',async()=>{
  const {vi}=await import('../apps/retailer-portal/i18n/vi.ts');
  const {en}=await import('../apps/retailer-portal/i18n/en.ts');
  function shape(data:unknown):unknown{
    if(typeof data==='string')return data.match(/\{\w+\}/g)?.sort()??[];
    if(Array.isArray(data))return data.map(shape);
    assert(data&&typeof data==='object');
    return Object.fromEntries(Object.entries(data).map(([key,value])=>[key,shape(value)]));
  }
  assert.deepEqual(shape(en),shape(vi));
});

test('Portal preferences are isolated, allowlisted, script-free and protected on signed-in pages',async t=>{
  const {app,signIn}=await portal(()=>undefined);
  t.after(()=>app.close());
  const host='operator.example',origin='https://'+host;
  const read=async(cookie='',url='/signed-out')=>(await app.inject({url,headers:{host,cookie}})).body;
  const change=(values:Record<string,string>,cookie='',from=origin)=>app.inject({method:'POST',url:'/preferences',
    headers:{host,origin:from,cookie,'content-type':'application/x-www-form-urlencoded'},
    payload:new URLSearchParams({csrf:'',returnTo:'/signed-out',...values}).toString()});
  const initial=await read('__Host-portal-theme=invalid; __Host-portal-language=fr');
  assert.match(initial,/<html lang="vi">/);
  assert.match(initial,/Khách hỏi AI/);
  assert.match(initial,/color-scheme:light dark;/);
  assert.doesNotMatch(initial,/<script/i);
  assert.match(initial,/<div class="account">[^]*popovertarget="language-options"[^>]*>VI</);
  const list=initial.match(/<form id="language-options" popover[^]*?<\/form>/)?.[0]??'';
  assert.match(list,/name="language" value="vi"[^>]*aria-pressed="true">Tiếng Việt</);
  assert.match(list,/value="en"[^>]*>English</);
  assert.doesNotMatch(list,/name="theme"/);
  assert.match(initial,/class="theme-action auto"[^]*name="theme" value="dark"[^]*name="theme" value="light"/);
  assert.doesNotMatch(initial,/name="theme" value="auto"/);
  const back=await change({language:'en',next:'/orders'});
  assert.equal(back.headers.location,'/signed-out?next=%2Forders');
  assert.equal((await change({language:'en',next:'//evil.example'})).statusCode,400);
  const changed=await change({language:'en'});
  assert.equal(changed.statusCode,303);
  assert.equal(changed.headers.location,'/signed-out');
  const cookie=String(changed.headers['set-cookie']);
  assert.match(cookie,/^__Host-portal-language=en; Max-Age=31536000; Path=\/; Secure; HttpOnly; SameSite=Lax$/);
  const dark=await change({theme:'dark'},cookie.split(';')[0]);
  const both=cookie.split(';')[0]+'; '+String(dark.headers['set-cookie']).split(';')[0];
  const [english,vietnamese]=await Promise.all([read(both),read()]);
  assert.match(english,/<html lang="en">/);
  assert.match(english,/Shoppers ask AI/);
  assert.match(english,/color-scheme:dark;/);
  assert.match(english,/name="theme" value="light" aria-label="Switch to light mode"/);
  assert.doesNotMatch(english,/name="theme" value="dark"/);
  assert.match(vietnamese,/Khách hỏi AI/);
  for(const bad of [{theme:'red'},{language:'fr'},{language:'vi',theme:'light'},{theme:'light',returnTo:'//evil.example'}] as Record<string,string>[]){
    assert.equal((await change(bad)).statusCode,400);
  }
  assert.equal((await change({theme:'dark'},'','https://evil.example')).statusCode,403);
  const session=await signIn();
  assert.equal((await change({theme:'light',returnTo:'/catalog'},session)).statusCode,403);
  const light=await change({theme:'light',returnTo:'/catalog',csrf:'csrf-fixture'},session);
  assert.equal(light.headers.location,'/catalog');
  const stay=(returnTo:string)=>change({language:'en',returnTo,csrf:'csrf-fixture'},session);
  assert.equal((await stay('/catalog?method=feed')).headers.location,'/catalog?method=feed');
  for(const invalid of ['/catalog?method=unknown','/catalog?method=feed&next=//evil.example'])assert.equal((await stay(invalid)).statusCode,400);
  const saved=String(light.headers['set-cookie']).split(';')[0];
  const catalog=await read(session+'; '+saved+'; __Host-portal-language=en','/catalog');
  assert.match(catalog,/color-scheme:light;/);
  assert.match(catalog,/name="theme" value="dark" aria-label="Switch to dark mode"/);
  assert.doesNotMatch(catalog,/name="theme" value="light"/);
  assert.match(catalog,/Catalog connection/);
  assert.match(catalog,/secret_catalog_column/);
});
test('policy reads are isolated and authorised drafts keep FAQ positions', async t => {
  const calls:string[]=[];
  let status=409;
  const {app,signIn,post}=await portal((path,_,method)=>{
    calls.push(path);
    if(path==='/admin/access')return {status:200,body:{subject:'op',access:{subject:'op',role:'operator',state:'approved',requestedAt:'2026-11-01T00:00:00Z',decidedAt:'2026-11-01T00:00:00Z',email:null}}};
    if(path==='/admin/store-policies'&&method==='GET')return {status:200,body:{state:'connected',policies:{revision:2,shipping:'',returns:'',contact:'',faq:[]}}};
    return {status:path==='/admin/store-policies'?status:502,body:{error:'store_policies_conflict'}};
  });
  t.after(()=>app.close());
  const cookie=await signIn();
  assert.equal((await app.inject({url:'/policies',headers:{host:'operator.example',cookie}})).statusCode,200);
  assert.deepEqual(calls,['/admin/access','/admin/store-policies','/admin/notices']);
  const send=(fields={})=>post('store-policies',cookie,{shipping:'Private <text>\nline',expectedRevision:'2',question4:'Where?',...fields});
  const half=await send();
  assert.equal(half.statusCode,400);
  assert.match(half.body,/name="question4"[^>]*value="Where\?"/);
  assert.match(half.body,/href="#policy-answer4"/);
  assert.match(half.body,/name="answer4" aria-invalid="true"/);
  const visible=half.body.split('<details><summary>Thêm câu hỏi')[0]!;
  assert.equal((visible.match(/class="faq"/g)??[]).length,2);
  assert.equal((half.body.match(/class="faq"/g)??[]).length,10);
  assert.equal(calls.length,4);
  for(status of [409,502,403]){
    const res=await send({answer4:'Here'});
    assert.equal(res.statusCode,status);
    if(status===403)assert.doesNotMatch(res.body,/Private/);
    else {assert.match(res.body,/Private &lt;text&gt;\nline/);assert.match(res.body,/name="expectedRevision" value="2"/);}
  }
  assert.doesNotMatch((await send({csrf:'bad'})).body,/Private/);
});
test('platform decisions allow 300 characters, review a lock before writing and recover in the platform',async t=>{
  let writes=0;
  const {app,signIn,post}=await portal((path,_,method)=>{
    if(path==='/admin/access')return {status:200,body:{subject:'boss',access:{subject:'boss',role:'super_admin',state:'approved',requestedAt:'2026-11-01T00:00:00Z',decidedAt:null,email:null}}};
    if(method==='GET')return {status:200,body:{sellers:[{id:'abc',name:'Shop <A>',state:'active',products:1,offers:1,reason:null,changedAt:null}]}};
    writes++;
    return {status:502,body:{error:'middleware_request_failed'}};
  });
  t.after(()=>app.close());
  const cookie=await signIn();
  const lock={sellerId:'abc',state:'locked',reason:'<why>'};
  const review=await post('seller-state',cookie,lock);
  assert.match(review.body,/Shop &lt;A&gt;/);
  assert.match(review.body,/&lt;why&gt;/);
  assert.equal(writes,0);
  const outcome=await post('seller-state',cookie,{...lock,confirm:'locked'});
  assert.match(outcome.body,/href="\/platform#retailers"/);
  assert.match(outcome.body,/action="\/logout"/);
  assert.doesNotMatch(outcome.body,/href="\/catalog"/);
  for(const n of [200,201,300,301]){
    const reason='a'.repeat(n);
    assert.equal((await post('seller-state',cookie,{sellerId:'abc',state:'suspended',reason})).statusCode,n>300?400:502);
    assert.equal((await post('product-state',cookie,{productId:'abc',state:'hidden',reason})).statusCode,n>300?400:502);
  }
  assert.equal(writes,7);
});

test('a second policy submission cannot race a pending save and success is confirmed once',async t=>{
  let writes=0;
  let notify!:()=>void, resume!:()=>void;
  const started=new Promise<void>(resolve=>{notify=resolve});
  const release=new Promise<void>(resolve=>{resume=resolve});
  const {app,signIn,post}=await portal(async(path,_,method)=>{
    if(path!=='/admin/store-policies')return undefined;
    if(method==='PUT'){writes++;notify();await release;}
    return {status:200,body:{state:'connected',policies:{revision:3,shipping:'Ship',returns:'Return',contact:'',faq:[]}}};
  });
  t.after(()=>app.close());
  const cookie=await signIn();
  const submit=()=>post('store-policies',cookie,{expectedRevision:'2',shipping:'Ship',returns:'Return'});
  const save=submit().then(response=>response.statusCode);
  await started;
  try{
    const duplicate=await submit();
    assert.equal(duplicate.statusCode,409);
    assert.match(duplicate.body,/Đang xử lý yêu cầu trước/);
  }finally{resume()}
  assert.equal(await save,302);
  assert.equal(writes,1);
  const read=async()=>(await app.inject({url:'/policies',headers:{host:'operator.example',cookie}})).body;
  assert.match(await read(),/Đã lưu bản 3/);
  assert.doesNotMatch(await read(),/Đã lưu bản 3/);
});

test('portal never treats an unreadable import history as empty or a denied read as optional',async t=>{
  let status=502;
  const calls:string[]=[];
  const {app,signIn}=await portal(path=>{
    calls.push(path);
    if(path==='/admin/access')return undefined;
    return {status,body:{error:'read_failed'}};
  });
  t.after(()=>app.close());
  const headers={host:'operator.example',cookie:await signIn()};
  const history=await app.inject({url:'/imports',headers});
  assert.equal(history.statusCode,200);
  assert.match(history.body,/Chưa tải được lịch sử nhập/);
  assert.doesNotMatch(history.body,/Chưa có lần nhập/);
  assert.deepEqual(calls,['/admin/access','/admin/imports','/admin/notices']);
  const policies=await app.inject({url:'/policies',headers});
  assert.equal(policies.statusCode,502);
  assert.doesNotMatch(policies.body,/action="\/actions\/store-policies"/);
  status=403;
  assert.equal((await app.inject({url:'/imports',headers})).statusCode,403);
  status=401;
  assert.equal((await app.inject({url:'/imports',headers})).headers.location,'/login?next=%2Fimports');
});
