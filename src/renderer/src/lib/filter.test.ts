import { describe, expect, it } from 'vitest'
import { filterByNameAndNamespace, filterResources } from './filter'

const items = [
  { metadata: { name: 'nginx-deployment-abc', namespace: 'default' } },
  { metadata: { name: 'web-frontend-1', namespace: 'web' } },
  { metadata: { name: 'postgres', namespace: 'default' } },
  { metadata: { name: 'node-1' } },
]

describe('filterResources', () => {
  it('returns all items when no filter is set', () => {
    expect(filterResources(items, '', [])).toHaveLength(4)
  })

  it('filters by name substring, case-insensitive', () => {
    const result = filterResources(items, 'NGINX', [])
    expect(result.map((i) => i.metadata?.name)).toEqual(['nginx-deployment-abc'])
  })

  it('ignores surrounding whitespace in the search term', () => {
    expect(filterResources(items, '  postgres  ', [])).toHaveLength(1)
    expect(filterResources(items, '   ', [])).toHaveLength(4)
  })

  it('filters by a single namespace', () => {
    const result = filterResources(items, '', ['default'])
    expect(result.map((i) => i.metadata?.name)).toEqual(['nginx-deployment-abc', 'postgres'])
  })

  it('filters by multiple namespaces (multiselect)', () => {
    const result = filterResources(items, '', ['default', 'web'])
    expect(result.map((i) => i.metadata?.name)).toEqual([
      'nginx-deployment-abc',
      'web-frontend-1',
      'postgres',
    ])
  })

  it('combines name and namespace filters', () => {
    const result = filterResources(items, 'postgres', ['web'])
    expect(result).toHaveLength(0)
    expect(filterResources(items, 'web', ['web'])).toHaveLength(1)
  })

  it('matches resources without a namespace only when no namespace filter is set', () => {
    expect(filterResources(items, '', ['default']).some((i) => i.metadata?.name === 'node-1')).toBe(
      false,
    )
  })
})

describe('filterByNameAndNamespace', () => {
  const releases = [
    { name: 'traefik', namespace: 'kube-system' },
    { name: 'keycloak', namespace: 'auth' },
    { name: 'keycloak-db', namespace: 'auth' },
  ]
  const byName = (r: { name: string }) => r.name
  const byNs = (r: { namespace: string }) => r.namespace

  it('filters plain objects by name substring and namespaces', () => {
    expect(filterByNameAndNamespace(releases, 'KEY', [], byName, byNs).map(byName)).toEqual([
      'keycloak',
      'keycloak-db',
    ])
    expect(filterByNameAndNamespace(releases, '', ['kube-system'], byName, byNs)).toEqual([
      releases[0],
    ])
    expect(filterByNameAndNamespace(releases, 'db', ['auth'], byName, byNs).map(byName)).toEqual([
      'keycloak-db',
    ])
  })
})
