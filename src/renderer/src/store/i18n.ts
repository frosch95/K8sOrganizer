import { create } from 'zustand'

import {
  type FlatKey,
  initLocale,
  type Locale,
  persistLocale,
  translate,
} from '../lib/i18n'
import { de } from '../lib/locales/de'
import { en } from '../lib/locales/en'
import { updateSettings } from '../lib/settings'

interface I18nState {
  locale: Locale
  setLocale: (locale: Locale) => void
}

export const useI18nStore = create<I18nState>((set) => ({
  locale: initLocale(),
  setLocale: (locale) => {
    persistLocale(locale)
    updateSettings({ locale })
    set({ locale })
  },
}))

export type TFunction = (key: FlatKey, vars?: Record<string, string | number>) => string

/** Returns a translate function for the active locale; re-renders on locale change. */
export function useT(): TFunction {
  const locale = useI18nStore((s) => s.locale)
  const dict = locale === 'de' ? de : en
  return (key, vars) => translate(dict, key, vars)
}
