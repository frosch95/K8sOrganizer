import { describe, expect, it } from 'vitest'

import { findApiResource, splitApiVersion } from './discovery'

const resources = [
  { name: 'keycloaks', kind: 'Keycloak', namespaced: true },
  { name: 'keycloaks/status', kind: 'Keycloak', namespaced: true },
  { name: 'keycloakrealmimports', kind: 'KeycloakRealmImport', namespaced: true },
  { name: 'clusterissuers', kind: 'ClusterIssuer', namespaced: false },
]

describe('findApiResource', () => {
  it('finds a resource by kind, ignoring case and subresources', () => {
    expect(findApiResource(resources, { kind: 'keycloak' })).toEqual(resources[0])
    expect(findApiResource(resources, { kind: 'ClusterIssuer' })?.namespaced).toBe(false)
  })

  it('finds a resource by plural name', () => {
    expect(findApiResource(resources, { plural: 'keycloakrealmimports' })?.kind).toBe(
      'KeycloakRealmImport',
    )
    expect(findApiResource(resources, { plural: 'keycloaks/status' })).toBeUndefined()
  })

  it('returns undefined for an unknown kind', () => {
    expect(findApiResource(resources, { kind: 'Realm' })).toBeUndefined()
  })
})

describe('splitApiVersion', () => {
  it('splits group and version, core has no group', () => {
    expect(splitApiVersion('k8s.keycloak.org/v2alpha1')).toEqual({
      group: 'k8s.keycloak.org',
      version: 'v2alpha1',
    })
    expect(splitApiVersion('v1')).toEqual({ group: '', version: 'v1' })
  })
})
