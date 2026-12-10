import { describe, expect, it } from 'vitest'
import { nameOf, nodeAddresses, nsOf, numOf, portsOf, str, tsOf } from './fields'

describe('str', () => {
  it('uses the fallback for empty values', () => {
    expect(str(undefined)).toBe('-')
    expect(str(null)).toBe('-')
    expect(str('')).toBe('-')
  })

  it('renders dates as ISO strings', () => {
    const date = new Date('2026-01-02T03:04:05Z')
    expect(str(date)).toBe(date.toISOString())
  })

  it('JSON-stringifies objects and strings other values', () => {
    expect(str({ a: 1 })).toBe('{"a":1}')
    expect(str('x')).toBe('x')
    expect(str(42)).toBe('42')
  })
})

describe('nameOf and nsOf', () => {
  it('reads name and namespace, with fallbacks', () => {
    expect(nameOf({ metadata: { name: 'web' } })).toBe('web')
    expect(nameOf({})).toBe('')
    expect(nsOf({ metadata: { namespace: 'shop' } })).toBe('shop')
    expect(nsOf({})).toBe('-')
  })
})

describe('tsOf', () => {
  it('returns creation epoch milliseconds', () => {
    const item = { metadata: { creationTimestamp: '2026-01-01T00:00:00Z' } }
    expect(tsOf(item)).toBe(Date.parse('2026-01-01T00:00:00Z'))
  })

  it('returns 0 when there is no creation timestamp', () => {
    expect(tsOf({})).toBe(0)
  })
})

describe('numOf', () => {
  it('extracts the first number in a string', () => {
    expect(numOf('3/5')).toBe(3)
    expect(numOf('-1.5 running')).toBe(-1.5)
  })

  it('returns negative infinity when there is no number', () => {
    expect(numOf('Running')).toBe(Number.NEGATIVE_INFINITY)
  })
})

describe('portsOf', () => {
  it('renders service ports with target ports', () => {
    expect(portsOf({ spec: { ports: [{ port: 80, targetPort: 8080, protocol: 'TCP' }] } })).toBe(
      '80/TCP:8080',
    )
  })

  it('defaults the protocol to TCP and omits a missing target port', () => {
    expect(portsOf({ spec: { ports: [{ port: 443 }] } })).toBe('443/TCP')
  })

  it('renders pod container ports', () => {
    expect(
      portsOf({
        spec: {
          containers: [
            { ports: [{ containerPort: 8080 }, { containerPort: 9090, protocol: 'UDP' }] },
          ],
        },
      }),
    ).toBe('8080/TCP,9090/UDP')
  })

  it('falls back to a dash when there are no ports', () => {
    expect(portsOf({})).toBe('-')
    expect(portsOf({ spec: {} })).toBe('-')
  })
})

describe('nodeAddresses', () => {
  const node = {
    status: {
      addresses: [
        { type: 'InternalIP', address: '10.0.0.1' },
        { type: 'Hostname', address: 'node1' },
      ],
    },
  }

  it('finds the address of the requested type', () => {
    expect(nodeAddresses(node, 'InternalIP')).toBe('10.0.0.1')
    expect(nodeAddresses(node, 'Hostname')).toBe('node1')
  })

  it('falls back to a dash when the address is missing', () => {
    expect(nodeAddresses(node, 'ExternalIP')).toBe('-')
    expect(nodeAddresses({}, 'InternalIP')).toBe('-')
  })
})
