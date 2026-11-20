import { randomUUID } from 'node:crypto';
import { Entry } from '@napi-rs/keyring';

const service = 'awa-focus-assistant-smoke';
const account = `smoke-${process.pid}-${Date.now()}`;
const secret = randomUUID();
const entry = new Entry(service, account);

let created = false;

try {
  entry.setPassword(secret);
  created = true;

  const stored = entry.getPassword();
  if (stored !== secret) {
    throw new Error('O valor lido não corresponde ao valor gravado.');
  }

  const deleted = entry.deletePassword();
  created = false;
  if (!deleted) {
    throw new Error('deletePassword() não confirmou a remoção.');
  }

  const afterDelete = entry.getPassword();
  if (afterDelete !== null) {
    throw new Error('A credencial ainda existe após deletePassword().');
  }

  console.log(`secret:smoke OK — ${service}/${account}`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`secret:smoke FAILED — ${message}`);
  process.exitCode = 1;
} finally {
  if (created) {
    try {
      entry.deletePassword();
    } catch {
      // A limpeza é best-effort; o erro original já foi reportado.
    }
  }
}
