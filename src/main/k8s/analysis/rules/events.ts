import type { AnalysisFinding, ResourceType } from '@shared/ipc'

import { asObject } from '../helpers'

/** Map of event involvedObject kinds to the app's resource types. */
const KIND_TO_RESOURCE_TYPE: Record<string, ResourceType> = {
  Pod: 'pods',
  Service: 'services',
  Ingress: 'ingresses',
  ConfigMap: 'configmaps',
  Secret: 'secrets',
  Deployment: 'deployments',
  ReplicaSet: 'replicasets',
  DaemonSet: 'daemonsets',
  StatefulSet: 'statefulsets',
  Job: 'jobs',
  CronJob: 'cronjobs',
  PersistentVolumeClaim: 'persistentvolumeclaims',
  PersistentVolume: 'persistentvolumes',
  Node: 'nodes',
  Namespace: 'namespaces',
  ServiceAccount: 'serviceaccounts',
  Role: 'roles',
  RoleBinding: 'rolebindings',
  ClusterRole: 'clusterroles',
  ClusterRoleBinding: 'clusterrolebindings',
  HorizontalPodAutoscaler: 'horizontalpodautoscalers',
  PodDisruptionBudget: 'poddisruptionbudgets',
  NetworkPolicy: 'networkpolicies',
  Endpoints: 'endpoints',
}

/** Warning event reasons beyond the "Failed*" prefix worth reporting. */
const WARNING_EVENT_REASONS = new Set([
  'BackOff',
  'Unhealthy',
  'Evicted',
  'NodeNotReady',
  'InspectFailed',
])

/**
 * Warning events with a failure reason (Failed*, BackOff, Unhealthy, ...).
 * These explain why pods/nodes are stuck. The finding ref points at the
 * involved object when its kind maps to a known resource type.
 */
export function warningEvents(events: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const event of events) {
    const e = asObject(event)
    if (e.type !== 'Warning') continue
    const reason = typeof e.reason === 'string' ? e.reason : ''
    if (!reason.startsWith('Failed') && !WARNING_EVENT_REASONS.has(reason)) continue
    const involved = asObject(e.involvedObject)
    const kind = typeof involved.kind === 'string' ? involved.kind : ''
    const name = typeof involved.name === 'string' ? involved.name : ''
    if (!name) continue
    const namespace = typeof involved.namespace === 'string' ? involved.namespace : undefined
    const message = typeof e.message === 'string' ? e.message.slice(0, 200) : ''
    const resourceType = KIND_TO_RESOURCE_TYPE[kind]
    findings.push({
      namespace,
      name,
      message: `${reason}${message ? `: ${message}` : ''}`,
      ref: resourceType ? { resourceType, namespace, name } : undefined,
    })
  }
  return findings
}
