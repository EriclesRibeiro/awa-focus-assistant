import { mkdir, open, readFile, readdir, rename, stat, unlink } from 'node:fs/promises';

export interface FileHandle {
  write(buffer: Buffer): Promise<void>;
  sync(): Promise<void>;
  close(): Promise<void>;
}

export interface FileSystemPort {
  readFile(path: string): Promise<Buffer>;
  open(path: string, flags: 'r' | 'wx'): Promise<FileHandle>;
  rename(from: string, to: string): Promise<void>;
  stat(path: string): Promise<{ size: number }>;
  mkdir(path: string, options: { recursive: true }): Promise<void>;
  unlink(path: string): Promise<void>;
  readdir(path: string): Promise<string[]>;
  exists(path: string): Promise<boolean>;
}

export class NodeFileSystem implements FileSystemPort {
  async readFile(path: string): Promise<Buffer> {
    return readFile(path);
  }

  async open(path: string, flags: 'r' | 'wx'): Promise<FileHandle> {
    const handle = await open(path, flags);
    return {
      write: async (buffer: Buffer) => {
        await handle.writeFile(buffer);
      },
      sync: async () => {
        await handle.sync();
      },
      close: async () => {
        await handle.close();
      },
    };
  }

  async rename(from: string, to: string): Promise<void> {
    await rename(from, to);
  }

  async stat(path: string): Promise<{ size: number }> {
    const result = await stat(path);
    return { size: result.size };
  }

  async mkdir(path: string, options: { recursive: true }): Promise<void> {
    await mkdir(path, options);
  }

  async unlink(path: string): Promise<void> {
    await unlink(path);
  }

  async readdir(path: string): Promise<string[]> {
    return readdir(path);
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

export function isNodeErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  );
}
