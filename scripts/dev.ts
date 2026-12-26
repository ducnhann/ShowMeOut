import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import { access, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { startDemoClient } from '../apps/demo-client/main.ts';
import { runLive } from './live-local.ts';
import {selectSession} from './shop-demo-session.ts';
import { liveDataRoot } from './local-postgres.ts';
import { heycupiePort } from '../apps/heycupie/server.ts';
import { mailboxPort } from '../apps/mock-retailer/mailbox.ts';

const services = [
  [3200, 'CLIENT_ORIGIN', 'demo-ucp-client.yml'],
  [3100, 'PUBLIC_ORIGIN', 'mcp-domain.yml'],
  [3101, 'RETAILER_HOSTED_ORIGIN', 'retailer-tunnel.yml'],
  [3201, 'PORTAL_ORIGIN', 'retailer-portal.yml'],
] as const;

export function checkPort(port: number) {
  return new Promise<void>((resolve, reject) => {
    const server = createServer();
    server.once('error', (err: NodeJS.ErrnoException) =>
      reject(new Error(`Cannot use 127.0.0.1:${port} (${err.code}). Stop the conflicting service first.`)));
    server.listen(port, '127.0.0.1', () => server.close(err => err ? reject(err) : resolve()));
  });
}

export function checkTenant(main: NodeJS.ProcessEnv, demo: NodeJS.ProcessEnv) {
  const journal = (env: NodeJS.ProcessEnv) => path.resolve(env.CLIENT_JOURNAL_PATH?.trim() || '.cache/ucp-client/journal.sqlite');
  if (!demo.TENANT_ID || demo.TENANT_ID.toLowerCase() === main.TENANT_ID?.toLowerCase() ||
      demo.LIVE_EMPTY_CATALOG !== '1' || !demo.CLIENT_JOURNAL_PATH ||
      !path.relative(journal(main), journal(demo)) ||
      !path.relative(liveDataRoot(main.LIVE_DATA_DIR), liveDataRoot(demo.LIVE_DATA_DIR, { emptyCatalog: true }))) {
    throw new Error('Use a separate TENANT_ID, LIVE_DATA_DIR and CLIENT_JOURNAL_PATH with LIVE_EMPTY_CATALOG=1 in .env.demo-tenant');
  }
}

// Only the child we spawn belongs to this run. Never kill an agent by name or take over a busy domain.
function openTunnel(port: number, origin: string, config: string, stop: AbortController) {
  const child = spawn('ngrok', ['http', String(port), '--url', origin, '--config', config, '--log=stdout', '--log-format=json'],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  return watchTunnel(child, port, origin, config, stop);
}

export function watchTunnel(child: ChildProcessByStdio<null, Readable, Readable>, port: number, origin: string, config: string, stop: AbortController) {
  const lines = createInterface({ input: child.stdout });
  let code = '';
  // An agent can print its account details. Only forward ngrok error codes.
  const inspect = (line: string) => { code = line.match(/ERR_NGROK_\d+/)?.[0] ?? code; };
  child.stderr.setEncoding('utf8').on('data', inspect);
  child.on('error', err => stop.abort(new Error(`[ngrok:${port}] ${err.message}`)));
  const closed = new Promise<void>(resolve => child.once('close', status => {
    if (!stop.signal.aborted) stop.abort(new Error(`[ngrok:${port}] ${code || 'agent exited (' + status + ')'}. Check ${config} and whether the domain is already online.`));
    resolve();
  }));
  const ready = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => stop.abort(new Error(`[ngrok:${port}] Timeout waiting for ${origin} ${code}`)), 45000);
    stop.signal.addEventListener('abort', () => {
      clearTimeout(timer);
      if (child.exitCode === null && child.signalCode === null) child.kill();
      reject(stop.signal.reason);
    }, { once: true });
    lines.on('line', line => {
      inspect(line);
      let entry;
      try { entry = JSON.parse(line); } catch { return; }
      if (entry?.msg === 'started tunnel' && (entry.url === origin || entry.url === origin + '/')) {
        clearTimeout(timer);
        console.log(`[ngrok:${port}] ${origin}`);
        resolve();
      }
    });
  });
  return { ready, closed };
}

export async function dev(args: string[], stop: AbortController) {
  const full = args.includes('--tunnels');
  const mode=args[0]==='--shops'?await selectSession(args.slice(1).filter(arg=>arg!=='--tunnels'),process.env):undefined;
  if(mode===false)return;
  if(mode)args=[];
  const env = process.env;
  if (args.some(arg => !['--tenant', '--tunnels'].includes(arg)) || env.LIVE_RESET === '1' || env.LIVE_FRESH === '1')
    throw new Error('Use pnpm dev, dev:full or dev:tenant. Reset and disposable databases require the separate dev:live commands.');
  if (env.APP_ENVIRONMENT === 'production') throw new Error('The local stack cannot run as production');
  if (args.includes('--tenant')) checkTenant(parseEnv(await readFile('.env', 'utf8')) as NodeJS.ProcessEnv, env);
  if (env.UCP_PLATFORM_PROFILE_URL && env.UCP_PLATFORM_PROFILE_URL.trim() !== new URL('/.well-known/ucp', env.CLIENT_ORIGIN).href)
    throw new Error('UCP_PLATFORM_PROFILE_URL must point to CLIENT_ORIGIN/.well-known/ucp');
  const commerce = env.MCP_COMMERCE_DEMO === 'enabled' || env.UCP_COMMERCE_DEMO === 'enabled';
  const portal = env.PORTAL_ORIGIN && env.PORTAL_CLIENT_ID && env.PORTAL_CLIENT_SECRET;
  if (full && (!commerce || !portal)) throw new Error('dev:full requires commerce and Portal settings for all four tunnels.');
  await Promise.all([...services.filter(([port]) => (port !== 3101 || commerce) && (port !== 3201 || portal)).map(([port]) => port), ...(mode ? [] : [heycupiePort]), ...((commerce || !mode) && !env.SMTP_HOST?.trim() ? [mailboxPort] : [])].map(checkPort));
  const tunnels: ReturnType<typeof openTunnel>[] = [];
  let client: Awaited<ReturnType<typeof startDemoClient>> | undefined;
  try {
    if (full) {
      const dir = env.NGROK_CONFIG_DIR || path.join(env.LOCALAPPDATA || '', 'Packages', 'ngrok.ngrok_1g87z0zv29zzc', 'LocalCache', 'Local', 'ngrok');
      const plans = services.map(([port, key, file]) => {
        const url = new URL(env[key] || '');
        if (url.protocol !== 'https:' || url.username || url.password || url.href !== url.origin + '/') throw new Error(`Invalid ${key}`);
        return { port, origin: url.origin, config: path.join(dir, file) };
      });
      await Promise.all(plans.map(t => access(t.config)));
      stop.signal.throwIfAborted();
      for (const t of plans) tunnels.push(openTunnel(t.port, t.origin, t.config, stop));
      await Promise.all(tunnels.map(t => t.ready));
    }
    stop.signal.throwIfAborted();
    client = await startDemoClient();
    console.log('[agent] ' + new URL(env.CLIENT_ORIGIN!).origin + ' · :3200');
    stop.signal.throwIfAborted();
    await runLive(stop.signal,mode,Boolean(mode&&!full));
    stop.signal.throwIfAborted();
  } finally {
    stop.abort();
    await Promise.all([client?.close(), ...tunnels.map(t => t.closed)]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // embedded-postgres installs async-exit-hook globally. Its SIGINT handler races
  // pg_ctl and its beforeExit handler forces code 0, even after a startup failure.
  // This CLI drains the servers and stops the database in runLive's finally block.
  const fromPostgres = createRequire(createRequire(import.meta.url).resolve('embedded-postgres'));
  const hooks = fromPostgres('async-exit-hook');
  for (const event of ['beforeExit', 'exit', 'SIGINT', 'SIGTERM']) hooks.unhookEvent(event);
  const stop = new AbortController();
  const shutdown = () => {
    if (!stop.signal.aborted) console.log('[dev] Stopping ShowMeOut…');
    stop.abort();
  };
  process.on('exit', () => stop.abort());
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  try { await dev(process.argv.slice(2), stop); }
  catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      console.error('[dev]', error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  }
}
