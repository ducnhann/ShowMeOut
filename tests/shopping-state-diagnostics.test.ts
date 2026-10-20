import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { businessProfile } from '../apps/api/ucp.ts';
import { CommerceJournal } from '../apps/demo-client/journal.ts';
import { loadShoppingState, startFreshShoppingPanel } from '../apps/demo-client/shopping-controller.ts';
import { renderShoppingPage } from '../apps/demo-client/shopping-view.ts';
import { catalogSearchResponseFixture, completed, handoff } from '../packages/contracts/ucp/fixtures.ts';

test('active-cart HTTP failure is shown safely and keeps cart actions disabled', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'shopping-state-diagnostics-'));
  const journal = new CommerceJournal(path.join(directory, 'journal.sqlite'));
  const session = { id: 'owner', owner: 'owner', csrf: 'csrf', accessToken: 'Guest private-token', account: 'Guest shopper' };
  journal.db.prepare('INSERT INTO guests(id,csrf,expires) VALUES(?,?,?)').run('owner', 'csrf', Date.now() + 60000);
  journal.db.prepare('INSERT INTO shopping_state(owner) VALUES(?)').run('owner');
  try {
    const state = await loadShoppingState(journal, {
      businessProfileUrl: 'https://business.example/.well-known/ucp', platformProfileUrl: 'https://platform.example/.well-known/ucp',
      loadProfile: async () => businessProfile('https://business.example', true),
      transport: async address => {
        assert.equal(new URL(address).pathname, '/ucp/active-cart');
        return { status: 503, body: { error: 'PRIVATE_UPSTREAM_BODY' } };
      },
    }, session);
    assert.deepEqual(state.failure, { step: 'active_cart', category: 'http_error', httpStatus: 503 });
    const page = renderShoppingPage([{ role: 'model', text: 'Found products.', results: [{ query: 'shirt', response: catalogSearchResponseFixture }] }], session.csrf, false, true, state);
    assert.match(page, /Active cart read returned an HTTP error \(HTTP 503\)/);
    assert.match(page, /Current shopping state is unavailable\. Changes are disabled/);
    assert.match(page, /class="add-button"[^>]*disabled/);
    for (const secret of ['private-token', 'PRIVATE_UPSTREAM_BODY', 'business.example']) assert(!page.includes(secret));
  } finally {
    journal.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('a guest whose API session ended for inactivity is forgotten, so the next page starts a new guest', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'shopping-session-ended-'));
  const journal = new CommerceJournal(path.join(directory, 'journal.sqlite'));
  const session = { id: 'owner', owner: 'owner', csrf: 'csrf', accessToken: 'Guest ended-guest-proof', account: 'Guest shopper' };
  journal.db.prepare('INSERT INTO guests(id,csrf,expires) VALUES(?,?,?)').run('owner', 'csrf', Date.now() + 60000);
  journal.db.prepare('INSERT INTO shopping_state(owner) VALUES(?)').run('owner');
  try {
    const state = await loadShoppingState(journal, {
      businessProfileUrl: 'https://business.example/.well-known/ucp', platformProfileUrl: 'https://platform.example/.well-known/ucp',
      loadProfile: async () => businessProfile('https://business.example', true),
      transport: async () => ({ status: 401, body: { error: 'shopping_session_expired' } }),
    }, session);
    assert.deepEqual(state.failure, { step: 'shopping_session', category: 'http_error', httpStatus: 401 });
    assert.equal(journal.db.prepare('SELECT count(*) AS n FROM guests WHERE id=?').get('owner')!.n, 0);
    const page = renderShoppingPage([], session.csrf, false, true, state);
    assert.match(page, /Your guest shopping session ended after 30 minutes without activity/);
  } finally {
    journal.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('401 active-cart read reboots the same guest session once and retries once', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'shopping-session-recovery-'));
  const journal = new CommerceJournal(path.join(directory, 'journal.sqlite'));
  const proof = 'existing-guest-proof';
  const session = { id: 'owner', owner: 'owner', csrf: 'csrf', accessToken: 'Guest ' + proof, account: 'Guest shopper' };
  journal.db.prepare('INSERT INTO guests(id,csrf,expires) VALUES(?,?,?)').run('owner', 'csrf', Date.now() + 60000);
  journal.db.prepare('INSERT INTO shopping_state(owner) VALUES(?)').run('owner');
  const requests: string[] = [];
  try {
    const state = await loadShoppingState(journal, {
      businessProfileUrl: 'https://business.example/.well-known/ucp', platformProfileUrl: 'https://platform.example/.well-known/ucp',
      loadProfile: async () => businessProfile('https://business.example', true),
      transport: async (address, method, headers) => {
        const endpoint = method + ' ' + new URL(address).pathname;
        requests.push(endpoint);
        if (endpoint === 'GET /ucp/active-cart') return requests.filter(value => value === endpoint).length === 1
          ? { status: 401, body: { error: 'shopping_session_required' } }
          : { status: 200, body: { cart: null } };
        if (endpoint === 'POST /ucp/shopping-sessions') {
          assert.equal(headers?.['x-shopping-session'], proof);
          return { status: 200, body: {} };
        }
        assert.fail('Unexpected request: ' + endpoint);
      },
    }, session);
    assert.deepEqual(requests, ['GET /ucp/active-cart', 'POST /ucp/shopping-sessions', 'GET /ucp/active-cart']);
    assert.equal(state.unavailable, undefined);
    assert.equal(state.cart, undefined);
    assert.equal(requests.filter(value => value === 'POST /ucp/shopping-sessions').length, 1);
  } finally {
    journal.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('failed active-cart retry remains unavailable without another bootstrap or read', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'shopping-session-recovery-failed-'));
  const journal = new CommerceJournal(path.join(directory, 'journal.sqlite'));
  const session = { id: 'owner', owner: 'owner', csrf: 'csrf', accessToken: 'Guest same-proof', account: 'Guest shopper' };
  journal.db.prepare('INSERT INTO guests(id,csrf,expires) VALUES(?,?,?)').run('owner', 'csrf', Date.now() + 60000);
  journal.db.prepare('INSERT INTO shopping_state(owner) VALUES(?)').run('owner');
  let activeReads = 0, bootstraps = 0;
  try {
    const state = await loadShoppingState(journal, {
      businessProfileUrl: 'https://business.example/.well-known/ucp', platformProfileUrl: 'https://platform.example/.well-known/ucp',
      loadProfile: async () => businessProfile('https://business.example', true),
      transport: async address => {
        const endpoint = new URL(address).pathname;
        if (endpoint === '/ucp/active-cart') { activeReads++; return { status: 401, body: {} }; }
        if (endpoint === '/ucp/shopping-sessions') { bootstraps++; return { status: 200, body: {} }; }
        assert.fail('Unexpected request: ' + endpoint);
      },
    }, session);
    assert.equal(activeReads, 2);
    assert.equal(bootstraps, 1);
    assert.equal(state.unavailable, true);
    assert.deepEqual(state.failure, { step: 'active_cart', category: 'http_error', httpStatus: 401 });
  } finally {
    journal.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('unreadable saved checkout (403) is dropped once and does not lock the cart panel', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'shopping-stale-checkout-'));
  const journal = new CommerceJournal(path.join(directory, 'journal.sqlite'));
  const session = { id: 'owner', owner: 'owner', csrf: 'csrf', accessToken: 'Guest proof', account: 'Guest shopper' };
  const checkoutId = '11111111-1111-4111-8111-111111111111';
  journal.db.prepare('INSERT INTO guests(id,csrf,expires) VALUES(?,?,?)').run('owner', 'csrf', Date.now() + 60000);
  journal.db.prepare('INSERT INTO shopping_state(owner) VALUES(?)').run('owner');
  journal.db.prepare('INSERT INTO requests(key,owner,endpoint,method,path,body,response,created) VALUES(?,?,?,?,?,?,?,?)')
    .run('22222222-2222-4222-8222-222222222222', 'owner', 'https://business.example/ucp', 'POST', '/checkout-sessions', '{}',
      JSON.stringify({ status: 201, body: { id: checkoutId, status: 'requires_escalation' } }), Date.now());
  let checkoutReads = 0;
  const config = {
    businessProfileUrl: 'https://business.example/.well-known/ucp', platformProfileUrl: 'https://platform.example/.well-known/ucp',
    loadProfile: async () => businessProfile('https://business.example', true),
    transport: async (address: string) => {
      const endpoint = new URL(address).pathname;
      if (endpoint === '/ucp/active-cart') return { status: 200, body: { cart: null } };
      if (endpoint === '/ucp/checkout-sessions/' + checkoutId) { checkoutReads++; return { status: 403, body: { error: 'ownership_denied' } }; }
      assert.fail('Unexpected request: ' + endpoint);
    },
  };
  try {
    const first = await loadShoppingState(journal, config, session);
    assert.equal(first.unavailable, undefined);
    assert.equal(first.checkout, undefined);
    const second = await loadShoppingState(journal, config, session);
    assert.equal(second.unavailable, undefined);
    assert.equal(second.checkout, undefined);
    assert.equal(checkoutReads, 1);
  } finally {
    journal.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('a new chat starts with a clean cart panel: only checkouts still waiting for confirmation stay', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'shopping-fresh-'));
  const journal = new CommerceJournal(path.join(directory, 'journal.sqlite'));
  const future = new Date(Date.now() + 600000).toISOString(), past = new Date(Date.now() - 1000).toISOString();
  const checkout = (id: string, status: string, expires = future) => ({ body: { id, status, expires_at: expires } });
  journal.db.prepare('INSERT INTO shopping_state(owner,summary,checkouts) VALUES(?,?,?)').run('owner', 'Checkout expired or incomplete. No payment was collected.',
    JSON.stringify([checkout('done', 'completed'), checkout('old', 'requires_escalation', past), checkout('gone', 'incomplete', past), checkout('open', 'requires_escalation')]));
  try {
    startFreshShoppingPanel(journal, 'owner');
    const row = journal.db.prepare('SELECT summary,checkout,checkouts FROM shopping_state WHERE owner=?').get('owner')!;
    assert.equal(row.summary, null);
    assert.deepEqual(JSON.parse(String(row.checkouts)).map((entry: { body: { id: string } }) => entry.body.id), ['open']);
    assert.equal(JSON.parse(String(row.checkout)).id, 'open');
  } finally {
    journal.close();
    await rm(directory, { recursive: true, force: true });
  }
});

// The one summary line of the cart panel must not speak for a shop whose checkout is still waiting.
test('an order placed at one shop does not hide that another shop is still waiting for confirmation', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'shopping-two-shops-'));
  const journal = new CommerceJournal(path.join(directory, 'journal.sqlite'));
  const session = { id: 'owner', owner: 'owner', csrf: 'csrf', accessToken: 'Guest proof', account: 'Guest shopper' };
  journal.db.prepare('INSERT INTO guests(id,csrf,expires) VALUES(?,?,?)').run('owner', 'csrf', Date.now() + 60000);
  const remembered = (ids: string[]) => JSON.stringify(ids.map(id => ({ body: { id, status: 'requires_escalation' } })));
  const config = (bodies: Record<string, object>) => ({
    businessProfileUrl: 'https://business.example/.well-known/ucp', platformProfileUrl: 'https://platform.example/.well-known/ucp',
    loadProfile: async () => businessProfile('https://business.example', true),
    transport: async (address: string) => {
      const endpoint = new URL(address).pathname;
      if (endpoint === '/ucp/active-cart') return { status: 200, body: { cart: null } };
      const body = bodies[endpoint.split('/').at(-1)!];
      if (body) return { status: 200, body };
      assert.fail('Unexpected request: ' + endpoint);
    },
  });
  try {
    // Shop B (the newest checkout) is done; shop A is still waiting.
    journal.db.prepare('INSERT INTO shopping_state(owner,checkouts) VALUES(?,?)').run('owner', remembered(['shop-a', 'shop-b']));
    const mixed = await loadShoppingState(journal, config({ 'shop-a': { ...handoff, id: 'shop-a' }, 'shop-b': { ...completed, id: 'shop-b' } }), session);
    assert.equal(mixed.summary, undefined);
    assert.deepEqual(mixed.checkouts?.map(entry => entry.body.status), ['requires_escalation', 'completed']);
    // Every shop done: the summary may say so.
    journal.db.prepare('UPDATE shopping_state SET checkouts=? WHERE owner=?').run(remembered(['shop-a', 'shop-b']), 'owner');
    const done = await loadShoppingState(journal, config({ 'shop-a': { ...completed, id: 'shop-a' }, 'shop-b': { ...completed, id: 'shop-b' } }), session);
    assert.equal(done.summary, 'Order placed. No payment was collected.');
  } finally {
    journal.close();
    await rm(directory, { recursive: true, force: true });
  }
});
