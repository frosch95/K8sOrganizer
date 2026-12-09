/** Returns a copy of `selected` with `key` toggled (added if absent, removed if present). */
export function toggleKey(selected: Set<string>, key: string): Set<string> {
  const next = new Set(selected)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}

/**
 * Keeps only the selected keys that are still present. Returns the same set
 * reference when nothing changed, so React can bail out of a re-render.
 */
export function pruneSelection(selected: Set<string>, present: ReadonlySet<string>): Set<string> {
  const next = new Set([...selected].filter((k) => present.has(k)))
  return next.size === selected.size ? selected : next
}
