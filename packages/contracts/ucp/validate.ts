import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const directory = new URL('./', import.meta.url);
export async function ucpValidator() {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', directory), 'utf8')) as {
    artifacts: { path: string; sha256: string }[];
  };
  const ajv = new Ajv2020({ strict: false, allErrors: true, validateFormats: true });
  addFormats.default(ajv);
  for (const artifact of manifest.artifacts) {
    const bytes = await readFile(new URL(artifact.path, directory));
    if (createHash('sha256').update(bytes).digest('hex') !== artifact.sha256) {
      throw new Error(`UCP artifact checksum mismatch: ${artifact.path}`);
    }
    if (!artifact.path.includes('/schemas/')) continue;
    const schema = JSON.parse(bytes.toString());
    ajv.addSchema(schema);
  }
  return ajv;
}
