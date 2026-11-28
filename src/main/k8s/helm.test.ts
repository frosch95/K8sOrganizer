import zlib from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { decodeReleaseSecret } from './helm'

describe('decodeReleaseSecret', () => {
  it('round-trips a gzipped base64 release payload', () => {
    const payload = {
      name: 'my-release',
      namespace: 'default',
      version: '3',
      info: { status: 'deployed', last_deployed: '2026-11-28T10:00:00Z', notes: 'hello' },
      chart: { metadata: { name: 'nginx', version: '1.2.3', appVersion: '1.25' } },
      manifest: 'apiVersion: v1\nkind: ConfigMap\n',
      config: { replicaCount: 2 },
    }
    const encoded = zlib.gzipSync(JSON.stringify(payload)).toString('base64')
    expect(decodeReleaseSecret(encoded)).toEqual(payload)
  })

  it('decodes plain (non-gzipped) base64 JSON from newer helm versions', () => {
    const payload = {
      name: 'traefik',
      namespace: 'default',
      version: '1',
      info: { status: 'deployed' },
    }
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64')
    expect(decodeReleaseSecret(encoded)).toEqual(payload)
  })

  it('throws on invalid input', () => {
    expect(() => decodeReleaseSecret('not-valid!!!')).toThrow()
  })
})
