import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import type { Plugin } from 'vite'
import { devCsp, prodCsp } from './src/shared/security/csp'

function cspPlugin(): Plugin {
  return {
    name: 'awa-csp',
    transformIndexHtml(html, context) {
      const csp = context.server ? devCsp : prodCsp
      return html.replace(
        '<!-- AWA_CSP -->',
        `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
      )
    },
  }
}

const alias = {
  '@main': resolve('src/main'),
  '@shared': resolve('src/shared'),
  '@renderer': resolve('src/renderer'),
}

export default defineConfig({
  main: {
    resolve: { alias },
    plugins: [externalizeDepsPlugin()],
  },
  preload: {
    resolve: { alias },
    plugins: [externalizeDepsPlugin()],
  },
  renderer: {
    root: resolve('src/renderer'),
    resolve: { alias },
    plugins: [react(), cspPlugin()],
    build: {
      rollupOptions: {
        input: {
          bar: resolve('src/renderer/bar.html'),
          settings: resolve('src/renderer/settings.html'),
        },
      },
    },
  },
})
