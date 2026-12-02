import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configuredApiKey } from '../api-credential.mjs';

const directory = mkdtempSync(join(tmpdir(), 'escapade-credentials-'));
try {
  assert.equal(configuredApiKey({ OPENAI_API_KEY: 'local-test-key' }), 'local-test-key');
  const env = { CREDENTIALS_DIRECTORY: directory, OPENAI_API_KEY: 'ignored-test-key' };
  assert.throws(() => configuredApiKey(env), /credential is missing or unreadable/);
  writeFileSync(join(directory, 'openai-key'), 'credential-test-key\n', { mode: 0o600 });
  assert.equal(configuredApiKey(env), 'credential-test-key');
  assert.equal(env.OPENAI_API_KEY, 'ignored-test-key');
  writeFileSync(join(directory, 'openai-key'), 'invalid credential with spaces');
  assert.throws(() => configuredApiKey(env), /credential is missing or unreadable/);
  console.log('PASS: systemd credentials take priority, missing/malformed credentials fail closed, no key exported.');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
