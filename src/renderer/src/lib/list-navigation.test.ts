import { describe, expect, it } from 'vitest'
import { nextListCursor, selectRange } from './list-navigation'

describe('nextListCursor', () => {
  it('moves down from null to the first row', () => {
    expect(nextListCursor(null, 5, 'ArrowDown')).toBe(0)
  })

  it('moves down and clamps at the last row', () => {
    expect(nextListCursor(3, 5, 'ArrowDown')).toBe(4)
    expect(nextListCursor(4, 5, 'ArrowDown')).toBe(4)
  })

  it('moves up and clamps at the first row', () => {
    expect(nextListCursor(1, 5, 'ArrowUp')).toBe(0)
    expect(nextListCursor(0, 5, 'ArrowUp')).toBe(0)
  })

  it('moves up from null to the last row', () => {
    expect(nextListCursor(null, 5, 'ArrowUp')).toBe(4)
  })
})

describe('selectRange', () => {
  it('adds the inclusive range to the selection', () => {
    const keys = ['a', 'b', 'c', 'd']
    expect([...selectRange(new Set(['x']), keys, 1, 3)]).toEqual(['x', 'b', 'c', 'd'])
  })

  it('handles a reversed range', () => {
    const keys = ['a', 'b', 'c', 'd']
    expect([...selectRange(new Set(), keys, 3, 1)]).toEqual(['b', 'c', 'd'])
  })
})
