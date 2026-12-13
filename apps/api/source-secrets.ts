import { createCipheriv, createDecipheriv, createHash, createSecretKey, randomBytes } from 'node:crypto';

function decode(raw?: string) {
  const bytes = Buffer.from(raw ?? '', 'base64');
  if (bytes.length !== 32 || bytes.toString('base64') !== raw) throw new Error('invalid_source_secrets_key');
  return { id: createHash('sha256').update(bytes).digest('hex'), key: createSecretKey(bytes) };
}

export function loadSecretsKey(env: NodeJS.ProcessEnv) {
  return {
    current: decode(env.SOURCE_SECRETS_KEY),
    previous: env.SOURCE_SECRETS_KEY_PREVIOUS === undefined ? undefined : decode(env.SOURCE_SECRETS_KEY_PREVIOUS)
  };
}
export type SecretsKey = ReturnType<typeof loadSecretsKey>;

export function sealSecret(obj: Record<string,string>, keys: SecretsKey, aad: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keys.current.key, iv);
  cipher.setAAD(Buffer.from(aad));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(obj)), cipher.final()]);
  return { keyId: keys.current.id, ciphertext: Buffer.concat([iv, cipher.getAuthTag(), encrypted]) };
}

export function openSecret(box: ReturnType<typeof sealSecret>, keys: SecretsKey, aad: string): Record<string,string> {
  try {
    const key = [keys.current, keys.previous].find(k => k?.id === box.keyId);
    const data = box.ciphertext;
    if (!key || data.length <= 28) throw new Error();
    const cipher = createDecipheriv('aes-256-gcm', key.key, data.subarray(0,12));
    cipher.setAAD(Buffer.from(aad));
    cipher.setAuthTag(data.subarray(12,28));
    return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString('utf8'));
  } catch { throw new Error('source_decryption_failed'); }
}

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value instanceof Error || Buffer.isBuffer(value)) return '[redacted]';
  if (!value || typeof value !== 'object') return typeof value === 'string'
    ? value.replace(/Bearer\s+\S+|\/hooks\/\S+/gi, '[redacted]') : value;
  return Object.fromEntries(Object.entries(value).map(([k,v]) =>
    [k, /token|secret|authorization|password|credential|cookie|api[_-]?key|ciphertext|webhook/i.test(k) ? '[redacted]' : redact(v)]));
}
