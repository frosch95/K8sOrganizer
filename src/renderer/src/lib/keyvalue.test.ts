import { describe, expect, it } from 'vitest'
import { dataToEntries, entriesToData, KEY_RE, validateEntries } from './keyvalue'

describe('dataToEntries', () => {
  it('converts a data object into stable entries', () => {
    expect(dataToEntries({ b: 2, a: 'x' })).toEqual([
      { key: 'b', value: '2' },
      { key: 'a', value: 'x' },
    ])
  })

  it('returns an empty list for non-object input', () => {
    expect(dataToEntries(undefined)).toEqual([])
    expect(dataToEntries(null)).toEqual([])
    expect(dataToEntries('x')).toEqual([])
    expect(dataToEntries([1, 2])).toEqual([])
  })
})

describe('entriesToData', () => {
  it('converts entries back into a data object', () => {
    expect(
      entriesToData([
        { key: 'a', value: '1' },
        { key: 'b', value: '2' },
      ]),
    ).toEqual({ a: '1', b: '2' })
  })

  it('skips empty keys and returns undefined when nothing remains', () => {
    expect(entriesToData([{ key: '', value: 'x' }])).toBeUndefined()
    expect(entriesToData([])).toBeUndefined()
  })
})

describe('validateEntries', () => {
  it('returns null for valid, unique, well-formed keys', () => {
    expect(
      validateEntries([
        { key: 'a', value: '1' },
        { key: 'b-c.2_d', value: '2' },
      ]),
    ).toBeNull()
  })

  it('flags an empty key', () => {
    expect(validateEntries([{ key: '', value: 'x' }])).toEqual({ type: 'emptyKey' })
  })

  it('flags an invalid key', () => {
    expect(validateEntries([{ key: 'bad key', value: 'x' }])).toEqual({
      type: 'invalidKey',
      key: 'bad key',
    })
    expect(validateEntries([{ key: 'slash/key', value: 'x' }])).toEqual({
      type: 'invalidKey',
      key: 'slash/key',
    })
  })

  it('flags a duplicate key', () => {
    expect(
      validateEntries([
        { key: 'a', value: '1' },
        { key: 'a', value: '2' },
      ]),
    ).toEqual({ type: 'duplicateKey', key: 'a' })
  })

  it('accepts the same key characters the API server allows', () => {
    for (const key of ['-', '.', '_', 'a', 'A', '0', 'k8s.io/name']) {
      if (key.includes('/')) expect(KEY_RE.test(key)).toBe(false)
      else expect(KEY_RE.test(key)).toBe(true)
    }
  })
})
