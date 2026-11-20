import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const alias = {
  '@main': resolve('src/main'),
  '@shared': resolve('src/shared'),
  '@renderer': resolve('src/renderer'),
};

export default defineConfig({
  resolve: { alias },
  test: {
    environment: 'node',
    include: ['tests/performance/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
