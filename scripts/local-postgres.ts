import { mkdir, cp, access } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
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
export async function localPostgres(snapshot?: { directory: string; password: string }) {
  const port = await availablePort();
  const directory = path.resolve('.cache', 'postgres', randomUUID());
  await mkdir(path.dirname(directory), { recursive: true });
  const password = snapshot?.password ?? randomUUID();
  if (snapshot) {
    await access(path.join(snapshot.directory, 'PG_VERSION'));
    // Cold snapshots must be stopped; never clone an active cluster or reuse its checkout.
    try { await access(path.join(snapshot.directory, 'postmaster.pid')); throw new Error('Snapshot is still running'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    await cp(snapshot.directory, directory, { recursive: true, errorOnExist: true, force: false });
  }
  const postgres = new EmbeddedPostgres({ databaseDir: directory, user: 'postgres', password, port,
    persistent: true, authMethod: 'scram-sha-256', createPostgresUser: false,
    initdbFlags: ['--locale=C', '--encoding=UTF8'],
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1'], onLog: () => {}, onError: () => {} });
  if (process.platform === 'win32') {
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
  if (!snapshot) await postgres.initialise();
  await postgres.start();
  const adminUrl = `postgres://postgres:${password}@127.0.0.1:${port}/postgres`;
  try { if (!snapshot) await migrate(adminUrl); } catch (error) { await postgres.stop(); throw error; }
  return { postgres, adminUrl, directory,
    databaseUrl: `postgres://showmeout_app:local-app-only@127.0.0.1:${port}/showmeout`,
    retailerUrl: `postgres://retailer_app:local-retailer-only@127.0.0.1:${port}/showmeout_retailer`,
  };
}
