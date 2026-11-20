import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createLogPaths } from '@main/logging/log-paths';

describe('createLogPaths', () => {
  it('builds the default current and two archived files', () => {
    const paths = createLogPaths('C:\\logs');

    expect(paths).toEqual({
      dir: 'C:\\logs',
      current: join('C:\\logs', 'awa.log'),
      archived: [join('C:\\logs', 'awa.1.log'), join('C:\\logs', 'awa.2.log')],
    });
  });

  it('supports a custom number of files with a minimum of two', () => {
    expect(createLogPaths('/logs', 5).archived).toHaveLength(4);
    expect(createLogPaths('/logs', 1).archived).toHaveLength(1);
    expect(createLogPaths('/logs', 2.9).archived).toHaveLength(1);
  });
});
