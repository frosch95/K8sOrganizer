import { describe, expect, it } from 'vitest'

import { base64Decode, base64Encode, isValidBase64 } from './secret'

describe('base64 helpers', () => {
  it('round-trips ASCII', () => {
    expect(base64Decode(base64Encode('hello world'))).toBe('hello world')
    expect(base64Encode('hello world')).toBe('aGVsbG8gd29ybGQ=')
  })

  it('round-trips UTF-8 (umlauts, emoji)', () => {
    expect(base64Decode(base64Encode('Grüße 🌍'))).toBe('Grüße 🌍')
  })

  it('decodes known base64 and rejects invalid input', () => {
    expect(base64Decode('aGVsbG8=')).toBe('hello')
    expect(base64Decode('not base64!!')).toBeNull()
    expect(base64Decode('abc')).toBeNull()
  })

  it('validates base64 shape', () => {
    expect(isValidBase64('aGVsbG8=')).toBe(true)
    expect(isValidBase64('aGVsbG8')).toBe(false) // 7 chars: not a multiple of 4
    expect(isValidBase64('')).toBe(true)
    expect(isValidBase64('abc!')).toBe(false)
    expect(isValidBase64('abcde')).toBe(false)
  })
})
