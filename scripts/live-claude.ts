import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { MCP_APP_URI } from '../apps/api/mcp-app.ts';

// One-command setup for trying the MCP Apps view in real Claude: opens two public HTTPS tunnels (API 3100 and retailer 3101),
// starts the disposable live stack with guest MCP commerce enabled, then checks the public /mcp endpoint like a host would.
// Needs `cloudflared` (winget install --id Cloudflare.cloudflared; found on PATH, at its default install location or via CLOUDFLARED_PATH)
// unless TUNNEL_API_URL and TUNNEL_RETAILER_URL are set.
// Synthetic data only. The tunnels are public while this runs; Ctrl+C stops everything.
const VIEW_URI = MCP_APP_URI;
const VIEW_MIME = 'text/html;profile=mcp-app';
const viewTools = ['search_products', 'get_product', 'execute_mutation', 'recover_mutation', 'get_cart', 'get_checkout'];
const tunnels: ChildProcess[] = [];
const stopTunnels = () => { for (const child of tunnels) if (!child.killed) child.kill(); };
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
// A terminal opened before the winget install keeps the old PATH, so also try the installer's default locations.
const cloudflared = process.env.CLOUDFLARED_PATH || [
  `${process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'}\\cloudflared\\cloudflared.exe`,
  `${process.env.ProgramFiles ?? 'C:\\Program Files'}\\cloudflared\\cloudflared.exe`,
].find(path => process.platform === 'win32' && existsSync(path)) || 'cloudflared';
const portInUse = (port: number) => new Promise<boolean>(resolve => {
  const socket = createConnection({ host: '127.0.0.1', port });
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});

function openTunnel(port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cloudflared, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
    tunnels.push(child);
    let settled = false;
    const finish = (error?: Error, url?: string) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      if (error) reject(error); else resolve(url!);
    };
    const timer = setTimeout(() => finish(new Error(`The tunnel for port ${port} did not report an address within 60 seconds.`)), 60_000);
    const onData = (chunk: Buffer) => {
      for (const match of chunk.toString().matchAll(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/g)) {
        if (match[0] !== 'https://api.trycloudflare.com') { finish(undefined, match[0]); return; }
      }
    };
    child.stdout?.on('data', onData); child.stderr?.on('data', onData);
    child.once('error', error => finish((error as NodeJS.ErrnoException).code === 'ENOENT'
      ? new Error('cloudflared was not found. Install it with: winget install --id Cloudflare.cloudflared (then open a new terminal), or set TUNNEL_API_URL and TUNNEL_RETAILER_URL to your own HTTPS tunnels.')
      : error));
    child.once('exit', code => finish(new Error(`cloudflared for port ${port} exited early (code ${code}).`)));
  });
}

type Check = { name: string; ok: boolean; detail?: string };
async function preflight(api: string): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail?: string) => { checks.push({ name, ok, ...(detail ? { detail } : {}) }); };
  const health = await fetch(`${api}/health`, { signal: AbortSignal.timeout(10_000) });
  const body = await health.json() as { mcpAuth?: string; commerce?: string };
  add('/health: public MCP without OAuth, commerce enabled', health.ok && body.mcpAuth === 'none' && body.commerce === 'demo_enabled', JSON.stringify(body));
  const client = new Client({ name: 'live-claude-preflight', version: '1' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(`${api}/mcp`)));
    const tools = (await client.listTools()).tools;
    const missing = viewTools.filter(name => (tools.find(tool => tool.name === name)?._meta?.ui as { resourceUri?: string } | undefined)?.resourceUri !== VIEW_URI);
    add('6 display tools point at the ui:// view', missing.length === 0, missing.length ? `missing: ${missing.join(', ')}` : undefined);
    const view = (await client.readResource({ uri: VIEW_URI })).contents[0];
    const html = view && 'text' in view ? view.text : '';
    add('view resource has the MCP Apps mime type and HTML', view?.mimeType === VIEW_MIME && html.includes('ui/initialize'), view?.mimeType);
    const found = await client.callTool({ name: 'search_products', arguments: { query: 'tee' } });
    const structured = found.structuredContent as { kind?: string; items?: { title: string }[] } | undefined;
    add('search_products returns product cards data', structured?.kind === 'products' && (structured.items?.length ?? 0) > 0, `${structured?.items?.length ?? 0} items`);
  } finally { await client.close(); }
  return checks;
}

async function preflightWithRetry(api: string): Promise<Check[]> {
  // A fresh quick tunnel can take a little while before its hostname resolves everywhere.
  let last: unknown;
  for (let attempt = 0; attempt < 20; attempt++) {
    try { return await preflight(api); } catch (error) { last = error; await sleep(3_000); }
  }
  return [{ name: 'public endpoint reachable', ok: false, detail: last instanceof Error ? last.message : String(last) }];
}

const presetApi = process.env.TUNNEL_API_URL?.replace(/\/$/, ''); const presetRetailer = process.env.TUNNEL_RETAILER_URL?.replace(/\/$/, '');
if (Boolean(presetApi) !== Boolean(presetRetailer)) throw new Error('Set both TUNNEL_API_URL and TUNNEL_RETAILER_URL, or neither.');
if (await portInUse(3100) || await portInUse(3101)) {
  console.error('Port 3100 or 3101 is already in use: another `pnpm dev:claude` (or the live stack) is probably still running in another terminal. Use that one, or stop it with Ctrl+C there first.');
  process.exit(1);
}
let api: string; let retailer: string;
try {
  if (presetApi && presetRetailer) { api = presetApi; retailer = presetRetailer; }
  else {
    console.log('Opening two public HTTPS tunnels (API 3100, retailer 3101)...');
    [api, retailer] = await Promise.all([openTunnel(3100), openTunnel(3101)]);
  }
} catch (error) {
  stopTunnels();
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
console.log(`API origin:      ${api}\nRetailer origin: ${retailer}\nStarting the disposable live stack (first start may take a minute)...`);

// Operator (Auth0) settings are only for /admin; guest shopping and the public /mcp need none of them. Placeholders are inert.
const env: NodeJS.ProcessEnv = { ...process.env,
  PUBLIC_ORIGIN: api, AUTH_AUDIENCE: `${api}/mcp`,
  AUTH_ISSUER: process.env.AUTH_ISSUER || 'https://operator-not-configured.invalid/',
  AUTH_CLIENT_IDS: process.env.AUTH_CLIENT_IDS || 'operator-not-configured',
  AUTH_OPERATOR_SUBJECTS: process.env.AUTH_OPERATOR_SUBJECTS || randomUUID(),
  RETAILER_HOSTED_ORIGIN: retailer, MCP_COMMERCE_DEMO: 'enabled', UCP_COMMERCE_DEMO: 'disabled', UCP_PLATFORM_PROFILE_URL: '',
  TENANT_ID: process.env.TENANT_ID || randomUUID(), APP_ENVIRONMENT: process.env.APP_ENVIRONMENT || 'demo' };
const stack = spawn(process.execPath, ['--import', 'tsx', 'scripts/live-local.ts', '--fresh'], { env, stdio: ['inherit', 'pipe', 'inherit'] });
let reported = false;
stack.stdout?.on('data', (chunk: Buffer) => {
  process.stdout.write(chunk);
  if (reported || !chunk.toString().includes('ShowMeOut is ready')) return;
  reported = true;
  void preflightWithRetry(api).then(checks => {
    console.log('\n=== Public endpoint check ===');
    for (const check of checks) console.log(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name}${check.detail ? `  (${check.detail})` : ''}`);
    if (checks.every(check => check.ok)) {
      console.log(`\nReady for Claude.\n  1. Claude > Settings > Connectors > Add custom connector\n  2. URL: ${api}/mcp   (leave OAuth fields empty)\n  3. Follow docs/CLAUDE_APPS_ACCEPTANCE.md\nThese addresses change every run, so add the connector again after a restart. Press Ctrl+C here to stop.`);
    } else console.log('\nFix the failing checks before trying Claude. Press Ctrl+C to stop.');
  });
});
// Ctrl+C reaches the live stack too (same console), which stops its own databases; wait for it, then close the tunnels.
process.on('SIGINT', () => { /* the stack handles the same signal and exits */ });
stack.once('exit', code => { stopTunnels(); process.exit(code ?? 0); });
