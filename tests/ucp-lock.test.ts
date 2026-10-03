import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('Git staging and LF/CRLF checkouts preserve every locked UCP artifact byte', async () => {
  const root = path.resolve(import.meta.dirname, '..');
  const manifest = JSON.parse(await readFile(path.join(root, 'packages/contracts/ucp/manifest.json'), 'utf8')) as {
    artifacts: { path: string; sha256: string }[];
  };
  const directory = await mkdtemp(path.join(tmpdir(), 'showmeout-ucp-lock-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: directory, windowsHide: true });
  try {
    git('init', '--quiet');
    if (existsSync(path.join(root, '.gitattributes'))) await copyFile(path.join(root, '.gitattributes'), path.join(directory, '.gitattributes'));
    for (const artifact of manifest.artifacts) {
      const file = path.join('packages/contracts/ucp', artifact.path);
      await mkdir(path.dirname(path.join(directory, file)), { recursive: true });
      await copyFile(path.join(root, file), path.join(directory, file));
    }
    git('-c', 'core.autocrlf=true', 'add', '--', '.');
    for (const artifact of manifest.artifacts) {
      const file = `packages/contracts/ucp/${artifact.path}`;
      assert.equal(createHash('sha256').update(git('show', `:${file}`)).digest('hex'), artifact.sha256,
        `UCP artifact checksum mismatch: ${artifact.path} after Git staging`);
    }
    for (const autocrlf of ['false', 'true']) {
      const checkout = path.join(directory, `checkout-${autocrlf}`);
      git('-c', `core.autocrlf=${autocrlf}`, 'checkout-index', '--all', `--prefix=${checkout.replaceAll('\\', '/')}/`);
      for (const artifact of manifest.artifacts) {
        const bytes = await readFile(path.join(checkout, 'packages/contracts/ucp', artifact.path));
        assert.equal(createHash('sha256').update(bytes).digest('hex'), artifact.sha256,
          `UCP artifact checksum mismatch: ${artifact.path} with core.autocrlf=${autocrlf}`);
      }
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});
