import zlib from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { decodeReleaseSecret, helmLabelSelector, latestRevisionSecrets } from './helm'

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

  it('decodes double-base64-encoded gzip payloads (H4sI...)', () => {
    const payload = {
      name: 'traefik',
      namespace: 'default',
      version: '1',
      info: { status: 'deployed' },
    }
    const gzipped = zlib.gzipSync(JSON.stringify(payload))
    // helm stores base64(gzip(json)); some versions encode that string again
    const doubleEncoded = Buffer.from(gzipped.toString('base64')).toString('base64')
    expect(decodeReleaseSecret(doubleEncoded)).toEqual(payload)
  })

  it('throws on invalid input', () => {
    expect(() => decodeReleaseSecret('not-valid!!!')).toThrow()
  })
})

describe('helmLabelSelector', () => {
  it('selects all helm release secrets without a name', () => {
    expect(helmLabelSelector()).toBe('owner=helm')
  })

  it('narrows to one release by its name label', () => {
    expect(helmLabelSelector('traefik')).toBe('owner=helm,name=traefik')
  })
})

describe('latestRevisionSecrets', () => {
  const secret = (namespace: string, name: string, version?: string) => {
    const labels: Record<string, string> = { owner: 'helm' }
    if (version !== undefined) Object.assign(labels, { name, version })
    return { metadata: { name: `sh.helm.release.v1.${name}.v${version}`, namespace, labels } }
  }

  it('keeps only the highest revision per release and namespace', () => {
    const result = latestRevisionSecrets([
      secret('a', 'web', '2'),
      secret('a', 'web', '10'),
      secret('a', 'web', '9'),
      secret('b', 'web', '1'),
      secret('a', 'db', '3'),
    ])
    expect(result.map((s) => s.metadata.name).sort()).toEqual([
      'sh.helm.release.v1.db.v3',
      'sh.helm.release.v1.web.v1',
      'sh.helm.release.v1.web.v10',
    ])
  })

  it('keeps secrets that lack the name/version labels', () => {
    const unlabelled = secret('a', 'odd')
    expect(latestRevisionSecrets([unlabelled])).toEqual([unlabelled])
  })
})
