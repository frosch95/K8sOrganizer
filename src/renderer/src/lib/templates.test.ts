import type { ResourceType } from '@shared/ipc'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { templateFor } from './templates'

const ALL_TYPES: ResourceType[] = [
  'pods',
  'deployments',
  'replicasets',
  'daemonsets',
  'statefulsets',
  'jobs',
  'cronjobs',
  'replicationcontrollers',
  'ingresses',
  'networkpolicies',
  'endpoints',
  'serviceaccounts',
  'persistentvolumes',
  'storageclasses',
  'resourcequotas',
  'limitranges',
  'roles',
  'rolebindings',
  'clusterroles',
  'clusterrolebindings',
  'horizontalpodautoscalers',
  'poddisruptionbudgets',
  'customresourcedefinitions',
  'certificatesigningrequests',
  'services',
  'configmaps',
  'secrets',
  'persistentvolumeclaims',
  'namespaces',
]

describe('templateFor', () => {
  it('returns a parseable YAML document with kind and apiVersion for every creatable type', () => {
    for (const type of ALL_TYPES) {
      const yaml = templateFor(type)
      expect(yaml, `template for ${type}`).not.toBeNull()
      const doc = parse(yaml as string) as { apiVersion: string; kind: string }
      expect(doc.apiVersion).toBeTruthy()
      expect(doc.kind).toBeTruthy()
    }
  })

  it('uses the expected kind per resource type', () => {
    const expectedKind: Partial<Record<ResourceType, string>> = {
      pods: 'Pod',
      deployments: 'Deployment',
      replicasets: 'ReplicaSet',
      daemonsets: 'DaemonSet',
      statefulsets: 'StatefulSet',
      jobs: 'Job',
      cronjobs: 'CronJob',
      replicationcontrollers: 'ReplicationController',
      ingresses: 'Ingress',
      networkpolicies: 'NetworkPolicy',
      endpoints: 'Endpoints',
      serviceaccounts: 'ServiceAccount',
      persistentvolumes: 'PersistentVolume',
      storageclasses: 'StorageClass',
      resourcequotas: 'ResourceQuota',
      limitranges: 'LimitRange',
      roles: 'Role',
      rolebindings: 'RoleBinding',
      clusterroles: 'ClusterRole',
      clusterrolebindings: 'ClusterRoleBinding',
      horizontalpodautoscalers: 'HorizontalPodAutoscaler',
      poddisruptionbudgets: 'PodDisruptionBudget',
      customresourcedefinitions: 'CustomResourceDefinition',
      certificatesigningrequests: 'CertificateSigningRequest',
      services: 'Service',
      configmaps: 'ConfigMap',
      secrets: 'Secret',
      persistentvolumeclaims: 'PersistentVolumeClaim',
      namespaces: 'Namespace',
    }
    for (const type of ALL_TYPES) {
      const doc = parse(templateFor(type) as string) as { kind: string }
      expect(doc.kind).toBe(expectedKind[type])
    }
  })

  it('includes a metadata.name placeholder', () => {
    for (const type of ALL_TYPES) {
      const doc = parse(templateFor(type) as string) as { metadata: { name: string } }
      expect(doc.metadata.name).toBeTruthy()
    }
  })

  it('returns null for nodes (not creatable via apply)', () => {
    expect(templateFor('nodes')).toBeNull()
  })
})
