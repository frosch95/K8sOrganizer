/** One editable key/value row of a ConfigMap's `data`. */
export interface DataEntry {
  key: string
  value: string
}

/** Converts a ConfigMap `data` object into editable entries (stable order). */
export function dataToEntries(data: unknown): DataEntry[] {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return []
  return Object.entries(data as Record<string, unknown>).map(([key, value]) => ({
    key,
    value: String(value),
  }))
}

/** Converts entries back into a `data` object; undefined when empty. */
export function entriesToData(entries: DataEntry[]): Record<string, string> | undefined {
  const data: Record<string, string> = {}
  for (const e of entries) {
    if (e.key) data[e.key] = e.value
  }
  return Object.keys(data).length > 0 ? data : undefined
}

/** ConfigMap keys must match this (same rule as the API server). */
export const CONFIGMAP_KEY_RE = /^[-._a-zA-Z0-9]+$/

export type EntryError =
  | { type: 'emptyKey' }
  | { type: 'invalidKey'; key: string }
  | { type: 'duplicateKey'; key: string }

/** Validates the entry list; returns the first error or null when valid. */
export function validateEntries(entries: DataEntry[]): EntryError | null {
  const seen = new Set<string>()
  for (const e of entries) {
    if (!e.key) return { type: 'emptyKey' }
    if (!CONFIGMAP_KEY_RE.test(e.key)) return { type: 'invalidKey', key: e.key }
    if (seen.has(e.key)) return { type: 'duplicateKey', key: e.key }
    seen.add(e.key)
  }
  return null
}
