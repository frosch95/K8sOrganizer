import { execSync } from 'node:child_process'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

/** Short commit hash of the working tree, stamped into the main bundle. */
function gitCommit(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return 'unknown'
  }
}

export default defineConfig(() => ({
  main: {
    plugins: [externalizeDepsPlugin()],
    define: {
      'process.env.K8SORGANIZER_COMMIT': JSON.stringify(gitCommit()),
      'process.env.K8SORGANIZER_BUILD_DATE': JSON.stringify(new Date().toISOString()),
    },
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
        // monaco-editor's exports map double-prefixes deep esm/ subpaths to a
        // wrong target. Map them straight to the real files (used by the
        // worker bundles' internal imports; raw files are plain ESM).
        {
          find: /^monaco-editor\/esm\/(.*)$/,
          replacement: `${resolve('node_modules/monaco-editor/esm')}/$1`,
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
}))
