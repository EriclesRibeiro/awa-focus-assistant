import { randomUUID } from 'node:crypto';

export interface SecretSmokeResult {
  ok: boolean;
  service: string;
  account: string;
  error?: string;
}

export async function runSecretSmoke(): Promise<SecretSmokeResult> {
  const service = 'awa-focus-assistant-smoke';
  const account = `packaged-${process.pid}-${Date.now()}`;
  const secret = randomUUID();
  const { Entry } = await import('@napi-rs/keyring');
  const entry = new Entry(service, account);

  let created = false;

  try {
    entry.setPassword(secret);
    created = true;

    if (entry.getPassword() !== secret) {
      throw new Error('O valor lido não corresponde ao valor gravado.');
    }

    if (!entry.deletePassword()) {
      throw new Error('deletePassword() não confirmou a remoção.');
    }
    created = false;

    if (entry.getPassword() !== null) {
      throw new Error('A credencial ainda existe após deletePassword().');
    }

    return { ok: true, service, account };
  } catch (error) {
    return {
      ok: false,
      service,
      account,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (created) {
      try {
        entry.deletePassword();
      } catch {
        // A limpeza é best-effort; o erro original já foi reportado.
      }
    }
  }
}
