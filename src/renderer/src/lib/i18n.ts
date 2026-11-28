import { en } from './locales/en'

/** Deeply widens the literal types of `en` to plain strings (keeps readonly). */
type Widen<T> = T extends string ? string : { [K in keyof T]: Widen<T[K]> }

/** Message dictionary shape; every locale must provide the same keys. */
export type Messages = Widen<typeof en>

/** All nested keys as dot paths, e.g. 'sidebar.group.Workloads'. */
type DeepKeys<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : DeepKeys<T[K], `${P}${K}.`>
}[keyof T & string]

export type FlatKey = DeepKeys<typeof en>

export type Locale = 'en' | 'de'

export const LOCALES: Locale[] = ['en', 'de']

export const LOCALE_STORAGE_KEY = 'k8sorganizer-locale'

type Vars = Record<string, string | number>

/** Looks up a dot-path key in a dictionary, falling back to English, then to the key. */
export function translate(messages: Messages, key: FlatKey, vars?: Vars): string {
  const lookup = (dict: unknown): string | undefined => {
    let node = dict
    for (const part of key.split('.')) {
      if (typeof node !== 'object' || node === null) return undefined
      node = (node as Record<string, unknown>)[part]
    }
    return typeof node === 'string' ? node : undefined
  }
  const raw = lookup(messages) ?? lookup(en) ?? key
  if (!vars) return raw
  return Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), raw)
}

/** Stored locale wins; otherwise fall back to the browser language. */
export function resolveInitialLocale(stored: string | null, navigatorLanguage: string): Locale {
  if (stored === 'en' || stored === 'de') return stored
  return navigatorLanguage.toLowerCase().startsWith('de') ? 'de' : 'en'
}

export function applyLocale(locale: Locale): void {
  document.documentElement.lang = locale
}

export function initLocale(): Locale {
  const locale = resolveInitialLocale(localStorage.getItem(LOCALE_STORAGE_KEY), navigator.language)
  applyLocale(locale)
  return locale
}

export function persistLocale(locale: Locale): void {
  localStorage.setItem(LOCALE_STORAGE_KEY, locale)
  applyLocale(locale)
}
