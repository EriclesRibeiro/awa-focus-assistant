import { mkdtemp, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AtomicJsonFile } from '@main/persistence/atomic-json-file';
import { NodeFileSystem, type FileSystemPort } from '@main/persistence/file-system';
import { FakeClock } from '../focus/helpers/fake-clock';
import { RecordingLogger } from '../focus/helpers/recording-logger';
import { FaultyFileSystem, type FaultRule } from './helpers/faulty-file-system';

const schema = z.strictObject({
  schemaVersion: z.literal(1),
  value: z.string(),
});

interface AtomHarness {
  dir: string;
  path: string;
  quarantineDir: string;
  fs: FileSystemPort;
  clock: FakeClock;
  logger: RecordingLogger;
  atom: AtomicJsonFile<{ schemaVersion: 1; value: string }>;
  cleanup(): Promise<void>;
}

const harnesses: AtomHarness[] = [];

afterEach(async () => {
  await Promise.all(harnesses.splice(0).map((harness) => harness.cleanup()));
});

async function setup(rules: FaultRule[] = [], maxBytes = 1024): Promise<AtomHarness> {
  const dir = await mkdtemp(join(tmpdir(), 'awa-atomic-'));
  const path = join(dir, 'atom.json');
  const quarantineDir = join(dir, 'quarantine');
  const baseFs = new NodeFileSystem();
  const fs = rules.length > 0 ? new FaultyFileSystem(baseFs, rules) : baseFs;
  const clock = new FakeClock('2026-11-20T12:00:00.000Z');
  const logger = new RecordingLogger();
  const atom = new AtomicJsonFile({
    path,
    file: 'state',
    migrationFile: 'state',
    schema,
    currentVersion: 1,
    maxBytes,
    fs,
    clock,
    logger,
    quarantineDir,
    renameRetries: 3,
    renameRetryDelayMs: 1,
  });

  const harness: AtomHarness = {
    dir,
    path,
    quarantineDir,
    fs,
    clock,
    logger,
    atom,
    async cleanup() {
      await rm(dir, { recursive: true, force: true });
    },
  };
  harnesses.push(harness);
  return harness;
}

async function writeRaw(path: string, content: string): Promise<void> {
  await writeFile(path, content, 'utf8');
}

describe('AtomicJsonFile', () => {
  it('writes and reads a document', async () => {
    const harness = await setup();

    await harness.atom.write({ schemaVersion: 1, value: 'a' });
    const outcome = await harness.atom.read();

    expect(outcome).toEqual({
      kind: 'ok',
      value: { schemaVersion: 1, value: 'a' },
      source: 'main',
    });
    expect(await readFile(harness.path, 'utf8')).toBe(
      '{\n  "schemaVersion": 1,\n  "value": "a"\n}\n',
    );
  });

  it('promotes a valid backup when the main file is corrupt', async () => {
    const harness = await setup();
    await harness.atom.write({ schemaVersion: 1, value: 'a' });
    await harness.atom.write({ schemaVersion: 1, value: 'b' });
    await writeRaw(harness.path, '{ corrupt');

    const outcome = await harness.atom.read();

    expect(outcome).toEqual({
      kind: 'ok',
      value: { schemaVersion: 1, value: 'a' },
      source: 'backup',
    });
    expect(JSON.parse(await readFile(harness.path, 'utf8'))).toMatchObject({ value: 'a' });
    expect(harness.logger.records.some((entry) => entry.event === 'store.backup.restored')).toBe(
      true,
    );
  });

  it('promotes a backup when the main file is missing', async () => {
    const harness = await setup();
    await harness.atom.write({ schemaVersion: 1, value: 'a' });
    await harness.atom.write({ schemaVersion: 1, value: 'b' });
    await unlink(harness.path);

    const outcome = await harness.atom.read();

    expect(outcome.kind).toBe('ok');
    expect(outcome.kind === 'ok' ? outcome.value.value : null).toBe('a');
    expect(harness.logger.records.some((entry) => entry.event === 'store.backup.restored')).toBe(
      true,
    );
  });

  it('returns empty and quarantines both files when main and backup are invalid', async () => {
    const harness = await setup();
    await harness.atom.write({ schemaVersion: 1, value: 'a' });
    await harness.atom.write({ schemaVersion: 1, value: 'b' });
    await writeRaw(harness.path, '{ corrupt');
    await writeRaw(`${harness.path}.bak`, '{ also corrupt');

    const outcome = await harness.atom.read();

    expect(outcome.kind).toBe('empty');
    const quarantined = await readdir(harness.quarantineDir);
    expect(quarantined).toHaveLength(2);
  });

  it('reports a newer schema without quarantining', async () => {
    const harness = await setup();
    await writeRaw(harness.path, JSON.stringify({ schemaVersion: 2 }));

    const outcome = await harness.atom.read();

    expect(outcome).toEqual({ kind: 'too-new', version: 2 });
    expect(await readdir(harness.dir)).not.toContain('quarantine');
  });

  it('reports a file above the size limit', async () => {
    const harness = await setup([], 20);
    await writeRaw(harness.path, JSON.stringify({ schemaVersion: 1, value: 'x'.repeat(100) }));

    const outcome = await harness.atom.read();

    expect(outcome.kind).toBe('too-large');
  });

  it('rejects a too-large write', async () => {
    const harness = await setup([], 10);

    await expect(
      harness.atom.write({ schemaVersion: 1, value: 'x'.repeat(100) }),
    ).rejects.toMatchObject({ code: 'STORE_FILE_TOO_LARGE' });
  });

  it('fails with STORE_QUARANTINE_FAILED when quarantine cannot move the file', async () => {
    const harness = await setup([
      { operation: 'rename', pathIncludes: 'quarantine', times: 1, code: 'EACCES' },
    ]);
    await writeRaw(harness.path, '{ corrupt');

    await expect(harness.atom.read()).rejects.toMatchObject({
      code: 'STORE_QUARANTINE_FAILED',
    });
  });

  it('returns the backup value when promotion fails', async () => {
    const harness = await setup([
      {
        operation: 'rename',
        fromIncludes: '.tmp',
        toIncludes: 'atom.json',
        skip: 2,
        times: 1,
        code: 'EIO',
      },
    ]);
    await harness.atom.write({ schemaVersion: 1, value: 'a' });
    await harness.atom.write({ schemaVersion: 1, value: 'b' });
    await writeRaw(harness.path, '{ corrupt');

    const outcome = await harness.atom.read();

    expect(outcome.kind).toBe('ok');
    expect(outcome.kind === 'ok' ? outcome.value.value : null).toBe('a');
    expect(harness.atom.promotionFailed).toBe(true);
  });

  it('retries a busy rename', async () => {
    const harness = await setup([
      { operation: 'rename', pathIncludes: '.bak', times: 1, code: 'EPERM' },
    ]);
    await harness.atom.write({ schemaVersion: 1, value: 'a' });

    await harness.atom.write({ schemaVersion: 1, value: 'b' });

    expect(JSON.parse(await readFile(harness.path, 'utf8'))).toMatchObject({ value: 'b' });
  });

  it('continues when fsync is unsupported', async () => {
    const harness = await setup([
      { operation: 'sync', pathIncludes: 'atom.json', times: 1, code: 'EINVAL' },
    ]);

    await harness.atom.write({ schemaVersion: 1, value: 'a' });

    expect(
      harness.logger.records.some((entry) => entry.event === 'store.write.fsync.unsupported'),
    ).toBe(true);
  });

  it('maps a read failure to STORE_READ_FAILED', async () => {
    const harness = await setup([
      { operation: 'readFile', pathIncludes: 'atom.json', times: 1, code: 'EACCES' },
    ]);
    await writeRaw(harness.path, JSON.stringify({ schemaVersion: 1, value: 'a' }));

    await expect(harness.atom.read()).rejects.toMatchObject({
      code: 'STORE_READ_FAILED',
    });
  });

  it('maps a write failure to STORE_WRITE_FAILED and removes the tmp file', async () => {
    const harness = await setup([
      { operation: 'write', pathIncludes: 'atom.json', times: 1, code: 'EACCES' },
    ]);

    await expect(harness.atom.write({ schemaVersion: 1, value: 'a' })).rejects.toMatchObject({
      code: 'STORE_WRITE_FAILED',
    });

    const entries = await readdir(harness.dir);
    expect(entries.some((entry) => entry.endsWith('.tmp'))).toBe(false);
  });
});
