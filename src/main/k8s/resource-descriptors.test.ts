import { describe, expect, it } from 'vitest'
import {
  kindDescriptor,
  NAMESPACED_RESOURCE_TYPES,
  RESOURCE_TYPE_TO_KIND,
  resourceTypeToPath,
} from './resource-descriptors'

describe('resourceTypeToPath', () => {
  it('builds a core namespaced path with a namespace', () => {
    expect(resourceTypeToPath('pods', 'shop')).toBe('/api/v1/namespaces/shop/pods')
  })

  it('builds a core namespaced path across all namespaces', () => {
    expect(resourceTypeToPath('pods')).toBe('/api/v1/pods')
  })

  it('builds a core cluster-scoped path', () => {
    expect(resourceTypeToPath('nodes')).toBe('/api/v1/nodes')
  })

  it('builds a grouped namespaced path', () => {
    expect(resourceTypeToPath('deployments', 'shop')).toBe(
      '/apis/apps/v1/namespaces/shop/deployments',
    )
    expect(resourceTypeToPath('horizontalpodautoscalers', 'shop')).toBe(
      '/apis/autoscaling/v2/namespaces/shop/horizontalpodautoscalers',
    )
  })

  it('builds a grouped cluster-scoped path', () => {
    expect(resourceTypeToPath('clusterroles')).toBe(
      '/apis/rbac.authorization.k8s.io/v1/clusterroles',
    )
    expect(resourceTypeToPath('storageclasses')).toBe('/apis/storage.k8s.io/v1/storageclasses')
  })
})

describe('NAMESPACED_RESOURCE_TYPES', () => {
  it('contains namespaced types and excludes cluster-scoped ones', () => {
    expect(NAMESPACED_RESOURCE_TYPES).toContain('pods')
    expect(NAMESPACED_RESOURCE_TYPES).toContain('deployments')
    expect(NAMESPACED_RESOURCE_TYPES).not.toContain('namespaces')
    expect(NAMESPACED_RESOURCE_TYPES).not.toContain('nodes')
    expect(NAMESPACED_RESOURCE_TYPES).not.toContain('persistentvolumes')
    expect(NAMESPACED_RESOURCE_TYPES).not.toContain('clusterroles')
  })
})

describe('RESOURCE_TYPE_TO_KIND', () => {
  it('maps resource types to their uppercase kinds', () => {
    expect(RESOURCE_TYPE_TO_KIND.pods).toBe('Pod')
    expect(RESOURCE_TYPE_TO_KIND.cronjobs).toBe('CronJob')
    expect(RESOURCE_TYPE_TO_KIND.customresourcedefinitions).toBe('CustomResourceDefinition')
  })
})

describe('kindDescriptor', () => {
  it('finds a descriptor by lowercase kind', () => {
    expect(kindDescriptor('pod')).toMatchObject({
      group: '',
      version: 'v1',
      plural: 'pods',
      kind: 'Pod',
      namespaced: true,
    })
    expect(kindDescriptor('deployment')).toMatchObject({
      group: 'apps',
      version: 'v1',
      plural: 'deployments',
      kind: 'Deployment',
    })
  })

  it('returns undefined for unknown kinds', () => {
    expect(kindDescriptor('notakind')).toBeUndefined()
  })
})
