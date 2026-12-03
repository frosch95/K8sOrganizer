import { describe, expect, it } from 'vitest'

import { ageOf, ageRefreshInterval, dateOf, formatAge } from './age'

const s = 1000
const m = 60 * s
const h = 60 * m

describe('formatAge', () => {
  it('shows seconds below 10 minutes', () => {
    expect(formatAge(0)).toBe('0s')
    expect(formatAge(45 * s)).toBe('45s')
    expect(formatAge(3 * m + 12 * s)).toBe('3m12s')
    expect(formatAge(9 * m + 59 * s)).toBe('9m59s')
  })

  it('shows minutes, hours and days for older objects', () => {
    expect(formatAge(10 * m)).toBe('10m')
    expect(formatAge(59 * m + 30 * s)).toBe('59m')
    expect(formatAge(5 * h)).toBe('5h')
    expect(formatAge(47 * h)).toBe('47h')
    expect(formatAge(72 * h)).toBe('3d')
  })

  it('treats clock skew (timestamps in the future) as zero', () => {
    expect(formatAge(-5 * s)).toBe('0s')
  })
})

describe('ageOf', () => {
  it('formats an ISO timestamp relative to now', () => {
    const now = Date.parse('2026-12-03T12:00:00Z')
    expect(ageOf('2026-12-03T11:57:48Z', now)).toBe('2m12s')
    expect(ageOf(undefined, now)).toBe('-')
    expect(ageOf('not a date', now)).toBe('-')
  })
})

describe('ageRefreshInterval', () => {
  it('ticks every second while something younger than 10 minutes is shown', () => {
    const now = 100 * h
    expect(ageRefreshInterval(now - 9 * m, now)).toBe(1000)
    expect(ageRefreshInterval(now - 11 * m, now)).toBe(30_000)
    expect(ageRefreshInterval(null, now)).toBe(30_000)
  })
})

describe('dateOf', () => {
  it('formats a timestamp as local date and time, nothing for missing or invalid ones', () => {
    const ts = '2026-12-03T11:57:48Z'
    expect(dateOf(ts)).toBe(new Date(ts).toLocaleString())
    expect(dateOf(undefined)).toBeUndefined()
    expect(dateOf('not a date')).toBeUndefined()
  })
})
