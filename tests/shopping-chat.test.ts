import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { demoClient } from '../apps/demo-client/main.ts';
import { CommerceJournal } from '../apps/demo-client/journal.ts';
import { businessProfile } from '../apps/api/ucp.ts';
import { catalogSearchResponseFixture as found } from '../packages/contracts/ucp/fixtures.ts';

test('chat is guest-bound, strict, isolated, expiring and preserves pending commerce on eviction', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'shopping-chat-'));
  const file = path.join(dir, 'journal.sqlite');
  const app = await demoClient({ origin: 'https://platform.example', businessProfileUrl: 'https://business.example/.well-known/ucp', guestShopping: true, journalPath: file,
    model: async contents => contents.at(-1)?.parts.some(part => part.functionResponse) ? { candidates: [{ content: { role: 'model', parts: [{ text: 'Returned products.' }] } }] } :
      { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'search_catalog', args: { query: 'shirt' } } }] } }] },
    remote: { loadProfile: async () => businessProfile('https://business.example'), transport: async () => ({ status: 200, body: found }) } });
  const journal = new CommerceJournal(file);
  t.after(async () => { journal.close(); await app.close(); await rm(dir, { recursive: true, force: true }); });
  const guest = async () => {
    const page = await app.inject({ url: '/', headers: { host: 'platform.example' } });
    return { cookie: String(page.headers['set-cookie']).split(';')[0]!, csrf: /name="csrf" value="([^"]+)"/.exec(page.body)![1]!, page };
  };
  const a = await guest(); const b = await guest();
  const headers = { host: 'platform.example', origin: 'https://platform.example', cookie: a.cookie };
  const malformedAction = await app.inject({method:'POST',url:'/commerce/action',headers:{...headers,'x-shopping-action':'json'},payload:{csrf:a.csrf,action:'add',key:randomUUID(),items:[]}});
  assert.equal(malformedAction.statusCode,400);assert.equal(malformedAction.json().state,'rejected');
  const deniedAction = await app.inject({method:'POST',url:'/commerce/action',headers:{...headers,'x-shopping-action':'json'},payload:{csrf:'wrong',action:'cancel',key:randomUUID(),kind:'cart',id:randomUUID(),expectedRevision:1}});
  assert.equal(deniedAction.statusCode,403);assert.equal(deniedAction.json().state,'rejected');
  for (const payload of [{ prompt: 'shirt', csrf: 'wrong' }, { prompt: 'x'.repeat(1001), csrf: a.csrf },
    { prompt: 'shirt', csrf: a.csrf, owner: 'foreign' }, { prompt: 'shirt', csrf: a.csrf, history: [] }]) {
    assert((await app.inject({ method: 'POST', url: '/chat', headers, payload })).statusCode >= 400);
  }
  for (const origin of ['null', 'https://evil.example']) assert.equal((await app.inject({ method: 'POST', url: '/chat', headers: { ...headers, origin }, payload: { prompt: 'shirt', csrf: a.csrf } })).statusCode, 403);
  const result = await app.inject({ method: 'POST', url: '/chat', headers, payload: { prompt: 'UNIQUE_GUEST_A', csrf: a.csrf } });
  assert.equal(result.statusCode, 200, result.body); assert.deepEqual(Object.keys(result.json()).sort(), ['answer', 'conversationId', 'results']);
  assert.match((await app.inject({ url: '/', headers })).body, /UNIQUE_GUEST_A/);
  assert.doesNotMatch((await app.inject({ url: '/', headers: { host: 'platform.example', cookie: b.cookie } })).body, /UNIQUE_GUEST_A/);
  const owner = String(journal.db.prepare('SELECT id FROM guests WHERE csrf=?').get(a.csrf)!.id);
  const key = randomUUID(); journal.prepare({ owner, key, endpoint: 'https://business.example/ucp', method: 'POST', path: '/carts', body: {} });
  for (let i = 0; i < 41; i++) journal.appendChat(owner, { role: 'user', text: `message-${i}` });
  assert.equal(journal.chat(owner).length, 40); assert.equal(journal.chat(owner)[0]!.text, 'message-1');
  assert.equal(journal.get(owner, key)?.response, undefined);
  journal.db.prepare('UPDATE guests SET expires=0 WHERE id=?').run(owner);
  assert.deepEqual(journal.chat(owner), []); assert(journal.get(owner, key));
  assert.equal((await app.inject({ method: 'POST', url: '/chat', headers, payload: { prompt: 'shirt', csrf: a.csrf } })).statusCode, 401);
  const renewed = await app.inject({ url: '/', headers });
  const newCsrf = /name="csrf" value="([^"]+)"/.exec(renewed.body)?.[1];
  assert(newCsrf && newCsrf !== a.csrf, 'expired cookie renews into a usable guest on the same GET');
  assert.doesNotMatch(renewed.body, /id="prompt"[^>]*disabled/);
  assert(journal.get(owner,key), 'expiry retains the original unresolved commercial request');
  assert.match(String(a.page.headers['content-security-policy']), /script-src 'self'/);
  assert.doesNotMatch(String(a.page.headers['content-security-policy']), /script-src[^;]*unsafe-inline/);
  assert.equal((await app.inject({ url: '/assets/shopping.js', headers: { host: 'platform.example' } })).statusCode, 200);
});

test('missing model configuration is readable while direct shopping remains usable', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'chat-unavailable-'));
  const app = await demoClient({ origin: 'https://platform.example', businessProfileUrl: 'https://business.example/.well-known/ucp', guestShopping: true, journalPath: path.join(dir, 'journal.sqlite'),
    remote: { loadProfile: async () => businessProfile('https://business.example'), transport: async () => ({ status: 200, body: found }) } });
  t.after(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });
  const page = await app.inject({ url: '/', headers: { host: 'platform.example' } });
  assert.match(page.body, /Chat unavailable|Chat is unavailable/); assert.match(page.body, /\/search|\/shopping/);
  const cookie = String(page.headers['set-cookie']).split(';')[0]!;
  assert.equal((await app.inject({ url: '/search?q=shirt', headers: { host: 'platform.example', cookie } })).statusCode, 200);
});

test('the web agent serves the product photographs it ships, and nothing else, from its own origin', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'chat-photos-'));
  const app = await demoClient({ origin: 'https://platform.example', businessProfileUrl: 'https://business.example/.well-known/ucp', guestShopping: true, journalPath: path.join(dir, 'journal.sqlite'),
    remote: { loadProfile: async () => businessProfile('https://business.example'), transport: async () => ({ status: 200, body: found }) } });
  t.after(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });
  const get = (url: string) => app.inject({ url, headers: { host: 'platform.example' } });
  const photo = await get('/assets/photos/belt-01-brown.jpg');
  assert.equal(photo.statusCode, 200); assert.equal(photo.headers['content-type'], 'image/jpeg');
  assert.equal(photo.rawPayload[0], 0xff, 'a real JPEG, read from assets/products');
  for (const url of ['/assets/photos/no-such-photo.jpg', '/assets/photos/..%2F..%2Fpackage.json.jpg', '/assets/photos/belt-01-brown.png', '/assets/photos/SOURCES.md'])
    assert.equal((await get(url)).statusCode, 404, url);
  // The page may only load images from this client itself, so a photo can never come from the retailer's origin.
  assert.match(String((await get('/')).headers['content-security-policy']), /img-src 'self'/);
});

test('Category Apply browses the catalog by category without the model and saves the result in the conversation', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'chat-browse-'));
  const file = path.join(dir, 'journal.sqlite'); const bodies: unknown[] = [];
  const app = await demoClient({ origin: 'https://platform.example', businessProfileUrl: 'https://business.example/.well-known/ucp', guestShopping: true, journalPath: file,
    remote: { loadProfile: async () => businessProfile('https://business.example'), transport: async (url, _method, _headers, body) => {
      if (String(url).endsWith('/catalog/search')) bodies.push(body); return { status: 200, body: found }; } } });
  const journal = new CommerceJournal(file);
  t.after(async () => { journal.close(); await app.close(); await rm(dir, { recursive: true, force: true }); });
  const page = await app.inject({ url: '/', headers: { host: 'platform.example' } });
  const cookie = String(page.headers['set-cookie']).split(';')[0]!, csrf = /name="csrf" value="([^"]+)"/.exec(page.body)![1]!;
  const headers = { host: 'platform.example', origin: 'https://platform.example', cookie };
  for (const payload of [{ categories: ['shoes'], csrf: 'wrong' }, { categories: [], csrf }, { categories: ['shoes'], csrf, extra: 1 }, { csrf }])
    assert((await app.inject({ method: 'POST', url: '/catalog/browse', headers, payload })).statusCode >= 400, JSON.stringify(payload));
  assert.deepEqual(bodies, []);
  const browsed = await app.inject({ method: 'POST', url: '/catalog/browse', headers, payload: { categories: ['shoes', 'socks'], csrf } });
  assert.equal(browsed.statusCode, 200, browsed.body);
  assert.deepEqual(bodies, [{ query: '', filters: { categories: ['shoes', 'socks'] } }]);
  const { count, conversationId } = browsed.json();
  assert.equal(count, found.products.length); assert.match(conversationId, /^[0-9a-f-]{36}$/);
  // The conversation holds the browse like an agent turn: a user line, a model line with the products, so the cards render.
  const shown = await app.inject({ url: '/?c=' + conversationId, headers });
  assert.match(shown.body, /Show me everything in shoes, socks\./); assert.match(shown.body, /Showing \d+ products? in shoes, socks\./);
  assert.match(shown.body, /<section class="query-group"><h3>in shoes, socks<\/h3>/);
  // A later chat message in that conversation sends the page filter with it.
  const owner = String(journal.db.prepare('SELECT id FROM guests WHERE csrf=?').get(csrf)!.id);
  assert.equal(journal.chat(owner, conversationId).length, 2);
});

test('the web agent serves the retailer store policies to its checkout dialog: validated, cached, 503 when unreadable', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'chat-policies-'));
  const policies = { revision: 3, shipping: 'Ships in 2-4 days.', returns: '7 days.', contact: 'hello@shop.example', faq: [{ question: 'Gift wrap?', answer: 'Yes.' }] };
  let reads = 0, failing = false;
  const app = await demoClient({ origin: 'https://platform.example', businessProfileUrl: 'https://business.example/.well-known/ucp', guestShopping: true, journalPath: path.join(dir, 'journal.sqlite'),
    remote: { loadProfile: async () => businessProfile('https://business.example'), transport: async url => {
      if (!String(url).endsWith('/store-policies')) return { status: 200, body: found };
      reads++; return failing ? { status: 503, body: {} } : { status: 200, body: policies };
    } } });
  t.after(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });
  const headers = { host: 'platform.example' };
  const first = await app.inject({ url: '/store-policies', headers });
  assert.equal(first.statusCode, 200); assert.deepEqual(first.json(), policies); assert.equal(first.headers['cache-control'], 'no-store');
  failing = true;
  assert.deepEqual((await app.inject({ url: '/store-policies', headers })).json(), policies, 'served from the five-minute cache');
  assert.equal(reads, 1);
  // A page served to a guest carries the dialog and no policy text of its own (it is read on demand).
  const page = await app.inject({ url: '/', headers });
  assert.match(page.body, /<dialog id="policy-dialog"/); assert.doesNotMatch(page.body, /Ships in 2-4 days/);
});

test('the web agent answers 503 for store policies it cannot read, and does not cache that', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'chat-policies-down-'));
  let reads = 0;
  const app = await demoClient({ origin: 'https://platform.example', businessProfileUrl: 'https://business.example/.well-known/ucp', guestShopping: true, journalPath: path.join(dir, 'journal.sqlite'),
    remote: { loadProfile: async () => businessProfile('https://business.example'), transport: async url => {
      if (String(url).endsWith('/store-policies')) { reads++; return { status: 200, body: { not: 'policies' } }; }
      return { status: 200, body: found };
    } } });
  t.after(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });
  for (let i = 0; i < 2; i++) {
    const response = await app.inject({ url: '/store-policies', headers: { host: 'platform.example' } });
    assert.equal(response.statusCode, 503); assert.deepEqual(response.json(), { error: 'store_policies_unavailable' });
  }
  assert.equal(reads, 2);
});

test('private replay signatures and thought text never reach HTTP, journal, UI or next-turn history', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'chat-private-'));
  const file = path.join(dir, 'journal.sqlite'); let rounds = 0;
  const app = await demoClient({ origin: 'https://platform.example', businessProfileUrl: 'https://business.example/.well-known/ucp', guestShopping: true, journalPath: file,
    model: async contents => {
      rounds++;
      if (rounds === 1) return { candidates: [{ content: { role: 'model', parts: [
        { text: 'PRIVATE_THOUGHT', thought: true },
        { functionCall: { name: 'search_catalog', args: { query: 'shirt' } }, thoughtSignature: 'PRIVATE_SIGNATURE' },
      ] } }] };
      if (rounds === 2) assert.match(JSON.stringify(contents), /PRIVATE_SIGNATURE/);
      else assert.doesNotMatch(JSON.stringify(contents), /PRIVATE_|thoughtSignature/);
      return { candidates: [{ content: { role: 'model', parts: [
        { text: 'PRIVATE_FINAL_THOUGHT', thought: true }, { text: 'Returned products.', thoughtSignature: 'PRIVATE_FINAL_SIGNATURE' },
      ] } }] };
    }, remote: { loadProfile: async () => businessProfile('https://business.example'), transport: async () => ({ status: 200, body: found }) } });
  const journal = new CommerceJournal(file);
  t.after(async () => { journal.close(); await app.close(); await rm(dir, { recursive: true, force: true }); });
  const page = await app.inject({ url: '/', headers: { host: 'platform.example' } });
  const cookie = String(page.headers['set-cookie']).split(';')[0]!;
  const csrf = /name="csrf" value="([^"]+)"/.exec(page.body)![1]!;
  const headers = { host: 'platform.example', origin: 'https://platform.example', cookie };
  for (const prompt of ['Find a shirt', 'Hello again']) {
    const response = await app.inject({ method: 'POST', url: '/chat', headers, payload: { prompt, csrf } });
    assert.equal(response.statusCode, 200); assert.equal(response.json().answer, 'Returned products.');
    const html = (await app.inject({ url: '/', headers })).body;
    const rows = journal.db.prepare('SELECT text,results FROM chat_messages').all();
    assert.doesNotMatch(JSON.stringify([response.body, html, rows]), /PRIVATE_|thoughtSignature|"thought"/);
  }
  assert.equal(rounds, 3);
});
