import { randomUUID } from 'node:crypto';

export interface SecretSmokeResult {
  ok: boolean;
  service: string;
  target: string;
  error?: string;
}

/**
 * Smoke do binding real. Usa o mesmo alvo fixo do LLD para validar o
 * Credential Manager sem depender da configuração do usuário.
 */
export async function runSecretSmoke(): Promise<SecretSmokeResult> {
  const service = 'AWA';
  const target = 'AWA/AzureDevOps/awa-smoke';
  const username = 'awa-smoke';
  const secret = randomUUID();

  let created = false;
  try {
    const { AsyncEntry } = await import('@napi-rs/keyring');
    const entry = AsyncEntry.withTarget(target, service, username);

    await entry.setPassword(secret);
    created = true;

    if ((await entry.getPassword()) !== secret) {
      throw new Error('O valor lido não corresponde ao valor gravado.');
    }

    if (!(await entry.deletePassword())) {
      throw new Error('deletePassword() não confirmou a remoção.');
    }
    created = false;

    if ((await entry.getPassword()) !== null) {
      throw new Error('A credencial ainda existe após deletePassword().');
    }

    return { ok: true, service, target };
  } catch (error) {
    return {
      ok: false,
      service,
      target,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (created) {
      try {
        const { AsyncEntry } = await import('@napi-rs/keyring');
        await AsyncEntry.withTarget(target, service, username).deletePassword();
      } catch {
        // A limpeza é best-effort; o erro original já foi reportado.
      }
    }
  }
}
