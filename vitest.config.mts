import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const alias = {
  '@main': resolve('src/main'),
  '@shared': resolve('src/shared'),
  '@renderer': resolve('src/renderer'),
};

export default defineConfig({
  resolve: { alias },
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: [
        'src/main/focus/**/*.ts',
        'src/main/persistence/**/*.ts',
        'src/main/logging/**/*.ts',
        'src/main/secrets/**/*.ts',
        'src/main/azure/**/*.ts',
        'src/main/ipc/**/*.ts',
        'src/main/windows/**/*.ts',
        'src/preload/api.ts',
        'src/shared/security/**/*.ts',
        'src/renderer/**/*.{ts,tsx}',
      ],
      exclude: [
        '**/*.test.{ts,tsx}',
        'src/main/index.ts',
        'src/main/windows/create-window-manager.ts',
        'src/main/windows/electron-shortcut.ts',
        'src/main/windows/electron-screen.ts',
        'src/main/windows/electron-tray.ts',
        'src/main/windows/electron-window-factory.ts',
        'src/main/windows/ports.ts',
        'src/preload/index.ts',
        'src/renderer/**/main.tsx',
        'src/renderer/env.d.ts',
      ],
      thresholds: {
        lines: 80,
        branches: 70,
        functions: 80,
        statements: 80,
        'src/main/focus/**': {
          lines: 90,
          branches: 85,
          functions: 90,
          statements: 90,
        },
        'src/main/persistence/**': {
          lines: 90,
          branches: 85,
          functions: 90,
          statements: 90,
        },
        'src/main/logging/**': {
          lines: 90,
          branches: 85,
          functions: 90,
          statements: 90,
        },
        'src/main/secrets/**': {
          lines: 90,
          branches: 85,
          functions: 90,
          statements: 90,
        },
        'src/main/azure/**': {
          lines: 90,
          branches: 85,
          functions: 90,
          statements: 90,
        },
        'src/main/ipc/**': {
          lines: 90,
          branches: 80,
          functions: 90,
          statements: 90,
        },
        'src/main/windows/**': {
          lines: 90,
          branches: 85,
          functions: 90,
          statements: 90,
        },
        'src/preload/api.ts': {
          lines: 90,
          branches: 80,
          functions: 90,
          statements: 90,
        },
      },
    },
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'node',
          environment: 'node',
          include: [
            'src/main/**/*.test.ts',
            'src/preload/**/*.test.ts',
            'src/shared/**/*.test.ts',
            'tests/**/*.test.ts',
          ],
          exclude: ['tests/performance/**', 'tests/renderer/**'],
        },
      },
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: 'renderer',
          environment: 'jsdom',
          include: ['src/renderer/**/*.test.{ts,tsx}', 'tests/renderer/**/*.test.{ts,tsx}'],
          setupFiles: ['src/renderer/test/setup.ts'],
        },
      },
    ],
  },
});
