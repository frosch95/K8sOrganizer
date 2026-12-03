import { LOCALE_STORAGE_KEY, type Locale, resolveInitialLocale } from './i18n'
import { sanitizeRatio } from './split'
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
  /**
   * Legacy: detail panel width in px from before the ratio was stored. Only
   * read to migrate to detailRatio; no longer written.
   */
  detailWidth: number | null
  /**
   * Detail panel share of the width it shares with the table (0..1, 1 =
   * maximized); null = never resized by the user.
   */
  detailRatio: number | null
  /** Per-resource-type table view settings (sort + visible columns). */
  table: Record<string, TableViewState>
}

/** Persisted table view for one resource type. */
export interface TableViewState {
  sort: { id: string; dir: 'asc' | 'desc' } | null
  /** Column-id -> visible override; absent means the column's default. */
  columns: Record<string, boolean>
}

export const EMPTY_TABLE_STATE: TableViewState = { sort: null, columns: {} }

export interface LegacySettings {
  theme: string | null
  locale: string | null
  detailWidth: string | null
}

/**
 * Pure settings resolution: the unified JSON key wins; missing or invalid
 * values fall back to the legacy keys and then to the system defaults.
 */
function sanitizeSort(v: unknown): TableViewState['sort'] {
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    if (typeof o.id === 'string' && (o.dir === 'asc' || o.dir === 'desc')) {
      return { id: o.id, dir: o.dir }
    }
  }
  return null
}

/** Keeps only well-formed per-type table states from untrusted JSON. */
export function sanitizeTable(v: unknown): Record<string, TableViewState> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const out: Record<string, TableViewState> = {}
  for (const [key, val] of Object.entries(v as Record<string, unknown>)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue
    const o = val as Record<string, unknown>
    const columns: Record<string, boolean> = {}
    if (o.columns && typeof o.columns === 'object' && !Array.isArray(o.columns)) {
      for (const [ck, cv] of Object.entries(o.columns as Record<string, unknown>)) {
        if (typeof cv === 'boolean') columns[ck] = cv
      }
    }
    out[key] = { sort: sanitizeSort(o.sort), columns }
  }
  return out
}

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
  const detailRatio = sanitizeRatio(parsed.detailRatio)
  const table = sanitizeTable(parsed.table)
  return { theme, locale, detailWidth, detailRatio, table }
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

/** Reads the persisted table view for one resource type (defaults when absent). */
export function getTableState(resourceType: string): TableViewState {
  return loadSettings().table[resourceType] ?? EMPTY_TABLE_STATE
}

/** Persists the table view for one resource type immediately. */
export function setTableState(resourceType: string, state: TableViewState): void {
  const s = loadSettings()
  updateSettings({ table: { ...s.table, [resourceType]: state } })
}

const PALETTE_HINT_KEY = 'k8sorganizer-palette-hint-seen'

/** Whether the first-run "Ctrl+K opens the command palette" hint was dismissed. */
export function paletteHintSeen(): boolean {
  try {
    return localStorage.getItem(PALETTE_HINT_KEY) === '1'
  } catch {
    return true
  }
}

/** Dismisses the first-run palette hint permanently. */
export function dismissPaletteHint(): void {
  try {
    localStorage.setItem(PALETTE_HINT_KEY, '1')
  } catch {
    // storage unavailable — ignore
  }
}

const LOG_WRAP_KEY = 'k8sorganizer-log-wrap'

/** Whether the log viewer wraps long lines (default: no wrap, scroll horizontally). */
export function logWrapEnabled(): boolean {
  try {
    return localStorage.getItem(LOG_WRAP_KEY) === '1'
  } catch {
    return false
  }
}

export function setLogWrapEnabled(wrap: boolean): void {
  try {
    localStorage.setItem(LOG_WRAP_KEY, wrap ? '1' : '0')
  } catch {
    // storage unavailable — ignore
  }
}
