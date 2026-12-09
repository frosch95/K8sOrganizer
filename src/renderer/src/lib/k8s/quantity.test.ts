import { describe, expect, it } from 'vitest'
import { formatQuantity, parseQuantity } from './quantity'

describe('parseQuantity', () => {
  it('parses plain, milli and decimal quantities', () => {
    expect(parseQuantity('2')).toBe(2)
    expect(parseQuantity('1.5')).toBe(1.5)
    expect(parseQuantity('100m')).toBe(0.1)
    expect(parseQuantity('-0.5')).toBe(-0.5)
  })

  it('parses binary suffixes', () => {
    expect(parseQuantity('1Ki')).toBe(1024)
    expect(parseQuantity('128Mi')).toBe(128 * 1024 ** 2)
    expect(parseQuantity('2Gi')).toBe(2 * 1024 ** 3)
    expect(parseQuantity('1Pi')).toBe(1024 ** 5)
  })

  it('parses decimal suffixes', () => {
    expect(parseQuantity('1k')).toBe(1e3)
    expect(parseQuantity('2M')).toBe(2e6)
    expect(parseQuantity('3G')).toBe(3e9)
    expect(parseQuantity('1T')).toBe(1e12)
    expect(parseQuantity('1P')).toBe(1e15)
  })

  it('trims surrounding whitespace', () => {
    expect(parseQuantity(' 500m ')).toBe(0.5)
  })

  it('returns null for unparsable input', () => {
    expect(parseQuantity('abc')).toBeNull()
    expect(parseQuantity('5Xi')).toBeNull()
    expect(parseQuantity('')).toBeNull()
    // This renderer helper intentionally does not support scientific notation.
    expect(parseQuantity('1e3')).toBeNull()
  })
})

describe('formatQuantity', () => {
  it('keeps integers as plain numbers', () => {
    expect(formatQuantity(2)).toBe('2')
    expect(formatQuantity(-3)).toBe('-3')
  })

  it('formats milli units for values that are whole thousandths', () => {
    expect(formatQuantity(0.5)).toBe('500m')
    expect(formatQuantity(0.1)).toBe('100m')
    expect(formatQuantity(2.5)).toBe('2500m')
  })

  it('rounds other fractions to six decimals', () => {
    expect(formatQuantity(1 / 3)).toBe('0.333333')
  })
})
