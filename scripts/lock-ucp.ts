import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const commit = 'cd78fb38e819de77d9b527d110476eccb876f1bd';
const upstream = path.resolve('.cache/ucp-upstream');
if (execFileSync('git', ['-C', upstream, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== commit) {
  throw new Error('Expected official UCP v2026-08-25 commit');
}
const source = path.join(upstream, 'source');
const destination = 'packages/contracts/ucp';
const pending = [
  'services/shopping/rest.openapi.json', 'schemas/ucp.json',
  ...['catalog_search', 'catalog_lookup', 'cart', 'checkout', 'discount'].map(name => `schemas/shopping/${name}.json`),
];
const artifacts: { path: string; sha256: string; upstreamPath: string }[] = [];
const seen = new Set<string>();
while (pending.length) {
  const file = pending.shift()!;
  if (seen.has(file)) continue;
  seen.add(file);
  const absolute = path.resolve(source, file);
  if (!absolute.startsWith(source + path.sep)) throw new Error('Reference outside source');
  const bytes = await readFile(absolute);
  const schema: unknown = JSON.parse(bytes.toString());
  const walk = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (key === '$ref' && typeof item === 'string' && !item.startsWith('#')) {
        const reference = item.split('#')[0]!;
        const resolved = reference.startsWith('https://ucp.dev/')
          ? reference.slice('https://ucp.dev/'.length)
          : path.posix.normalize(path.posix.join(path.posix.dirname(file), reference));
        if (resolved.includes('://') || resolved.startsWith('../')) throw new Error(`Unapproved schema reference: ${item}`);
        pending.push(resolved);
      } else walk(item);
    }
  };
  walk(schema);
  await mkdir(path.join(destination, 'artifacts', path.posix.dirname(file)), { recursive: true });
  await writeFile(path.join(destination, 'artifacts', file), bytes);
  artifacts.push({ path: `artifacts/${file}`, upstreamPath: `source/${file}`, sha256: createHash('sha256').update(bytes).digest('hex') });
}
const license = await readFile(path.join(upstream, 'LICENSE'));
await writeFile(path.join(destination, 'LICENSE'), license);
artifacts.push({ path: 'LICENSE', upstreamPath: 'LICENSE', sha256: createHash('sha256').update(license).digest('hex') });
await writeFile(path.join(destination, 'manifest.json'), JSON.stringify({
  repository: 'https://github.com/Universal-Commerce-Protocol/ucp', tag: 'v2026-08-25', commit,
  protocolVersion: '2026-08-25', artifactKind: 'Unmodified upstream source schemas and REST binding; not generated website artifacts',
  sourceVersionPolicy: 'The official release build injects release versions for dev.ucp schemas. Individual third-party versions are never inferred.',
  authentication: 'Anonymous catalog; private guest commerce requires ownership proof scoped to the configured platform profile. Auth0 protects operators only.',
  extensions: ['/ucp/shopping-sessions', 'X-Shopping-Session'],
  capabilities: ['dev.ucp.shopping.catalog.search', 'dev.ucp.shopping.catalog.lookup', 'dev.ucp.shopping.cart', 'dev.ucp.shopping.checkout', 'dev.ucp.shopping.discount'],
  googleCompatibility: 'Not verified; Google program admission is outside capability set D',
  artifacts: artifacts.sort((a, b) => a.path.localeCompare(b.path)),
}, null, 2) + '\n');
console.log(`Locked ${artifacts.length} artifacts from ${commit}`);
