import { describe, expect, it } from 'vitest'

import { dataToEntries, entriesToData, validateEntries } from './configmap'

describe('dataToEntries', () => {
  it('converts a data object into entries', () => {
    expect(dataToEntries({ app: 'nginx', debug: 'true' })).toEqual([
      { key: 'app', value: 'nginx' },
      { key: 'debug', value: 'true' },
    ])
  })

  it('stringifies non-string values and ignores invalid input', () => {
    expect(dataToEntries({ port: 8080 })).toEqual([{ key: 'port', value: '8080' }])
    expect(dataToEntries(null)).toEqual([])
    expect(dataToEntries('nope')).toEqual([])
    expect(dataToEntries([1, 2])).toEqual([])
  })
})

describe('entriesToData', () => {
  it('round-trips with dataToEntries', () => {
    const data = { app: 'nginx', 'my.key': 'v1' }
    expect(entriesToData(dataToEntries(data))).toEqual(data)
  })

  it('drops entries with empty keys and returns undefined when empty', () => {
    expect(entriesToData([{ key: '', value: 'x' }])).toBeUndefined()
    expect(entriesToData([{ key: 'a', value: '' }])).toEqual({ a: '' })
  })
})

describe('validateEntries', () => {
  it('accepts valid keys', () => {
    expect(
      validateEntries([
        { key: 'app', value: 'x' },
        { key: 'my-key_1.0', value: 'y' },
      ]),
    ).toBeNull()
  })

  it('rejects empty, invalid and duplicate keys', () => {
    expect(validateEntries([{ key: '', value: 'x' }])).toEqual({ type: 'emptyKey' })
    expect(validateEntries([{ key: 'has space', value: 'x' }])).toEqual({
      type: 'invalidKey',
      key: 'has space',
    })
    expect(
      validateEntries([
        { key: 'a', value: '1' },
        { key: 'a', value: '2' },
      ]),
    ).toEqual({ type: 'duplicateKey', key: 'a' })
  })
})
