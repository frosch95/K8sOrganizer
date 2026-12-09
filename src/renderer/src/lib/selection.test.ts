import { describe, expect, it } from 'vitest'
import { pruneSelection, toggleKey } from './selection'

describe('toggleKey', () => {
  it('adds a key that is absent', () => {
    expect(toggleKey(new Set(['a']), 'b').has('b')).toBe(true)
  })

  it('removes a key that is present', () => {
    expect(toggleKey(new Set(['a']), 'a').has('a')).toBe(false)
  })
})

describe('pruneSelection', () => {
  it('drops keys that are no longer present', () => {
    const pruned = pruneSelection(new Set(['a', 'b', 'c']), new Set(['a', 'c']))
    expect([...pruned].sort()).toEqual(['a', 'c'])
  })

  it('returns the same set when nothing changed', () => {
    const selected = new Set(['a', 'b'])
    expect(pruneSelection(selected, new Set(['a', 'b']))).toBe(selected)
  })
})
