import assert from 'node:assert/strict';
import test from 'node:test';
import { mapItem, normalizeSearch, SourcePageSchema } from '../packages/contracts/catalog.ts';
import { retailerItems } from '../packages/contracts/retailer-fixture.ts';
import { readJson } from '../apps/api/retailer.ts';
import { fetchUcpProfile } from '../packages/contracts/ucp/remote.ts';

test('VND mapping rejects rounding, coercion and unsafe URLs; Vietnamese search preserves display separately', () => {
  assert.equal(mapItem(retailerItems[0]).priceMinor, 150000);
  for (const price of ['1.5','-1','150,000','1e5','NaN','9007199254740992']) assert.throws(() => mapItem({ ...retailerItems[0], gia_ban: price }));
  assert.equal(mapItem({ ...retailerItems[0], gia_ban: '150000.00' }).priceMinor, 150000);
  assert.throws(() => mapItem({ ...retailerItems[0], url: 'javascript:alert(1)' }));
  assert.equal(normalizeSearch(' Áo Đỏ '), 'ao do');
  assert.throws(() => SourcePageSchema.parse({ snapshot_id: 's', revision: 1, items: [], next_cursor: null, complete: false, total: 0 }));
});
test('retailer fetch refuses private targets and insecure nonlocal URLs', async () => {
  await assert.rejects(readJson(new URL('https://127.0.0.1/secrets'), 'never-send'), /private_source_address/);
  await assert.rejects(readJson(new URL('http://example.com/secrets'), 'never-send'), /https_required/);
});
test('UCP profile discovery refuses private or insecure addresses', async () => {
  await assert.rejects(fetchUcpProfile('https://127.0.0.1/.well-known/ucp'), /invalid_ucp_profile_url/);
  await assert.rejects(fetchUcpProfile('http://business.example/.well-known/ucp'), /invalid_ucp_profile_url/);
});
