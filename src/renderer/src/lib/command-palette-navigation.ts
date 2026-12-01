export type PaletteNavigationKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End'

export function nextPaletteCursor(
  current: number,
  itemCount: number,
  key: PaletteNavigationKey,
  fromFilter = false,
): number {
  if (key === 'Home') return 0
  if (key === 'End') return Math.max(0, itemCount - 1)
  if (fromFilter) return key === 'ArrowDown' ? 0 : Math.max(0, itemCount - 1)
  return key === 'ArrowDown' ? (current + 1) % itemCount : (current - 1 + itemCount) % itemCount
}
