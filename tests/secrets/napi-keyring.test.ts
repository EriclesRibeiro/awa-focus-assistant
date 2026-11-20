import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NapiKeyring, type KeyringModule } from '@main/secrets/napi-keyring';
import { KeyringError } from '@main/secrets/keyring-port';
import { FakeClock } from '../focus/helpers/fake-clock';
import { RecordingLogger } from '../focus/helpers/recording-logger';

interface FakeEntryState {
  setError?: Error;
  getError?: Error;
  deleteError?: Error;
  value: string | null;
  deleted: boolean;
}

class FakeEntry {
  static state: FakeEntryState = { value: null, deleted: false };
  static created: FakeEntry[] = [];

  static withTarget(target: string, service: string, username: string): FakeEntry {
    const entry = new FakeEntry(target, service, username);
    FakeEntry.created.push(entry);
    return entry;
  }

  password: string | null = null;

  constructor(
    readonly target: string,
    readonly service: string,
    readonly username: string,
  ) {}

  setPassword(password: string): Promise<void> {
    if (FakeEntry.state.setError) {
      return Promise.reject(FakeEntry.state.setError);
    }
    this.password = password;
    return Promise.resolve();
  }

  getPassword(): Promise<string | null> {
    if (FakeEntry.state.getError) {
      return Promise.reject(FakeEntry.state.getError);
    }
    return Promise.resolve(FakeEntry.state.value);
  }

  deletePassword(): Promise<boolean> {
    if (FakeEntry.state.deleteError) {
      return Promise.reject(FakeEntry.state.deleteError);
    }
    return Promise.resolve(FakeEntry.state.deleted);
  }
}

const module = { AsyncEntry: FakeEntry } as unknown as KeyringModule;

function createKeyring(loadModule: () => Promise<KeyringModule> = () => Promise.resolve(module)): {
  keyring: NapiKeyring;
  logger: RecordingLogger;
  loads: () => number;
} {
  const logger = new RecordingLogger();
  let loadCount = 0;
  const keyring = new NapiKeyring(logger, new FakeClock(), {
    loadModule: () => {
      loadCount += 1;
      return loadModule();
    },
  });
  return { keyring, logger, loads: () => loadCount };
}

beforeEach(() => {
  FakeEntry.state = { value: null, deleted: false };
  FakeEntry.created = [];
});

afterEach(() => {
  FakeEntry.state = { value: null, deleted: false };
  FakeEntry.created = [];
});

describe('NapiKeyring', () => {
  it('loads the binding lazily and delegates with the full target', async () => {
    const { keyring, logger, loads } = createKeyring();

    await keyring.setPassword('AWA/AzureDevOps/contoso', 'AWA', 'contoso', 'secret');
    FakeEntry.state.value = 'secret';
    await expect(keyring.getPassword('AWA/AzureDevOps/contoso', 'AWA', 'contoso')).resolves.toBe(
      'secret',
    );
    FakeEntry.state.deleted = true;
    await expect(keyring.deletePassword('AWA/AzureDevOps/contoso', 'AWA', 'contoso')).resolves.toBe(
      true,
    );

    expect(loads()).toBe(1);
    expect(FakeEntry.created).toHaveLength(3);
    expect(FakeEntry.created[0]).toMatchObject({
      target: 'AWA/AzureDevOps/contoso',
      service: 'AWA',
      username: 'contoso',
      password: 'secret',
    });
    expect(logger.records.some((entry) => entry.event === 'secret.binding.loaded')).toBe(true);
  });

  it('treats NoEntry as absent on read and delete', async () => {
    const { keyring } = createKeyring();
    FakeEntry.state.getError = new Error('NoEntry');
    FakeEntry.state.deleteError = new Error('NoEntry');

    await expect(keyring.getPassword('target', 'AWA', 'contoso')).resolves.toBeNull();
    await expect(keyring.deletePassword('target', 'AWA', 'contoso')).resolves.toBe(false);
  });

  it('maps binding failures to KeyringError kinds', async () => {
    const { keyring } = createKeyring();

    FakeEntry.state.getError = new Error('Ambiguous');
    await expect(keyring.getPassword('target', 'AWA', 'contoso')).rejects.toMatchObject({
      name: 'KeyringError',
      kind: 'ambiguous',
    });

    FakeEntry.state.setError = new Error('PlatformFailure');
    await expect(keyring.setPassword('target', 'AWA', 'contoso', 'secret')).rejects.toMatchObject({
      kind: 'unavailable',
    });

    FakeEntry.state.setError = undefined;
    FakeEntry.state.deleteError = new Error('Io');
    await expect(keyring.deletePassword('target', 'AWA', 'contoso')).rejects.toMatchObject({
      kind: 'io',
    });
  });

  it('fails closed when the binding cannot be imported and retries later', async () => {
    let attempts = 0;
    const { keyring, logger } = createKeyring(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new Error('missing native module'))
        : Promise.resolve(module);
    });

    await expect(keyring.getPassword('target', 'AWA', 'contoso')).rejects.toMatchObject({
      kind: 'unavailable',
    });
    expect(logger.records.some((entry) => entry.event === 'secret.binding.failed')).toBe(true);

    await expect(keyring.getPassword('target', 'AWA', 'contoso')).resolves.toBeNull();
    expect(attempts).toBe(2);
  });

  it('coalesces concurrent loads', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let loads = 0;
    const { keyring } = createKeyring(() => {
      loads += 1;
      return gate.then(() => module);
    });

    const first = keyring.getPassword('target', 'AWA', 'contoso');
    const second = keyring.getPassword('target', 'AWA', 'contoso');
    release();
    await Promise.all([first, second]);

    expect(loads).toBe(1);
  });

  it('exposes a useful KeyringError type for the store', () => {
    const error = new KeyringError('unavailable', 'sem cofre');
    expect(error).toMatchObject({ name: 'KeyringError', kind: 'unavailable' });
  });
});
