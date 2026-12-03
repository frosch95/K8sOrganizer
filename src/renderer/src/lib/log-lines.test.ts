import { describe, expect, it } from 'vitest'

import { LineWidthTracker, tailLines } from './log-lines'

describe('LineWidthTracker', () => {
  it('tracks the widest line, including lines split across chunks', () => {
    const t = new LineWidthTracker()
    expect(t.push('abc\nabcdef')).toBe(6)
    expect(t.push('ghij\nx\n')).toBe(10)
    expect(t.push('short\n')).toBe(10)
    expect(t.max).toBe(10)
  })

  it('ignores ANSI escapes and carriage returns, expands tabs', () => {
    const t = new LineWidthTracker()
    expect(t.push('\x1b[31mred\x1b[0m\r\n')).toBe(3)
    expect(t.push('a\tb\n')).toBe(9)
  })

  it('starts over after reset', () => {
    const t = new LineWidthTracker()
    t.push('a very long line\n')
    t.reset()
    expect(t.push('ab\n')).toBe(2)
  })
})

describe('tailLines', () => {
  it('returns the last n lines', () => {
    expect(tailLines('1\n2\n3\n4\n', 2)).toBe('3\n4\n')
    expect(tailLines('1\n2\n3\n4', 2)).toBe('3\n4')
  })

  it('returns everything when there are fewer lines', () => {
    expect(tailLines('1\n2\n', 5)).toBe('1\n2\n')
    expect(tailLines('', 5)).toBe('')
  })
})
