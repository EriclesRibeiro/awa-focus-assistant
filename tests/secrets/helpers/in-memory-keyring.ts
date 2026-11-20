import type { KeyringPort } from '@main/secrets/keyring-port';

export interface StoredCredential {
  target: string;
  service: string;
  username: string;
  password: string;
}

export class InMemoryKeyring implements KeyringPort {
  readonly entries = new Map<string, StoredCredential>();

  setPassword(target: string, service: string, username: string, password: string): Promise<void> {
    this.entries.set(this.key(target, service, username), {
      target,
      service,
      username,
      password,
    });
    return Promise.resolve();
  }

  getPassword(target: string, service: string, username: string): Promise<string | null> {
    return Promise.resolve(this.entries.get(this.key(target, service, username))?.password ?? null);
  }

  deletePassword(target: string, service: string, username: string): Promise<boolean> {
    return Promise.resolve(this.entries.delete(this.key(target, service, username)));
  }

  get(target: string, service = 'AWA', username = target): StoredCredential | undefined {
    return this.entries.get(this.key(target, service, username));
  }

  private key(target: string, service: string, username: string): string {
    return `${target}\u0000${service}\u0000${username}`;
  }
}
