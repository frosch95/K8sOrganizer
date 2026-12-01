import { describe, expect, it } from 'vitest'
import { nextPaletteCursor } from './command-palette-navigation'

describe('command palette navigation', () => {
  it('moves from the filter to the first result with ArrowDown', () => {
    expect(nextPaletteCursor(0, 3, 'ArrowDown', true)).toBe(0)
  })

  it('moves from the filter to the last result with ArrowUp', () => {
    expect(nextPaletteCursor(0, 3, 'ArrowUp', true)).toBe(2)
  })

  it('wraps arrow navigation while focus is in the list', () => {
    expect(nextPaletteCursor(2, 3, 'ArrowDown')).toBe(0)
    expect(nextPaletteCursor(0, 3, 'ArrowUp')).toBe(2)
  })
})
