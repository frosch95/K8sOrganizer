export type ListNavigationKey = 'ArrowDown' | 'ArrowUp'

/**
 * Next row index for arrow-key navigation, clamped to [0, length-1]. From
 * null, ArrowDown starts at the first row and ArrowUp at the last row.
 */
export function nextListCursor(
  current: number | null,
  length: number,
  key: ListNavigationKey,
): number {
  const next = key === 'ArrowDown' ? (current ?? -1) + 1 : (current ?? length) - 1
  return Math.max(0, Math.min(length - 1, next))
}

/**
 * Returns a copy of `selected` with the keys in [from, to] added. The range
 * is inclusive and order-independent (a reversed from/to works the same).
 */
export function selectRange(
  selected: ReadonlySet<string>,
  keys: readonly string[],
  from: number,
  to: number,
): Set<string> {
  const next = new Set(selected)
  const [lo, hi] = from <= to ? [from, to] : [to, from]
  for (let i = lo; i <= hi; i++) next.add(keys[i])
  return next
}
