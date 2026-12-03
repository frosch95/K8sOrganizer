/**
 * Split between the main section (table) and the detail panel, stored as a
 * ratio: the detail panel's share of the width both share. A ratio keeps
 * the proportions when the window size changes; pixel limits still apply.
 */

export const MIN_DETAIL_WIDTH = 280
/** Space always left for the table, also when the detail panel is maximized. */
export const MIN_TABLE_WIDTH = 320
export const DEFAULT_DETAIL_RATIO = 0.35
/** Stored for "maximized": always the widest the limits allow. */
export const MAXIMIZED_RATIO = 1

/** A valid stored ratio, or null. */
export function sanitizeRatio(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1
    ? value
    : null
}

export function maxDetailWidth(areaWidth: number): number {
  return Math.max(MIN_DETAIL_WIDTH, areaWidth - MIN_TABLE_WIDTH)
}

/** Detail width in px for a ratio, within the pixel limits (as the CSS clamps it). */
export function detailWidthFor(ratio: number, areaWidth: number): number {
  return Math.min(maxDetailWidth(areaWidth), Math.max(MIN_DETAIL_WIDTH, ratio * areaWidth))
}

/** Ratio for a dragged detail width, clamped to the pixel limits first. */
export function ratioForWidth(width: number, areaWidth: number): number {
  if (areaWidth <= 0) return DEFAULT_DETAIL_RATIO
  const clamped = Math.min(maxDetailWidth(areaWidth), Math.max(MIN_DETAIL_WIDTH, width))
  return Math.min(1, clamped / areaWidth)
}

/** Double-click: maximize, or restore the default when already maximized. */
export function toggledRatio(ratio: number, areaWidth: number): number {
  const maximized = detailWidthFor(ratio, areaWidth) >= maxDetailWidth(areaWidth) - 1
  return maximized ? DEFAULT_DETAIL_RATIO : MAXIMIZED_RATIO
}
