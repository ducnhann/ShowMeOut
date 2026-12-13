import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { loadSecretsKey, openSecret, redact, sealSecret } from '../apps/api/source-secrets.ts';

test('secret boxes bind scope and source, authenticate data and rotate keys', () => {
  const raw = randomBytes(32).toString('base64');
  const old = loadSecretsKey({SOURCE_SECRETS_KEY:raw});
  const current = randomBytes(32).toString('base64');
  const rotated = loadSecretsKey({SOURCE_SECRETS_KEY:current, SOURCE_SECRETS_KEY_PREVIOUS:raw});
  const aad = 'tenant|test|source', secret = {token:'private-fixture-only'};
  const box = sealSecret(secret,old,aad);
  assert(!box.ciphertext.includes(secret.token));
  assert.notDeepEqual(box, sealSecret(secret,old,aad));
  assert.deepEqual(openSecret(box,rotated,aad),secret);
  for(const other of ['other|test|source','tenant|demo|source','tenant|test|other'])
    assert.throws(()=>openSecret(box,rotated,other),/source_decryption_failed/);
  const fresh = sealSecret(secret,rotated,aad);
  assert.deepEqual(openSecret(fresh,loadSecretsKey({SOURCE_SECRETS_KEY:current}),aad),secret);
  assert.throws(()=>openSecret(fresh,old,aad));
  for(const i of [0,12,28]) {
    const ciphertext = Buffer.from(fresh.ciphertext);
    ciphertext[i] = ciphertext[i]! ^ 1;
    assert.throws(()=>openSecret({...fresh,ciphertext},rotated,aad),/source_decryption_failed/);
  }
  for(const bad of ['',raw+'!',raw.slice(1)]) {
    assert.throws(()=>loadSecretsKey({SOURCE_SECRETS_KEY:bad}),/invalid_source_secrets_key/);
    assert.throws(()=>loadSecretsKey({SOURCE_SECRETS_KEY:raw,SOURCE_SECRETS_KEY_PREVIOUS:bad}));
  }
  assert(!JSON.stringify(redact([secret,{Authorization:secret.token,nested:{clientSecret:secret.token}},'Bearer '+secret.token])).includes(secret.token));
});
