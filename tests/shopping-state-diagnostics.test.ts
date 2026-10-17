import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { businessProfile } from '../apps/api/ucp.ts';
import { CommerceJournal } from '../apps/demo-client/journal.ts';
import { loadShoppingState } from '../apps/demo-client/shopping-controller.ts';
import { renderShoppingPage } from '../apps/demo-client/shopping-view.ts';
import { catalogSearchResponseFixture } from '../packages/contracts/ucp/fixtures.ts';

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
