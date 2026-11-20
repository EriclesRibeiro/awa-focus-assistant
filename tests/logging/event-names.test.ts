import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isValidEvent } from '@main/logging/log-record';

const MAIN_DIR = fileURLToPath(new URL('../../src/main', import.meta.url));
const LOGGER_CALL = /logger\.(?:debug|info|warn|error)\(\s*['"]([^'"]+)['"]/g;

function sourceFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...sourceFiles(path));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(path);
    }
  }
  return files;
}

describe('log event names', () => {
  it('uses only valid namespaced snake_case events in the main process', () => {
    const invalid: string[] = [];

    for (const file of sourceFiles(MAIN_DIR)) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(LOGGER_CALL)) {
        const event = match[1];
        if (event && !isValidEvent(event)) {
          invalid.push(`${file}: ${event}`);
        }
      }
    }

    expect(invalid).toEqual([]);
  });
});
