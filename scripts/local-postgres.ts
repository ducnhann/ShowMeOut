import { lstatSync, rmSync } from 'node:fs';
import { mkdir, cp, access, readFile, writeFile, rm, chown, readdir } from 'node:fs/promises';
import { randomUUID, randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { migrate } from './migrate.ts';

export async function availablePort() {
  const socket = createServer();
  await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
  const address = socket.address();
  if (!address || typeof address === 'string') throw new Error('No local port');
  const port = address.port;
  await new Promise<void>((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  return port;
}
// Postgres refuses to run as root. Run as root on Linux (a container, CI image or sudo), embedded-postgres starts it as the system
// user "postgres" instead, which cannot write a data directory root just created or copied. Hand the data directory to that user
// (the whole tree, for a copied cold snapshot). Not root, or Windows: nothing to do.
async function ownForPostgres(directory: string) {
  if (process.platform === 'win32' || process.getuid?.() !== 0) return;
  const id = async (flag: string) => Number((await promisify(execFile)('id', [flag, 'postgres'])).stdout.trim());
  const [uid, gid] = await Promise.all([id('-u'), id('-g')]).catch(() => {
    throw new Error('Running as root needs a "postgres" system user for the embedded database (for example: useradd --system postgres).');
  });
  const walk = async (target: string): Promise<void> => {
    await chown(target, uid, gid);
    for (const entry of await readdir(target, { withFileTypes: true }).catch(() => [])) {
      const child = path.join(target, entry.name);
      if (entry.isDirectory()) await walk(child); else await chown(child, uid, gid);
    }
  };
  await mkdir(directory, { recursive: true }); await walk(directory);
}
// On Windows the bundled stop is not reliable; stop through pg_ctl for exactly this data directory.
async function windowsStop(postgres: EmbeddedPostgres, directory: string) {
  if (process.platform !== 'win32') return;
  const require = createRequire(createRequire(import.meta.url).resolve('embedded-postgres'));
  const { pg_ctl } = await import(pathToFileURL(require.resolve('@embedded-postgres/windows-x64')).href);
  let stopped = false;
  postgres.stop = async () => {
    if (stopped) return;
    // Target only this instance's data directory; avoid taskkill and unrelated live clusters.
    await promisify(execFile)(pg_ctl, ['stop','-D',directory,'-m','fast','-w','-t','15'], { windowsHide: true, timeout: 20000 });
    stopped = true;
  };
}
// A stopped database can still be a cold restore source. Keep it until this
// process exits, then remove only directories created by this process.
const temporaryDatabases = new Set<string>();
function cleanTemporaryDatabases() {
  for (const directory of temporaryDatabases) {
    try {
      if (lstatSync(path.join(directory, 'postmaster.pid'), { throwIfNoEntry: false })) {
        console.warn('Keeping PostgreSQL directory with a server PID file:', directory);
        continue;
      }
      rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
    } catch (error) {
      console.warn('Could not remove temporary PostgreSQL directory', directory, error);
    }
  }
}

export async function localPostgres(snapshot?: { directory: string; password: string }) {
  const port = await availablePort();
  const directory = path.resolve('.cache', 'postgres', randomUUID());
  await mkdir(path.dirname(directory), { recursive: true });
  // A restored copy must create the directory itself: cp with errorOnExist refuses one that is already there.
  if (!snapshot) await mkdir(directory);
  if (!temporaryDatabases.size) process.once('exit', cleanTemporaryDatabases);
  temporaryDatabases.add(directory);
  const password = snapshot?.password ?? randomUUID();
  if (snapshot) {
    await access(path.join(snapshot.directory, 'PG_VERSION'));
    // Cold snapshots must be stopped; never clone an active cluster or reuse its checkout.
    try { await access(path.join(snapshot.directory, 'postmaster.pid')); throw new Error('Snapshot is still running'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    await cp(snapshot.directory, directory, { recursive: true, errorOnExist: true, force: false });
  }
  await ownForPostgres(directory);
  const postgres = new EmbeddedPostgres({ databaseDir: directory, user: 'postgres', password, port,
    persistent: true, authMethod: 'scram-sha-256', createPostgresUser: false,
    initdbFlags: ['--locale=C', '--encoding=UTF8'],
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1'], onLog: () => {}, onError: () => {} });
  await windowsStop(postgres, directory);
  if (!snapshot) await postgres.initialise();
  await postgres.start();
  const adminUrl = `postgres://postgres:${password}@127.0.0.1:${port}/postgres`;
  try { if (!snapshot) await migrate(adminUrl); } catch (error) { await postgres.stop(); throw error; }
  return { postgres, adminUrl, directory,
    databaseUrl: `postgres://showmeout_app:local-app-only@127.0.0.1:${port}/showmeout`,
    retailerUrl: `postgres://retailer_app:local-retailer-only@127.0.0.1:${port}/showmeout_retailer`,
  };
}

// A local database that survives restarts, for the live stack: one fixed data directory under .cache/live plus a state file
// holding its (random, never committed) password and the retailer token. The first start creates it; later starts only reopen
// it and re-run the idempotent migrations, so retailer data, carts, orders and the operator's channel settings are kept.
// Pass reset to delete everything and start over. Only for local development: .cache is ignored by git.
// Where a live stack keeps its saved databases. LIVE_DATA_DIR lets a second retailer (another TENANT_ID) keep its own data next to
// the main one. --reset deletes this folder, so it must be a subfolder of .cache, never .cache itself or anything outside it; an
// empty-catalog stack must also never reuse the main stack's .cache/live.
export function liveDataRoot(raw: string | undefined, options: { emptyCatalog?: boolean; cwd?: string } = {}) {
  const cache = path.resolve(options.cwd ?? '.', '.cache'); const main = path.join(cache, 'live');
  const value = raw?.trim(); if (!value) {
    if (options.emptyCatalog) throw new Error('An empty-catalog stack needs its own LIVE_DATA_DIR (for example .cache/live-demo-tenant)');
    return main;
  }
  const root = path.resolve(options.cwd ?? '.', value); const inside = path.relative(cache, root);
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) throw new Error('LIVE_DATA_DIR must be a folder inside .cache');
  if (options.emptyCatalog && root === main) throw new Error('An empty-catalog stack cannot use the main .cache/live data');
  return root;
}
export type LiveState ={ password: string; retailerToken: string; sourceSecretsKey?:string };
export const parseLiveState = (text: string): LiveState | undefined => {
  try {
    const value = JSON.parse(text) as Partial<LiveState>;
    return typeof value.password === 'string' && value.password.length >= 16 && typeof value.retailerToken === 'string' && value.retailerToken.length >= 32
      ? { password: value.password, retailerToken: value.retailerToken,
        ...(value.sourceSecretsKey!==undefined?{sourceSecretsKey:value.sourceSecretsKey}:{}) } : undefined;
  } catch { return undefined; }
};
export async function persistentPostgres(options: { root?: string; reset?: boolean } = {}) {
  const root = options.root ?? path.resolve('.cache', 'live');
  const directory = path.join(root, 'postgres'); const statePath = path.join(root, 'state.json');
  if (options.reset) await rm(root, { recursive: true, force: true });
  await mkdir(root, { recursive: true });
  const existing = await access(path.join(directory, 'PG_VERSION')).then(() => true, () => false);
  const saved = parseLiveState(await readFile(statePath, 'utf8').catch(() => ''));
  if (existing && !saved) throw new Error('The saved live database has no readable state file. Start once with --reset to recreate it (this deletes its data).');
  // A leftover data directory without state cannot be opened, and a state without data is stale: both start clean.
  const state: LiveState = existing && saved ? saved : { password: randomUUID(), retailerToken: randomUUID() };
  if (!existing) await rm(directory, { recursive: true, force: true });
  if(state.sourceSecretsKey===undefined){
    state.sourceSecretsKey=randomBytes(32).toString('base64');
    await writeFile(statePath, JSON.stringify(state), { mode: 0o600 });
  }
  const port = await availablePort();
  await ownForPostgres(directory);
  const postgres = new EmbeddedPostgres({ databaseDir: directory, user: 'postgres', password: state.password, port,
    persistent: true, authMethod: 'scram-sha-256', createPostgresUser: false,
    initdbFlags: ['--locale=C', '--encoding=UTF8'],
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1'], onLog: () => {}, onError: () => {} });
  await windowsStop(postgres, directory);
  if (!existing) await postgres.initialise();
  await postgres.start();
  const adminUrl = `postgres://postgres:${state.password}@127.0.0.1:${port}/postgres`;
  try { await migrate(adminUrl); } catch (error) { await postgres.stop(); throw error; }
  return { postgres, adminUrl, directory, created: !existing, retailerToken: state.retailerToken,sourceSecretsKey:state.sourceSecretsKey,
    databaseUrl: `postgres://showmeout_app:local-app-only@127.0.0.1:${port}/showmeout`,
    retailerUrl: `postgres://retailer_app:local-retailer-only@127.0.0.1:${port}/showmeout_retailer`,
  };
}
