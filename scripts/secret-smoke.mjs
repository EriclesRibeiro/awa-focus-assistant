import { randomUUID } from 'node:crypto';
import { AsyncEntry } from '@napi-rs/keyring';

const service = 'AWA';
const target = 'AWA/AzureDevOps/awa-smoke';
const username = 'awa-smoke';
const secret = randomUUID();
const entry = AsyncEntry.withTarget(target, service, username);

let created = false;

try {
  await entry.setPassword(secret);
  created = true;

  const stored = await entry.getPassword();
  if (stored !== secret) {
    throw new Error('O valor lido não corresponde ao valor gravado.');
  }

  const deleted = await entry.deletePassword();
  created = false;
  if (!deleted) {
    throw new Error('deletePassword() não confirmou a remoção.');
  }

  const afterDelete = await entry.getPassword();
  if (afterDelete !== null) {
    throw new Error('A credencial ainda existe após deletePassword().');
  }

  console.log(`secret:smoke OK — ${service}/${target}`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`secret:smoke FAILED — ${message}`);
  process.exitCode = 1;
} finally {
  if (created) {
    try {
      await entry.deletePassword();
    } catch {
      // A limpeza é best-effort; o erro original já foi reportado.
    }
  }
}
