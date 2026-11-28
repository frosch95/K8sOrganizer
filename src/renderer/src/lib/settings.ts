import { LOCALE_STORAGE_KEY, resolveInitialLocale, type Locale } from './i18n'
import { resolveInitialTheme, THEME_STORAGE_KEY, type Theme } from './theme'

/**
 * Unified persisted settings. Written to one localStorage key after every
 * change; the legacy single keys (theme, locale, detail width) are still
 * read as fallback and keep being written for compatibility with the
 * pre-paint init script.
 */
export const SETTINGS_STORAGE_KEY = 'k8sorganizer-settings'
export const DETAIL_WIDTH_STORAGE_KEY = 'k8sorganizer-detail-width'

export interface Settings {
  theme: Theme
  locale: Locale
  /** Detail panel width in px; null = never resized by the user. */
  detailWidth: number | null
}

export interface LegacySettings {
  theme: string | null
  locale: string | null
  detailWidth: string | null
}

/**
 * Pure settings resolution: the unified JSON key wins; missing or invalid
 * values fall back to the legacy keys and then to the system defaults.
 */
export function parseSettings(
  raw: string | null,
  legacy: LegacySettings,
  systemDark: boolean,
  navigatorLanguage: string,
): Settings {
  let parsed: Partial<Settings> = {}
  if (raw) {
    try {
      parsed = JSON.parse(raw) as Partial<Settings>
    } catch {
      // corrupted JSON — fall through to legacy/defaults
    }
  }
  const theme =
    parsed.theme === 'light' || parsed.theme === 'dark'
      ? parsed.theme
      : resolveInitialTheme(legacy.theme, systemDark)
  const locale =
    parsed.locale === 'en' || parsed.locale === 'de'
      ? parsed.locale
      : resolveInitialLocale(legacy.locale, navigatorLanguage)
  const legacyWidth = Number(legacy.detailWidth)
  const detailWidth =
    typeof parsed.detailWidth === 'number' && Number.isFinite(parsed.detailWidth)
      ? parsed.detailWidth
      : Number.isFinite(legacyWidth) && legacy.detailWidth !== null
        ? legacyWidth
        : null
  return { theme, locale, detailWidth }
}

export function serializeSettings(s: Settings): string {
  return JSON.stringify(s)
}

/** Reads the unified settings, migrating legacy keys on first load. */
export function loadSettings(): Settings {
  return parseSettings(
    localStorage.getItem(SETTINGS_STORAGE_KEY),
    {
      theme: localStorage.getItem(THEME_STORAGE_KEY),
      locale: localStorage.getItem(LOCALE_STORAGE_KEY),
      detailWidth: localStorage.getItem(DETAIL_WIDTH_STORAGE_KEY),
    },
    window.matchMedia('(prefers-color-scheme: dark)').matches,
    navigator.language,
  )
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(SETTINGS_STORAGE_KEY, serializeSettings(s))
}

/** Applies a patch and persists the result immediately. Returns the new settings. */
export function updateSettings(patch: Partial<Settings>): Settings {
  const next = { ...loadSettings(), ...patch }
  saveSettings(next)
  return next
}
