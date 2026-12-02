import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// A systemd credential takes precedence and is never exported into process.env.
// Missing/unreadable/malformed credentials fail closed; no fallback in production.
export function configuredApiKey(env = process.env) {
  if (!env.CREDENTIALS_DIRECTORY) return env.OPENAI_API_KEY;
  try {
    const value = readFileSync(join(env.CREDENTIALS_DIRECTORY, 'openai-key'), 'utf8').trim();
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid credential');
    return value;
  } catch {
    throw new Error('Nor Image Generation credential is missing or unreadable.');
  }
}
