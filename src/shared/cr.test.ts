import { describe, expect, it } from 'vitest'
import { formatCrKey, isCrKey, parseCrKey } from './cr'

describe('cr keys', () => {
  it('round-trips group/version/plural', () => {
    const key = formatCrKey('example.com', 'v1', 'myresources')
    expect(key).toBe('cr:example.com/v1/myresources')
    expect(isCrKey(key)).toBe(true)
    expect(parseCrKey(key)).toEqual({ group: 'example.com', version: 'v1', plural: 'myresources' })
  })

  it('does not treat normal resource types as cr keys', () => {
    expect(isCrKey('pods')).toBe(false)
  })

  it('rejects malformed keys', () => {
    expect(() => parseCrKey('cr:example.com/v1')).toThrow()
  })
})
