import type { FileHandle, FileSystemPort } from '@main/persistence/file-system';

export type FaultOperation =
  | 'open'
  | 'write'
  | 'sync'
  | 'rename'
  | 'readFile'
  | 'stat'
  | 'mkdir'
  | 'unlink'
  | 'readdir'
  | 'exists';

export interface FaultRule {
  operation: FaultOperation;
  pathIncludes?: string;
  fromIncludes?: string;
  toIncludes?: string;
  notPathIncludes?: string;
  skip?: number;
  times?: number;
  code?: string;
}

export class FaultyFileSystem implements FileSystemPort {
  private readonly counters = new Map<number, number>();

  constructor(
    private readonly inner: FileSystemPort,
    private readonly rules: readonly FaultRule[],
  ) {}

  async readFile(path: string): Promise<Buffer> {
    this.maybeFail('readFile', path);
    return this.inner.readFile(path);
  }

  async open(path: string, flags: 'r' | 'wx'): Promise<FileHandle> {
    this.maybeFail('open', path);
    const handle = await this.inner.open(path, flags);
    return {
      write: async (buffer: Buffer) => {
        this.maybeFail('write', path);
        await handle.write(buffer);
      },
      sync: async () => {
        this.maybeFail('sync', path);
        await handle.sync();
      },
      close: async () => handle.close(),
    };
  }

  async rename(from: string, to: string): Promise<void> {
    this.maybeFailRename(from, to);
    await this.inner.rename(from, to);
  }

  async stat(path: string): Promise<{ size: number }> {
    this.maybeFail('stat', path);
    return this.inner.stat(path);
  }

  async mkdir(path: string, options: { recursive: true }): Promise<void> {
    this.maybeFail('mkdir', path);
    await this.inner.mkdir(path, options);
  }

  async unlink(path: string): Promise<void> {
    this.maybeFail('unlink', path);
    await this.inner.unlink(path);
  }

  async readdir(path: string): Promise<string[]> {
    this.maybeFail('readdir', path);
    return this.inner.readdir(path);
  }

  async exists(path: string): Promise<boolean> {
    this.maybeFail('exists', path);
    return this.inner.exists(path);
  }

  private maybeFail(operation: FaultOperation, path: string): void {
    for (const [index, rule] of this.rules.entries()) {
      if (rule.operation !== operation) {
        continue;
      }
      if (rule.pathIncludes && !path.includes(rule.pathIncludes)) {
        continue;
      }
      if (rule.notPathIncludes && path.includes(rule.notPathIncludes)) {
        continue;
      }

      this.maybeThrow(index, rule, operation);
    }
  }

  private maybeFailRename(from: string, to: string): void {
    for (const [index, rule] of this.rules.entries()) {
      if (rule.operation !== 'rename') {
        continue;
      }
      if (rule.fromIncludes && !from.includes(rule.fromIncludes)) {
        continue;
      }
      if (rule.toIncludes && !to.includes(rule.toIncludes)) {
        continue;
      }
      if (
        rule.pathIncludes &&
        !from.includes(rule.pathIncludes) &&
        !to.includes(rule.pathIncludes)
      ) {
        continue;
      }
      if (
        rule.notPathIncludes &&
        (from.includes(rule.notPathIncludes) || to.includes(rule.notPathIncludes))
      ) {
        continue;
      }

      this.maybeThrow(index, rule, 'rename');
    }
  }

  private maybeThrow(index: number, rule: FaultRule, operation: FaultOperation): void {
    const count = (this.counters.get(index) ?? 0) + 1;
    this.counters.set(index, count);
    const skip = rule.skip ?? 0;
    const times = rule.times ?? 1;
    if (count > skip && count <= skip + times) {
      const error = new Error(`injected ${operation} failure`) as NodeJS.ErrnoException;
      error.code = rule.code ?? 'EACCES';
      throw error;
    }
  }
}
