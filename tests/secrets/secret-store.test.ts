import { describe, expect, it } from 'vitest';
import type { SecretScope } from '@shared/domain/secret';
import type { KeyringPort } from '@main/secrets/keyring-port';
import { NoopSecretRedactor } from '@main/secrets/secret-redaction';
import { normalizePat, SecretStore } from '@main/secrets/secret-store';
import type { SecretTargetOptions } from '@main/secrets/secret-scope';
import { FakeClock } from '../focus/helpers/fake-clock';
import { RecordingLogger } from '../focus/helpers/recording-logger';
import { FaultyKeyring } from './helpers/faulty-keyring';
import { InMemoryKeyring } from './helpers/in-memory-keyring';
import { RecordingRedactor } from './helpers/recording-redactor';

const SCOPE: SecretScope = { organization: 'Contoso', scopeKey: 'contoso' };
const OTHER_SCOPE: SecretScope = { organization: 'Other', scopeKey: 'other' };
const PAT = 'awa-test-pat-1234';

interface CreateStoreOptions {
  clock?: FakeClock;
  logger?: RecordingLogger;
  redactor?: RecordingRedactor;
  lockTimeoutMs?: number;
  maxPatLength?: number;
  target?: Partial<SecretTargetOptions>;
}

function createStore(
  keyring: KeyringPort = new InMemoryKeyring(),
  options: CreateStoreOptions = {},
): {
  store: SecretStore;
  clock: FakeClock;
  logger: RecordingLogger;
  redactor: RecordingRedactor;
} {
  const clock = options.clock ?? new FakeClock();
  const logger = options.logger ?? new RecordingLogger();
  const redactor = options.redactor ?? new RecordingRedactor();
  const store = new SecretStore({
    keyring,
    clock,
    logger,
    redactor,
    ...options,
  });
  return { store, clock, logger, redactor };
}

describe('SecretStore', () => {
  it('saves, reads and registers the PAT in the redactor', async () => {
    const keyring = new InMemoryKeyring();
    const redactor = new RecordingRedactor();
    const { store, logger } = createStore(keyring, { redactor });

    await store.savePat(SCOPE, `  ${PAT}  `);

    expect(keyring.get('AWA/AzureDevOps/contoso', 'AWA', 'contoso')).toMatchObject({
      password: PAT,
    });
    expect(redactor.values).toEqual([PAT]);
    await expect(store.readPat(SCOPE)).resolves.toBe(PAT);
    expect(redactor.values).toEqual([PAT, PAT]);
    expect(
      logger.records.find((entry) => entry.event === 'secret.read.succeeded')?.fields,
    ).toMatchObject({ targetKey: 'contoso', found: true });
  });

  it('overwrites an existing PAT and keeps a single entry', async () => {
    const keyring = new InMemoryKeyring();
    const { store } = createStore(keyring);

    await store.savePat(SCOPE, 'first');
    await store.savePat(SCOPE, 'second');

    expect(keyring.entries.size).toBe(1);
    await expect(store.readPat(SCOPE)).resolves.toBe('second');
  });

  it('returns null for an absent PAT without failing', async () => {
    const { store, logger } = createStore();

    await expect(store.readPat(SCOPE)).resolves.toBeNull();
    expect(
      logger.records.find((entry) => entry.event === 'secret.read.succeeded')?.fields,
    ).toMatchObject({ found: false });
  });

  it('deletes idempotently', async () => {
    const { store } = createStore();
    await store.savePat(SCOPE, PAT);

    await expect(store.deletePat(SCOPE)).resolves.toBe(true);
    await expect(store.readPat(SCOPE)).resolves.toBeNull();
    await expect(store.deletePat(SCOPE)).resolves.toBe(false);
  });

  it('isolates organizations and maps case/space changes to the same target', async () => {
    const keyring = new InMemoryKeyring();
    const { store } = createStore(keyring);

    await store.savePat(SCOPE, 'contoso-pat');
    await store.savePat(OTHER_SCOPE, 'other-pat');

    await expect(store.readPat(OTHER_SCOPE)).resolves.toBe('other-pat');
    await expect(store.readPat({ organization: '  CONTOSO ', scopeKey: 'contoso' })).resolves.toBe(
      'contoso-pat',
    );
    expect(keyring.entries.size).toBe(2);
  });

  it('rejects an empty, controlled or oversized PAT', async () => {
    const keyring = new InMemoryKeyring();
    const { store } = createStore(keyring);

    for (const pat of ['', '   ', 'bad\u0000pat', 'x'.repeat(513)]) {
      await expect(store.savePat(SCOPE, pat)).rejects.toMatchObject({
        code: 'SECRET_INVALID_INPUT',
      });
    }

    expect(keyring.entries.size).toBe(0);
  });

  it('reports an unavailable binding without writing', async () => {
    const inner = new InMemoryKeyring();
    const faulty = new FaultyKeyring(inner, [{ operation: 'set', kind: 'unavailable' }]);
    const { store, logger } = createStore(faulty);

    await expect(store.savePat(SCOPE, PAT)).rejects.toMatchObject({
      code: 'SECRET_UNAVAILABLE',
    });
    expect(inner.entries.size).toBe(0);
    expect(
      logger.records.find((entry) => entry.event === 'secret.write.failed')?.fields,
    ).toMatchObject({ code: 'SECRET_UNAVAILABLE' });
  });

  it('maps write, read and delete failures to stable codes', async () => {
    const writeStore = createStore(
      new FaultyKeyring(new InMemoryKeyring(), [{ operation: 'set', kind: 'io' }]),
    );
    await expect(writeStore.store.savePat(SCOPE, PAT)).rejects.toMatchObject({
      code: 'SECRET_WRITE_FAILED',
    });

    const readStore = createStore(
      new FaultyKeyring(new InMemoryKeyring(), [{ operation: 'get', kind: 'io' }]),
    );
    await expect(readStore.store.readPat(SCOPE)).rejects.toMatchObject({
      code: 'SECRET_READ_FAILED',
    });

    const deleteStore = createStore(
      new FaultyKeyring(new InMemoryKeyring(), [{ operation: 'delete', kind: 'io' }]),
    );
    await expect(deleteStore.store.deletePat(SCOPE)).rejects.toMatchObject({
      code: 'SECRET_DELETE_FAILED',
    });
  });

  it('maps an ambiguous entry and never logs the PAT', async () => {
    const faulty = new FaultyKeyring(new InMemoryKeyring(), [
      { operation: 'set', kind: 'ambiguous' },
    ]);
    const { store, logger } = createStore(faulty);

    await expect(store.savePat(SCOPE, PAT)).rejects.toMatchObject({
      code: 'SECRET_AMBIGUOUS',
    });
    expect(JSON.stringify(logger.records)).not.toContain(PAT);
    expect(JSON.stringify(logger.records)).not.toContain('authorization');
  });

  it('serializes save and delete for the same target', async () => {
    const keyring = new InMemoryKeyring();
    const { store } = createStore(keyring);

    await Promise.all([store.savePat(SCOPE, PAT), store.deletePat(SCOPE)]);

    expect(keyring.entries.size).toBe(0);
    await expect(store.readPat(SCOPE)).resolves.toBeNull();
  });

  it('reports hasPat without exposing the value', async () => {
    const { store } = createStore();

    await expect(store.hasPat(SCOPE)).resolves.toBe(false);
    await store.savePat(SCOPE, PAT);
    await expect(store.hasPat(SCOPE)).resolves.toBe(true);
    await store.deletePat(SCOPE);
    await expect(store.hasPat(SCOPE)).resolves.toBe(false);
  });

  it('treats a whitespace-only stored value as absent', async () => {
    const keyring = new InMemoryKeyring();
    await keyring.setPassword('AWA/AzureDevOps/contoso', 'AWA', 'contoso', '   ');
    const { store } = createStore(keyring);

    await expect(store.readPat(SCOPE)).resolves.toBeNull();
    await expect(store.hasPat(SCOPE)).resolves.toBe(false);
  });

  it('logs slow operations', async () => {
    class SlowKeyring extends InMemoryKeyring {
      constructor(private readonly fakeClock: FakeClock) {
        super();
      }

      override async setPassword(
        target: string,
        service: string,
        username: string,
        password: string,
      ): Promise<void> {
        this.fakeClock.advance(60);
        await super.setPassword(target, service, username, password);
      }
    }

    const clock = new FakeClock();
    const logger = new RecordingLogger();
    const { store } = createStore(new SlowKeyring(clock), { clock, logger });

    await store.savePat(SCOPE, PAT);

    expect(
      logger.records.find((entry) => entry.event === 'secret.write.succeeded')?.fields.slow,
    ).toBe(true);
  });

  it('times out when another operation holds the target lock', async () => {
    const keyring = new InMemoryKeyring();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const original = keyring.getPassword.bind(keyring);
    keyring.getPassword = async (target, service, username) => {
      await gate;
      return original(target, service, username);
    };

    const { store } = createStore(keyring, { lockTimeoutMs: 10 });
    const first = store.readPat(SCOPE);
    await Promise.resolve();
    await Promise.resolve();
    const second = store.readPat(SCOPE);

    await expect(second).rejects.toMatchObject({ code: 'SECRET_READ_FAILED' });
    release();
    await expect(first).resolves.toBeNull();
  });

  it('rejects an invalid scope on read and delete', async () => {
    const { store } = createStore();
    const invalid: SecretScope = { organization: '', scopeKey: '' };

    await expect(store.readPat(invalid)).rejects.toMatchObject({
      code: 'SECRET_INVALID_INPUT',
    });
    await expect(store.deletePat(invalid)).rejects.toMatchObject({
      code: 'SECRET_INVALID_INPUT',
    });
  });
});

describe('normalizePat', () => {
  it('trims and validates the PAT', () => {
    expect(normalizePat('  abc  ')).toBe('abc');
    expect(() => normalizePat('   ')).toThrow(
      expect.objectContaining({ code: 'SECRET_INVALID_INPUT' }),
    );
    expect(() => normalizePat('a'.repeat(10), 5)).toThrow(
      expect.objectContaining({ code: 'SECRET_INVALID_INPUT' }),
    );
    expect(() => normalizePat('a\u0001b')).toThrow(
      expect.objectContaining({ code: 'SECRET_INVALID_INPUT' }),
    );
  });
});

describe('NoopSecretRedactor', () => {
  it('accepts registrations without keeping the value', () => {
    const redactor = new NoopSecretRedactor();
    expect(() => redactor.register()).not.toThrow();
  });
});
