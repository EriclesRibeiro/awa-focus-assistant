import { appendFile, mkdir, readdir, rename, stat, unlink } from 'node:fs/promises';
import { isNodeErrorCode } from '../node-errors';

export interface LogFileStat {
  size: number;
  mtimeMs: number;
}

export interface LogFileSystemPort {
  appendFile(path: string, data: string): Promise<void>;
  stat(path: string): Promise<LogFileStat>;
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
  readdir(path: string): Promise<string[]>;
  mkdir(path: string, options: { recursive: true }): Promise<void>;
  exists(path: string): Promise<boolean>;
}

export class NodeLogFileSystem implements LogFileSystemPort {
  async appendFile(path: string, data: string): Promise<void> {
    await appendFile(path, data, 'utf8');
  }

  async stat(path: string): Promise<LogFileStat> {
    const result = await stat(path);
    return { size: result.size, mtimeMs: result.mtimeMs };
  }

  async rename(from: string, to: string): Promise<void> {
    await rename(from, to);
  }

  async unlink(path: string): Promise<void> {
    await unlink(path);
  }

  async readdir(path: string): Promise<string[]> {
    return readdir(path);
  }

  async mkdir(path: string, options: { recursive: true }): Promise<void> {
    await mkdir(path, options);
  }

  async exists(path: string): Promise<boolean> {
    try {
      await stat(path);
      return true;
    } catch (error) {
      if (isNodeErrorCode(error, 'ENOENT')) {
        return false;
      }
      throw error;
    }
  }
}
