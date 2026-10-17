import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchUcpProfile, requestUcpJson } from '../packages/contracts/ucp/remote.ts';

test('JSON requests accept query parameters while retaining HTTPS address checks', async () => {
  await assert.rejects(requestUcpJson('https://localhost/admin/sales?days=7', 'GET'), /unsafe_ucp_profile_address/);
});

test('UCP profile URLs still reject query parameters and fragments', async () => {
  for (const suffix of ['?days=7', '#profile']) {
    await assert.rejects(fetchUcpProfile(`https://business.example/.well-known/ucp${suffix}`), /invalid_ucp_profile_url/);
  }
});
