import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { portalFixture } from '../../../tests/fixtures/retailer-portal.ts';
import { englishMapping } from '../../../tests/fixtures/retailer-adapter.ts';

test('overview wire sizes with 20 approved mappings', { timeout: 120000 }, async () => {
  const f = await portalFixture();
  try {
    const origin = 'http://127.0.0.1:' + (f.api!.server.address() as any).port;
    const h = { authorization: 'Bearer ' + f.token, 'content-type': 'application/json' };
    for (let i = 0; i < 20; i++) {
      const m = JSON.parse(JSON.stringify(englishMapping));
      m.sourceRevisionLabel = undefined;
      m.fields.title = 'title_field_' + i;
      const r = await fetch(origin + '/admin/mappings', { method: 'POST', headers: h, body: JSON.stringify(m) });
      assert.equal(r.status, 200, await r.text());
    }
    const login = await f.portal!.inject({ url: '/login', headers: { host: 'operator.example' } });
    const cookie = String(login.headers['set-cookie']).split(';')[0]!;
    f.wireReads.length = 0;
    const page = await f.portal!.inject({ url: '/', headers: { host: 'operator.example', cookie } });
    const out = { pageStatus: page.statusCode, limit: 262144, wire: f.wireReads, h1: /<h1[^>]*>([^<]*)/.exec(page.body)?.[1] };
    console.log(JSON.stringify(out));
    writeFileSync('output/handoff1/item3/probe-bytes.out.json', JSON.stringify(out, null, 1));
    assert.equal(page.statusCode, 200);
  } finally { await f.close(); }
});
