import { requestUcpJson as current } from '../../../packages/contracts/ucp/remote.ts';
import { requestUcpJson as old } from './remote.pre-e520576.ts';
for (const [name, fn] of [['HEAD~ (pre-e520576)', old], ['HEAD (current)', current]] as const) {
  for (const url of ['https://localhost/admin/sales?days=7', 'https://localhost/admin/source']) {
    try { await fn(url, 'GET', {}, undefined, 262144); console.log(name, url, 'resolved'); }
    catch (e) { console.log(name, url, '->', (e as Error).message); }
  }
}
