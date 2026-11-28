import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@main': resolve('src/main'),
        '@shared': resolve('src/shared'),
      },
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve('src/shared'),
      },
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/preload/index.ts'),
        },
      },
    },
  },
  renderer: {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: [
        { find: '@renderer', replacement: resolve('src/renderer/src') },
        { find: '@shared', replacement: resolve('src/shared') },
        // rolldown fails to resolve these worker subpath imports through the
        // packages' exports maps; pin them to the real files and keep ?worker.
        {
          find: /^monaco-editor\/esm\/vs\/editor\/editor\.worker\.js(\?.*)?$/,
          replacement: `${resolve('node_modules/monaco-editor/esm/vs/editor/editor.worker.js')}$1`,
        },
        {
          find: /^monaco-yaml\/yaml\.worker(\?.*)?$/,
          replacement: `${resolve('node_modules/monaco-yaml/yaml.worker.js')}$1`,
        },
      ],
    },
    root: resolve('src/renderer'),
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
        },
      },
    },
  },
})
