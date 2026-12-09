import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  initTheme: vi.fn(() => 'dark'),
  setTheme: vi.fn(),
  updateSettings: vi.fn(),
}))

vi.mock('../lib/theme', () => ({
  initTheme: mocks.initTheme,
  setTheme: mocks.setTheme,
}))
vi.mock('../lib/settings', () => ({ updateSettings: mocks.updateSettings }))

import { useThemeStore } from './theme'

describe('useThemeStore', () => {
  beforeEach(() => {
    mocks.setTheme.mockClear()
    mocks.updateSettings.mockClear()
    useThemeStore.setState({ theme: 'dark' })
  })

  it('toggles from dark to light and persists', () => {
    useThemeStore.getState().toggle()

    expect(useThemeStore.getState().theme).toBe('light')
    expect(mocks.setTheme).toHaveBeenCalledWith('light')
    expect(mocks.updateSettings).toHaveBeenCalledWith({ theme: 'light' })
  })

  it('toggles from light to dark', () => {
    useThemeStore.setState({ theme: 'light' })

    useThemeStore.getState().toggle()

    expect(useThemeStore.getState().theme).toBe('dark')
    expect(mocks.setTheme).toHaveBeenCalledWith('dark')
  })
})
