import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { demoClient } from '../apps/demo-client/main.ts';
import { CommerceJournal, MAX_CONVERSATIONS_PER_OWNER, MAX_MESSAGES_PER_CONVERSATION } from '../apps/demo-client/journal.ts';
import { renderShoppingPage } from '../apps/demo-client/shopping-view.ts';
import { businessProfile } from '../apps/api/ucp.ts';
import { catalogSearchResponseFixture as found } from '../packages/contracts/ucp/fixtures.ts';

const host = 'platform.example';
async function setup(t: TestContext) {
  const dir = await mkdtemp(path.join(tmpdir(), 'shopping-convo-'));
  const file = path.join(dir, 'journal.sqlite');
  const seen: string[] = []; const transports: string[] = [];
  const app = await demoClient({ origin: `https://${host}`, businessProfileUrl: 'https://business.example/.well-known/ucp', guestShopping: true, journalPath: file,
    model: async contents => {
      seen.push(JSON.stringify(contents));
      return contents.at(-1)?.parts.some(part => part.functionResponse) ? { candidates: [{ content: { role: 'model', parts: [{ text: 'Returned products.' }] } }] } :
        { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'search_catalog', args: { query: 'shirt' } } }] } }] };
    },
    remote: { loadProfile: async () => businessProfile('https://business.example'), transport: async (address, method) => { transports.push(String(method) + ' ' + String(address)); if (method === 'POST' && String(address).endsWith('/carts')) return { status: 422, body: { messages: [{ type: 'error', code: 'out_of_stock', content: 'CART_DENIED', severity: 'recoverable' }] } }; return { status: 200, body: found }; } } });
  const journal = new CommerceJournal(file);
  t.after(async () => { journal.close(); await app.close(); await rm(dir, { recursive: true, force: true }); });
  const guest = async () => {
    const page = await app.inject({ url: '/', headers: { host } });
    const cookie = String(page.headers['set-cookie']).split(';')[0]!;
    return { cookie, csrf: /name="csrf" value="([^"]+)"/.exec(page.body)![1]!, headers: { host, origin: `https://${host}`, cookie }, page,
      owner: () => String(journal.db.prepare('SELECT id FROM guests WHERE csrf=?').get(/name="csrf" value="([^"]+)"/.exec(page.body)![1]!)!.id) };
  };
  return { app, journal, guest, seen, transports, file, dir };
}

test('cart refresh returns only the current guest’s panel without loading the conversation', async t => {
  const { app, guest, seen } = await setup(t);
  const a = await guest(), b = await guest();
  const response = await app.inject({ url: '/shopping/panel', headers: a.headers });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const panel = response.json();
  assert.match(panel.cartButton, /id="cart-button"/);
  assert(panel.commerce.includes('data-csrf="' + a.csrf + '"'));
  assert(!response.body.includes(b.csrf));
  assert.doesNotMatch(response.body, /transcript|composer|sidebar/);
  assert.equal(seen.length, 0);
});

test('a new guest sees the static welcome, which is not saved or sent to the model', async t => {
  const { guest, journal, seen } = await setup(t);
  const a = await guest();
  assert.match(a.page.body, /class="onboarding"/); assert.match(a.page.body, /Welcome to ShowMeOut/);
  assert.match(a.page.body, /<aside id="sidebar"[\s\S]*No saved conversations yet[\s\S]*<main id="content"/);
  assert.deepEqual(journal.conversations(a.owner()), []);
  assert.equal(seen.length, 0);
});

test('first message creates a saved conversation; history is scoped to the selected conversation', async t => {
  const { app, guest, journal, seen } = await setup(t);
  const a = await guest(); const owner = a.owner();
  const first = await app.inject({ method: 'POST', url: '/chat', headers: a.headers, payload: { prompt: 'FIRST_TOPIC', csrf: a.csrf } });
  assert.equal(first.statusCode, 200, first.body);
  const one = first.json().conversationId as string; assert.match(one, /^[0-9a-f-]{36}$/);
  const create = await app.inject({ method: 'POST', url: '/conversations', headers: a.headers, payload: { csrf: a.csrf } });
  assert.equal(create.statusCode, 303); const two = /\?c=([0-9a-f-]+)/.exec(String(create.headers.location))![1]!; assert.notEqual(two, one);
  const fresh = await app.inject({ url: `/?c=${two}`, headers: a.headers });
  assert.doesNotMatch(fresh.body, /FIRST_TOPIC<\/p>/); assert.match(fresh.body, /class="onboarding"/);
  assert.match(fresh.body, new RegExp(`data-conversation="${two}"`));
  seen.length = 0;
  assert.equal((await app.inject({ method: 'POST', url: '/chat', headers: a.headers, payload: { prompt: 'SECOND_TOPIC', csrf: a.csrf, conversationId: two } })).statusCode, 200);
  assert.doesNotMatch(seen.join('\n'), /FIRST_TOPIC/);
  assert.equal(journal.conversations(owner).length, 2);
  assert.deepEqual(journal.conversations(owner).map(item => item.title).sort(), ['FIRST_TOPIC', 'SECOND_TOPIC']);
  const list = await app.inject({ url: `/?c=${one}`, headers: a.headers });
  assert.match(list.body, /aria-current="page">FIRST_TOPIC</); assert.match(list.body, /SECOND_TOPIC/);
  // An empty newest conversation is reused instead of piling up empty chats.
  const empty = await app.inject({ method: 'POST', url: '/conversations', headers: a.headers, payload: { csrf: a.csrf } });
  const again = await app.inject({ method: 'POST', url: '/conversations', headers: a.headers, payload: { csrf: a.csrf } });
  assert.equal(empty.headers.location, again.headers.location);
  assert.equal((await app.inject({ method: 'POST', url: '/conversations', headers: { ...a.headers, origin: 'https://evil.example' }, payload: { csrf: a.csrf } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/conversations', headers: a.headers, payload: { csrf: 'wrong' } })).statusCode, 403);
});

test('reopening restores transcript and catalog results with no model, UCP or commerce calls', async t => {
  const { app, guest, transports, seen } = await setup(t);
  const a = await guest();
  const sent = await app.inject({ method: 'POST', url: '/chat', headers: a.headers, payload: { prompt: 'RESTORE_ME', csrf: a.csrf } });
  const id = sent.json().conversationId as string;
  const other = await app.inject({ method: 'POST', url: '/conversations', headers: a.headers, payload: { csrf: a.csrf } });
  assert.equal(other.statusCode, 303);
  const modelCalls = seen.length; const before = transports.length;
  const page = await app.inject({ url: `/?c=${id}`, headers: a.headers });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /RESTORE_ME/); assert.match(page.body, /Returned products\./);
  assert.match(page.body, /class="product-rail"/); assert.match(page.body, /Blue tee/);
  assert.doesNotMatch(page.body, /class="onboarding"/);
  assert.equal(seen.length, modelCalls, 'no model call on reopen');
  // The page load refreshes the current shopping session as any GET / does (session + current cart read); it must not write carts or checkouts or search the catalog.
  const calls = transports.slice(before).filter(call => !/^POST .*\/shopping-sessions$|^GET .*\/active-cart$/.test(call));
  assert.deepEqual(calls, [], 'reopen performs no catalog, cart or checkout calls');
  assert.doesNotMatch(page.body, /sessionStorage/);
});

test('another owner cannot read or write a conversation: 404', async t => {
  const { app, guest } = await setup(t);
  const a = await guest(); const b = await guest();
  const id = (await app.inject({ method: 'POST', url: '/chat', headers: a.headers, payload: { prompt: 'PRIVATE_A', csrf: a.csrf } })).json().conversationId as string;
  const read = await app.inject({ url: `/?c=${id}`, headers: b.headers });
  assert.equal(read.statusCode, 404); assert.doesNotMatch(read.body, /PRIVATE_A/);
  const write = await app.inject({ method: 'POST', url: '/chat', headers: b.headers, payload: { prompt: 'x', csrf: b.csrf, conversationId: id } });
  assert.equal(write.statusCode, 404);
  const ended = await app.inject({ url: '/?c=00000000-0000-4000-8000-000000000000', headers: a.headers });
  assert.equal(ended.statusCode, 404);
  // An unknown or ended chat: a small card with one line and one button to start over.
  assert.match(ended.body, /<h1>This chat has ended<\/h1>/); assert.match(ended.body, /<a class="start" href="\/">Start a new chat<\/a>/);
  assert.equal((ended.body.match(/<a /g) ?? []).length, 1);
  assert.doesNotMatch((await app.inject({ url: '/', headers: b.headers })).body, /PRIVATE_A/);
});

test('guest expiry removes conversations and their messages', async t => {
  const { app, guest, journal } = await setup(t);
  const a = await guest(); const owner = a.owner();
  await app.inject({ method: 'POST', url: '/chat', headers: a.headers, payload: { prompt: 'EXPIRING', csrf: a.csrf } });
  assert.equal(journal.conversations(owner).length, 1);
  journal.db.prepare('UPDATE guests SET expires=0 WHERE id=?').run(owner);
  assert.deepEqual(journal.conversations(owner), []); assert.deepEqual(journal.chat(owner), []);
  await app.inject({ url: '/', headers: { host } }); // an uncookied GET runs the expiry sweep
  assert.equal(Number(journal.db.prepare('SELECT count(*) AS n FROM conversations WHERE owner=?').get(owner)!.n), 0);
  assert.equal(Number(journal.db.prepare('SELECT count(*) AS n FROM chat_messages WHERE owner=?').get(owner)!.n), 0);
});

test('conversation and message caps are enforced per owner and per conversation', async t => {
  const { guest, journal } = await setup(t);
  const owner = (await guest()).owner(); const other = (await guest()).owner();
  const ids = Array.from({ length: MAX_CONVERSATIONS_PER_OWNER + 3 }, (_, i) => {
    const id = journal.createConversation(owner); journal.appendChat(owner, { role: 'user', text: 'c' + i }, id); return id;
  });
  const kept = journal.conversations(owner).map(item => item.id);
  assert.equal(kept.length, MAX_CONVERSATIONS_PER_OWNER);
  assert(!kept.includes(ids[0]!) && kept.includes(ids.at(-1)!));
  assert.equal(Number(journal.db.prepare('SELECT count(*) AS n FROM chat_messages WHERE owner=?').get(owner)!.n), MAX_CONVERSATIONS_PER_OWNER);
  const long = ids.at(-1)!;
  for (let i = 0; i < MAX_MESSAGES_PER_CONVERSATION + 5; i++) journal.appendChat(owner, { role: 'user', text: 'm' + i }, long);
  assert.equal(journal.chat(owner, long).length, MAX_MESSAGES_PER_CONVERSATION);
  assert.equal(journal.chat(owner, long).at(-1)!.text, 'm' + (MAX_MESSAGES_PER_CONVERSATION + 4));
  assert.equal(journal.conversations(other).length, 0);
  assert.throws(() => journal.appendChat(other, { role: 'user', text: 'x' }, long), /conversation_not_found/);
});

test('an old-schema journal upgrades: the flat transcript becomes one conversation', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'shopping-migrate-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'old.sqlite');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE guests(id TEXT PRIMARY KEY,csrf TEXT NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE chat_messages(id INTEGER PRIMARY KEY,owner TEXT NOT NULL,role TEXT NOT NULL,text TEXT NOT NULL,results TEXT);`);
  old.prepare('INSERT INTO guests(id,csrf,expires) VALUES(?,?,?)').run('owner-1', 'csrf', Date.now() + 60000);
  old.prepare('INSERT INTO chat_messages(owner,role,text,results) VALUES(?,?,?,?)').run('owner-1', 'user', 'LEGACY_QUESTION', null);
  old.prepare('INSERT INTO chat_messages(owner,role,text,results) VALUES(?,?,?,?)').run('owner-1', 'model', 'legacy answer', JSON.stringify([{ query: 'shirt', response: found }]));
  old.close();
  for (const round of [1, 2]) { // opening twice must be idempotent
    const journal = new CommerceJournal(file);
    try {
      const list = journal.conversations('owner-1');
      assert.equal(list.length, 1, 'round ' + round); assert.equal(list[0]!.title, 'LEGACY_QUESTION');
      const messages = journal.chat('owner-1', list[0]!.id);
      assert.deepEqual(messages.map(message => message.text), ['LEGACY_QUESTION', 'legacy answer']);
      assert(messages[1]!.results?.length);
    } finally { journal.close(); }
  }
});

test('backups still exclude conversations and chat text', async t => {
  const { journal, guest, dir } = await setup(t);
  const owner = (await guest()).owner();
  journal.appendChat(owner, { role: 'user', text: 'NOT_IN_BACKUP' });
  const target = path.join(dir, 'backup.sqlite'); journal.backupRequests(target);
  const copy = new DatabaseSync(target);
  try {
    assert.equal(Number(copy.prepare('SELECT count(*) AS n FROM conversations').get()!.n), 0);
    assert.equal(Number(copy.prepare('SELECT count(*) AS n FROM chat_messages').get()!.n), 0);
  } finally { copy.close(); }
});

test('sidebar markup is a labelled navigation next to the main region and escapes titles', () => {
  const page = renderShoppingPage([], 'csrf', false, true, undefined, { conversations: [{ id: 'a1', title: '<b>x</b>' }, { id: 'b2', title: '' }], selected: 'b2' });
  assert.match(page, /<nav aria-label="Saved conversations"><ul><li><a href="\/\?c=a1">&lt;b&gt;x&lt;\/b&gt;<\/a><\/li><li><a href="\/\?c=b2" aria-current="page">New chat<\/a>/);
  assert.match(page, /<form class="new-chat" method="post" action="\/conversations"><input type="hidden" name="csrf" value="csrf">/);
  assert.match(page, /<form id="composer"[^>]*data-conversation="b2"/);
});

test('cart actions never write into a conversation; history never starts with a model turn', async t => {
  const { app, guest, journal, seen } = await setup(t);
  const a = await guest(); const owner = a.owner();
  const older = (await app.inject({ method: 'POST', url: '/chat', headers: a.headers, payload: { prompt: 'OLDER_TOPIC', csrf: a.csrf } })).json().conversationId as string;
  const newest = (await app.inject({ method: 'POST', url: '/chat', headers: a.headers, payload: { prompt: 'NEWEST_TOPIC', csrf: a.csrf } }));
  assert.equal(newest.statusCode, 200);
  const emptyId = /\?c=([0-9a-f-]+)/.exec(String((await app.inject({ method: 'POST', url: '/conversations', headers: a.headers, payload: { csrf: a.csrf } })).headers.location))![1]!;
  const snapshot = () => JSON.stringify([journal.conversations(owner), journal.db.prepare('SELECT conversation_id,role,text FROM chat_messages ORDER BY id').all()]);
  const before = snapshot();
  const key = (await import('node:crypto')).randomUUID();
  journal.prepare({ owner, key, endpoint: 'https://business.example/ucp', method: 'POST', path: '/carts', body: { line_items: [] } });
  const recovered = await app.inject({ method: 'POST', url: '/commerce/recover', headers: { ...a.headers, 'x-shopping-action': 'json' }, payload: { csrf: a.csrf, key } });
  assert.match(recovered.json().summary, /^Request rejected\. CART_DENIED/, recovered.body);
  assert.equal(snapshot(), before, 'cart summary altered no conversation, title or order');
  assert.deepEqual(journal.chat(owner, emptyId), []);
  assert(!journal.conversations(owner).some(item => item.title === 'Shopping activity'));
  assert.match((await app.inject({ url: `/?c=${older}`, headers: a.headers })).body, /Request rejected\. CART_DENIED/, 'the cart panel still shows the confirmed summary');
  // Defense for already-stored data: a conversation that starts with a model message is replayed from its first user turn.
  journal.db.prepare('INSERT INTO chat_messages(owner,role,text,results,conversation_id) VALUES(?,?,?,?,?)').run(owner, 'model', 'STORED_MODEL_FIRST', null, emptyId);
  seen.length = 0;
  assert.equal((await app.inject({ method: 'POST', url: '/chat', headers: a.headers, payload: { prompt: 'AFTER_STORED', csrf: a.csrf, conversationId: emptyId } })).statusCode, 200);
  const contents = JSON.parse(seen[0]!) as { role: string; parts: { text?: string }[] }[];
  assert.equal(contents[0]!.role, 'user'); assert.doesNotMatch(seen[0]!, /STORED_MODEL_FIRST/);
});

test('New chat and replies return the selected conversation in place for the web app', async t => {
  const { app, guest } = await setup(t);
  const a = await guest();
  const headers = { ...a.headers, 'x-chat-view': 'html' };
  const created = await app.inject({ method: 'POST', url: '/conversations', headers, payload: { csrf: a.csrf } });
  assert.equal(created.statusCode, 200);
  const { conversationId, view } = created.json();
  assert(view.empty && view.navigation.includes(conversationId));
  assert.match(view.content, /class="onboarding"/);
  const reply = await app.inject({ method: 'POST', url: '/chat', headers,
    payload: { csrf: a.csrf, conversationId, prompt: '<b>shirt</b>' } });
  assert.equal(reply.statusCode, 200);
  const saved = reply.json();
  assert.equal(saved.conversationId, conversationId);
  assert.equal(saved.view.empty, false);
  assert.match(saved.view.content, /&lt;b&gt;shirt&lt;\/b&gt;/);
  assert.match(saved.view.content, /Returned products/);
  assert.doesNotMatch(reply.body, /<b>shirt|id="composer"|<!doctype/);
});

test('POST /conversations works as the real HTML form (urlencoded) and rejects a bad token', async t => {
  const { app, guest } = await setup(t);
  const a = await guest();
  const form = { ...a.headers, 'content-type': 'application/x-www-form-urlencoded' };
  const ok = await app.inject({ method: 'POST', url: '/conversations', headers: form, payload: 'csrf=' + encodeURIComponent(a.csrf) });
  assert.equal(ok.statusCode, 303); assert.match(String(ok.headers.location), /^\/\?c=[0-9a-f-]{36}$/);
  assert.equal((await app.inject({ url: String(ok.headers.location), headers: a.headers })).statusCode, 200);
  assert.equal((await app.inject({ method: 'POST', url: '/conversations', headers: form, payload: 'csrf=wrong' })).statusCode, 403);
});
