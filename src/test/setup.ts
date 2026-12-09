import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// Vitest runs with globals: false, so @testing-library/react cannot register
// its own afterEach(cleanup); do it explicitly so components unmount between
// tests instead of stacking up.
afterEach(() => cleanup())

// jsdom does not implement matchMedia, which the theme store calls at module
// load through initTheme(); provide a minimal stub for the jsdom-based tests.
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}
