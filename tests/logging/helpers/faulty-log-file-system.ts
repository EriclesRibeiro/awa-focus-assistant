import type { LogFileStat, LogFileSystemPort } from '@main/logging/log-file-system';

export type FaultyLogOperation =
  'appendFile' | 'stat' | 'rename' | 'unlink' | 'readdir' | 'mkdir' | 'exists';

export interface LogFaultRule {
  operation: FaultyLogOperation;
  pathIncludes?: string;
  fromIncludes?: string;
  toIncludes?: string;
  skip?: number;
  times?: number;
  code?: string;
}

export class FaultyLogFileSystem implements LogFileSystemPort {
  private readonly counters = new Map<number, number>();

  constructor(
    private readonly inner: LogFileSystemPort,
    private readonly rules: readonly LogFaultRule[],
  ) {}

  async appendFile(path: string, data: string): Promise<void> {
    this.maybeFail('appendFile', path);
    await this.inner.appendFile(path, data);
  }

  async stat(path: string): Promise<LogFileStat> {
    this.maybeFail('stat', path);
    return this.inner.stat(path);
  }

  async rename(from: string, to: string): Promise<void> {
    this.maybeFailRename(from, to);
    await this.inner.rename(from, to);
  }

  async unlink(path: string): Promise<void> {
    this.maybeFail('unlink', path);
    await this.inner.unlink(path);
  }

  async readdir(path: string): Promise<string[]> {
    this.maybeFail('readdir', path);
    return this.inner.readdir(path);
  }

  async mkdir(path: string, options: { recursive: true }): Promise<void> {
    this.maybeFail('mkdir', path);
    await this.inner.mkdir(path, options);
  }

  async exists(path: string): Promise<boolean> {
    this.maybeFail('exists', path);
    return this.inner.exists(path);
  }

  private maybeFail(operation: FaultyLogOperation, path: string): void {
    for (const [index, rule] of this.rules.entries()) {
      if (rule.operation !== operation) {
        continue;
      }
      if (rule.pathIncludes && !path.includes(rule.pathIncludes)) {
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
      this.maybeThrow(index, rule, 'rename');
    }
  }

  private maybeThrow(index: number, rule: LogFaultRule, operation: FaultyLogOperation): void {
    const count = (this.counters.get(index) ?? 0) + 1;
    this.counters.set(index, count);
    const skip = rule.skip ?? 0;
    const times = rule.times ?? 1;
    if (count > skip && count <= skip + times) {
      const error = new Error(`injected ${operation} failure`);
      (error as NodeJS.ErrnoException).code = rule.code ?? 'EACCES';
      throw error;
    }
  }
}
