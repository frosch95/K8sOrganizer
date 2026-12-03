import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  EMPTY_TABLE_STATE,
  getTableState,
  type LegacySettings,
  parseSettings,
  serializeSettings,
  setTableState,
} from './settings'

const noLegacy: LegacySettings = { theme: null, locale: null, detailWidth: null }

describe('parseSettings', () => {
  it('falls back to system defaults when nothing is stored', () => {
    expect(parseSettings(null, noLegacy, true, 'en-US')).toEqual({
      theme: 'dark',
      locale: 'en',
      detailWidth: null,
      detailRatio: null,
      table: {},
    })
    expect(parseSettings(null, noLegacy, false, 'de-DE')).toEqual({
      theme: 'light',
      locale: 'de',
      detailWidth: null,
      detailRatio: null,
      table: {},
    })
  })

  it('reads the unified JSON key', () => {
    const raw = serializeSettings({
      theme: 'light',
      locale: 'de',
      detailWidth: 500,
      detailRatio: null,
      table: {},
    })
    expect(parseSettings(raw, noLegacy, true, 'en-US')).toEqual({
      theme: 'light',
      locale: 'de',
      detailWidth: 500,
      detailRatio: null,
      table: {},
    })
  })

  it('migrates the legacy single keys when no unified key exists', () => {
    const legacy: LegacySettings = { theme: 'light', locale: 'de', detailWidth: '460' }
    expect(parseSettings(null, legacy, true, 'en-US')).toEqual({
      theme: 'light',
      locale: 'de',
      detailWidth: 460,
      detailRatio: null,
      table: {},
    })
  })

  it('prefers the unified key over legacy keys', () => {
    const raw = serializeSettings({
      theme: 'dark',
      locale: 'en',
      detailWidth: 420,
      detailRatio: null,
      table: {},
    })
    const legacy: LegacySettings = { theme: 'light', locale: 'de', detailWidth: '999' }
    expect(parseSettings(raw, legacy, false, 'de-DE').theme).toBe('dark')
  })

  it('ignores corrupted JSON and invalid values', () => {
    expect(parseSettings('{not json', noLegacy, true, 'en-US').theme).toBe('dark')
    const raw = JSON.stringify({ theme: 'blue', locale: 'fr', detailWidth: 'wide' })
    expect(parseSettings(raw, noLegacy, false, 'de-DE')).toEqual({
      theme: 'light',
      locale: 'de',
      detailWidth: null,
      detailRatio: null,
      table: {},
    })
  })

  it('serializes to JSON that parses back to the same settings', () => {
    const s = {
      theme: 'dark' as const,
      locale: 'de' as const,
      detailWidth: 380,
      detailRatio: null,
      table: {},
    }
    expect(parseSettings(serializeSettings(s), noLegacy, true, 'en')).toEqual(s)
  })

  it('sanitizes a well-formed table map', () => {
    const raw = JSON.stringify({
      theme: 'dark',
      locale: 'en',
      detailWidth: null,
      table: {
        pods: { sort: { id: 'name', dir: 'asc' }, columns: { ip: true, ports: false } },
        services: { sort: null, columns: {} },
      },
    })
    const s = parseSettings(raw, noLegacy, true, 'en')
    expect(s.table.pods).toEqual({
      sort: { id: 'name', dir: 'asc' },
      columns: { ip: true, ports: false },
    })
    expect(s.table.services).toEqual({ sort: null, columns: {} })
  })

  it('drops malformed table entries', () => {
    const raw = JSON.stringify({
      theme: 'dark',
      locale: 'en',
      detailWidth: null,
      table: {
        pods: { sort: { id: 5, dir: 'sideways' }, columns: { ip: 'yes' } },
        bad: 'nope',
        good: { sort: { id: 'age', dir: 'desc' }, columns: { ip: true } },
      },
    })
    const s = parseSettings(raw, noLegacy, true, 'en')
    expect(s.table.pods).toEqual({ sort: null, columns: {} })
    expect(s.table.bad).toBeUndefined()
    expect(s.table.good).toEqual({ sort: { id: 'age', dir: 'desc' }, columns: { ip: true } })
  })

  it('reads a valid detail ratio and drops an invalid one', () => {
    const ok = JSON.stringify({ theme: 'dark', locale: 'en', detailRatio: 0.42 })
    expect(parseSettings(ok, noLegacy, true, 'en').detailRatio).toBe(0.42)
    const bad = JSON.stringify({ theme: 'dark', locale: 'en', detailRatio: 7 })
    expect(parseSettings(bad, noLegacy, true, 'en').detailRatio).toBeNull()
  })

  it('treats a non-object table as empty', () => {
    const raw = JSON.stringify({ theme: 'dark', locale: 'en', detailWidth: null, table: 'oops' })
    expect(parseSettings(raw, noLegacy, true, 'en').table).toEqual({})
  })
})

describe('table state helpers', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    })
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    vi.stubGlobal('navigator', { language: 'en-US' })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the empty state when nothing is stored', () => {
    expect(getTableState('pods')).toEqual(EMPTY_TABLE_STATE)
  })

  it('round-trips a table state through localStorage', () => {
    setTableState('pods', { sort: { id: 'age', dir: 'desc' }, columns: { ip: true } })
    expect(getTableState('pods')).toEqual({
      sort: { id: 'age', dir: 'desc' },
      columns: { ip: true },
    })
    // Other types stay at the default.
    expect(getTableState('services')).toEqual(EMPTY_TABLE_STATE)
  })

  it('preserves other types when updating one', () => {
    setTableState('pods', { sort: { id: 'name', dir: 'asc' }, columns: {} })
    setTableState('services', { sort: null, columns: { externalIP: true } })
    expect(getTableState('pods').sort).toEqual({ id: 'name', dir: 'asc' })
    expect(getTableState('services').columns).toEqual({ externalIP: true })
  })
})
