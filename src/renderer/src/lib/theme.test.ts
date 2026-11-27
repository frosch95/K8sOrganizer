import { describe, expect, it } from 'vitest'
import { resolveInitialTheme, THEME_STORAGE_KEY } from './theme'

describe('resolveInitialTheme', () => {
  it('prefers the stored theme when valid', () => {
    expect(resolveInitialTheme('light', true)).toBe('light')
    expect(resolveInitialTheme('dark', false)).toBe('dark')
  })

  it('falls back to the system preference when nothing stored', () => {
    expect(resolveInitialTheme(null, true)).toBe('dark')
    expect(resolveInitialTheme(null, false)).toBe('light')
  })

  it('ignores invalid stored values', () => {
    expect(resolveInitialTheme('blue', true)).toBe('dark')
  })

  it('exposes the storage key used by the init script', () => {
    expect(THEME_STORAGE_KEY).toBe('k8sorganizer-theme')
  })
})
