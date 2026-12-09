import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  initLocale: vi.fn(() => 'en'),
  persistLocale: vi.fn(),
  updateSettings: vi.fn(),
}))

vi.mock('../lib/i18n', () => ({
  initLocale: mocks.initLocale,
  persistLocale: mocks.persistLocale,
  translate: vi.fn(),
}))
vi.mock('../lib/locales/de', () => ({ de: {} }))
vi.mock('../lib/locales/en', () => ({ en: {} }))
vi.mock('../lib/settings', () => ({ updateSettings: mocks.updateSettings }))

import { useI18nStore } from './i18n'

describe('useI18nStore', () => {
  beforeEach(() => {
    mocks.persistLocale.mockClear()
    mocks.updateSettings.mockClear()
    useI18nStore.setState({ locale: 'en' })
  })

  it('setLocale persists the new locale and updates state', () => {
    useI18nStore.getState().setLocale('de')

    expect(useI18nStore.getState().locale).toBe('de')
    expect(mocks.persistLocale).toHaveBeenCalledWith('de')
    expect(mocks.updateSettings).toHaveBeenCalledWith({ locale: 'de' })
  })
})
