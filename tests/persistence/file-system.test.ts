import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isNodeErrorCode, NodeFileSystem } from '@main/persistence/file-system';

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('NodeFileSystem', () => {
  it('provides the basic file operations', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'awa-fs-'));
    dirs.push(dir);
    const fs = new NodeFileSystem();
    const file = join(dir, 'nested', 'file.txt');

    expect(await fs.exists(file)).toBe(false);
    await fs.mkdir(join(dir, 'nested'), { recursive: true });
    const handle = await fs.open(file, 'wx');
    await handle.write(Buffer.from('hello'));
    await handle.sync();
    await handle.close();

    expect(await fs.exists(file)).toBe(true);
    expect((await fs.stat(file)).size).toBe(5);
    expect(await fs.readFile(file)).toEqual(Buffer.from('hello'));
    expect(await fs.readdir(join(dir, 'nested'))).toEqual(['file.txt']);

    const renamed = join(dir, 'nested', 'renamed.txt');
    await fs.rename(file, renamed);
    expect(await fs.exists(file)).toBe(false);
    expect(await fs.exists(renamed)).toBe(true);

    await fs.unlink(renamed);
    expect(await fs.exists(renamed)).toBe(false);
  });

  it('recognizes node error codes', () => {
    const error = Object.assign(new Error('no'), { code: 'ENOENT' });
    expect(isNodeErrorCode(error, 'ENOENT')).toBe(true);
    expect(isNodeErrorCode(error, 'EACCES')).toBe(false);
    expect(isNodeErrorCode(null, 'ENOENT')).toBe(false);
    expect(isNodeErrorCode('ENOENT', 'ENOENT')).toBe(false);
  });
});
