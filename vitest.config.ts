import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve('src/shared'),
      '@main': resolve('src/main'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/**/*.d.ts',
        'src/renderer/src/main.tsx',
        'src/renderer/src/lib/locales/**',
      ],
      reporter: ['text', 'html'],
      // Regression floor; raise these as component and main-process glue
      // coverage grows (currently ~55% lines overall).
      thresholds: {
        lines: 50,
        statements: 50,
        functions: 40,
        branches: 40,
      },
    },
  },
})
