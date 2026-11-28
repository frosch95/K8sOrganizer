import { describe, expect, it } from 'vitest'

import { parseSettings, serializeSettings, type LegacySettings } from './settings'

const noLegacy: LegacySettings = { theme: null, locale: null, detailWidth: null }

describe('parseSettings', () => {
  it('falls back to system defaults when nothing is stored', () => {
    expect(parseSettings(null, noLegacy, true, 'en-US')).toEqual({
      theme: 'dark',
      locale: 'en',
      detailWidth: null,
    })
    expect(parseSettings(null, noLegacy, false, 'de-DE')).toEqual({
      theme: 'light',
      locale: 'de',
      detailWidth: null,
    })
  })

  it('reads the unified JSON key', () => {
    const raw = serializeSettings({ theme: 'light', locale: 'de', detailWidth: 500 })
    expect(parseSettings(raw, noLegacy, true, 'en-US')).toEqual({
      theme: 'light',
      locale: 'de',
      detailWidth: 500,
    })
  })

  it('migrates the legacy single keys when no unified key exists', () => {
    const legacy: LegacySettings = { theme: 'light', locale: 'de', detailWidth: '460' }
    expect(parseSettings(null, legacy, true, 'en-US')).toEqual({
      theme: 'light',
      locale: 'de',
      detailWidth: 460,
    })
  })

  it('prefers the unified key over legacy keys', () => {
    const raw = serializeSettings({ theme: 'dark', locale: 'en', detailWidth: 420 })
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
    })
  })

  it('serializes to JSON that parses back to the same settings', () => {
    const s = { theme: 'dark' as const, locale: 'de' as const, detailWidth: 380 }
    expect(parseSettings(serializeSettings(s), noLegacy, true, 'en')).toEqual(s)
  })
})
