import {channelPolicy,setChannelPolicy} from '../apps/api/retailer-settings.ts';
import { randomUUID } from 'node:crypto';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { localPostgres, availablePort } from './local-postgres.ts';
import { database } from '../apps/api/db.ts';
import { authenticator } from '../apps/api/auth.ts';
import { apiServer } from '../apps/api/server.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { defaultMapping, type Scope } from '../packages/contracts/catalog.ts';
import { retailerItems } from '../packages/contracts/retailer-fixture.ts';
import { runImportJob } from '../apps/worker/jobs.ts';

console.log('ShowMeOut — local synthetic catalog demo (not an Auth0/Claude acceptance check)');
const pg = await localPostgres();
const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
const scope: Scope = { tenant: randomUUID(), environment: 'test' };
const retailerToken = randomUUID();
await seedRetailer(retailerDb);
const retailer = retailerServer(retailerDb, retailerToken);
const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
const port = await availablePort(); const origin = `http://127.0.0.1:${port}`;
const keys = await generateKeyPair('RS256'); const jwk = await exportJWK(keys.publicKey); jwk.kid = 'local-demo';
const issuer = 'https://local-test-issuer.example/';
const token = await new SignJWT({ sub: 'synthetic-operator', azp: 'local-demo', scope: 'catalog:read catalog:write', permissions: ['catalog:read', 'catalog:write'] })
  .setProtectedHeader({ alg: 'RS256', kid: 'local-demo' }).setIssuer(issuer).setAudience(`${origin}/mcp`).setIssuedAt().setExpirationTime('5m').sign(keys.privateKey);
const auth = authenticator({ issuer, audience: `${origin}/mcp`, clients: ['local-demo'] }, createLocalJWKSet({ keys: [jwk] }));
const api = apiServer(pool, { origin, issuer, scope, operatorSubjects:['synthetic-operator'], authenticate: auth });
const client = new Client({ name: 'showmeout-local-demo', version: '0.1.0' });
try {
  // Bootstrap the tenant before the API's database-backed request limiter runs.
  const { scoped } = await import('../apps/api/db.ts');
  await scoped(pool, scope, async db => {
    await db.query('INSERT INTO tenants VALUES($1,$2)', [scope.tenant, scope.environment]);
    await db.query('INSERT INTO catalogs(tenant_id,environment) VALUES($1,$2)', [scope.tenant, scope.environment]);
  });
  const policy=await channelPolicy(pool,scope);
  await setChannelPolicy(pool,scope,{expectedRevision:policy.revision,channels:{claude:true,web_agent:true}},'synthetic-demo-opt-in');
  await api.listen({ host: '127.0.0.1', port });
  const admin = async (endpoint: string, body: unknown) => {
    const response = await fetch(`${origin}${endpoint}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(`Admin request failed: ${response.status}`);
    return response.json();
  };
  const preview = await admin('/admin/mappings/preview', { items: retailerItems });
  console.log('Source → canonical preview:', JSON.stringify(preview, null, 2));
  const mapping = await admin('/admin/mappings', defaultMapping) as { id: string };
  await admin('/admin/imports', { mappingId: mapping.id });
  console.log('Durable import:', await runImportJob(pool, scope, retailerOrigin, retailerToken, true));
  await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)));
  console.log('MCP tools:', (await client.listTools()).tools.map(tool => tool.name).join(', '));
  const result = await client.callTool({ name: 'search_products', arguments: { query: 'ao thun' } });
  console.log('MCP search result:', JSON.stringify(result, null, 2));
  console.log('PASSED: retailer HTTP → approved mapping → PostgreSQL catalog → public MCP HTTP client without shopper authentication.');
  console.log('This run verifies public MCP catalog only. Guest commerce is opt-in; UCP requires a configured platform profile.');
} finally {
  await client.close(); await api.close(); await retailer.close();
  await pool.end(); await retailerDb.end(); await pg.postgres.stop();
}
