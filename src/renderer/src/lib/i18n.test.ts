import { describe, expect, it } from 'vitest'

import { type FlatKey, resolveInitialLocale, translate } from './i18n'
import { de } from './locales/de'
import { en } from './locales/en'

/** Recursively collects all flat keys ('section.leaf') of a dictionary. */
function flatKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null
      ? flatKeys(v as Record<string, unknown>, `${prefix}${k}.`)
      : [`${prefix}${k}`],
  )
}

describe('locale dictionaries', () => {
  it('de provides exactly the same keys as en', () => {
    expect(flatKeys(de as unknown as Record<string, unknown>).sort()).toEqual(
      flatKeys(en as unknown as Record<string, unknown>).sort(),
    )
  })

  it('no message is empty', () => {
    for (const key of flatKeys(en as unknown as Record<string, unknown>)) {
      expect(translate(en, key as FlatKey).length).toBeGreaterThan(0)
    }
  })
})

describe('resolveInitialLocale', () => {
  it('prefers the stored locale when valid', () => {
    expect(resolveInitialLocale('de', 'en-US')).toBe('de')
    expect(resolveInitialLocale('en', 'de-DE')).toBe('en')
  })

  it('falls back to the browser language', () => {
    expect(resolveInitialLocale(null, 'de-DE')).toBe('de')
    expect(resolveInitialLocale(null, 'de')).toBe('de')
    expect(resolveInitialLocale(null, 'en-US')).toBe('en')
    expect(resolveInitialLocale(null, 'fr-FR')).toBe('en')
  })

  it('ignores invalid stored values', () => {
    expect(resolveInitialLocale('fr', 'en-US')).toBe('en')
  })
})

describe('translate', () => {
  it('looks up nested keys and interpolates variables', () => {
    expect(translate(en, 'table.itemsFiltered', { shown: 3, total: 10 })).toBe('3 of 10 items')
    expect(translate(de, 'table.itemsFiltered', { shown: 3, total: 10 })).toBe('3 von 10 Einträgen')
    expect(translate(de, 'detail.deleteTitle', { name: 'web-1' })).toBe('web-1 löschen?')
  })

  it('returns the key itself for unknown keys', () => {
    expect(translate(en, 'nope.missing' as FlatKey)).toBe('nope.missing')
  })
})
