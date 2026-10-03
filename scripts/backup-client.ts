import { access } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { CommerceJournal } from '../apps/demo-client/journal.ts';

const { values } = parseArgs({ options: { source: { type: 'string', default: '.cache/ucp-client/journal.sqlite' }, output: { type: 'string' } } });
if (!values.output) throw new Error('Pass --output with a new private backup filename');
await access(values.source!);
const journal = new CommerceJournal(values.source!);
try {
  journal.backupRequests(path.resolve(values.output));
  console.log('Requests and hashed guest metadata backed up. Login access tokens and verifiers were excluded. Retain the original guest browser cookie for recovery.');
} finally { journal.close(); }
