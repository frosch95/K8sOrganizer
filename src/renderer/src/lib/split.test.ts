import { describe, expect, it } from 'vitest'

import {
  DEFAULT_DETAIL_RATIO,
  detailWidthFor,
  MAXIMIZED_RATIO,
  ratioForWidth,
  sanitizeRatio,
  toggledRatio,
} from './split'

describe('detailWidthFor', () => {
  it('scales with the available width', () => {
    expect(detailWidthFor(0.4, 1000)).toBe(400)
    expect(detailWidthFor(0.4, 2000)).toBe(800)
  })

  it('respects the minimum detail width and the space kept for the table', () => {
    expect(detailWidthFor(0.1, 1000)).toBe(280)
    expect(detailWidthFor(MAXIMIZED_RATIO, 1000)).toBe(680)
    expect(detailWidthFor(MAXIMIZED_RATIO, 2000)).toBe(1680)
  })
})

describe('ratioForWidth', () => {
  it('converts a dragged width to a ratio', () => {
    expect(ratioForWidth(500, 1000)).toBe(0.5)
  })

  it('clamps before converting', () => {
    expect(ratioForWidth(100, 1000)).toBe(0.28)
    expect(ratioForWidth(990, 1000)).toBe(0.68)
  })

  it('falls back to the default without a measured width', () => {
    expect(ratioForWidth(500, 0)).toBe(DEFAULT_DETAIL_RATIO)
  })
})

describe('toggledRatio', () => {
  it('maximizes, and restores the default when already maximized', () => {
    expect(toggledRatio(0.4, 1000)).toBe(MAXIMIZED_RATIO)
    expect(toggledRatio(MAXIMIZED_RATIO, 1000)).toBe(DEFAULT_DETAIL_RATIO)
    // A drag to the limit counts as maximized too.
    expect(toggledRatio(0.68, 1000)).toBe(DEFAULT_DETAIL_RATIO)
  })
})

describe('sanitizeRatio', () => {
  it('accepts ratios in (0, 1] only', () => {
    expect(sanitizeRatio(0.5)).toBe(0.5)
    expect(sanitizeRatio(1)).toBe(1)
    expect(sanitizeRatio(0)).toBeNull()
    expect(sanitizeRatio(1.5)).toBeNull()
    expect(sanitizeRatio('0.5')).toBeNull()
    expect(sanitizeRatio(Number.NaN)).toBeNull()
  })
})
