import type { ResourceType } from '@shared/ipc'

/** The cluster lists the analysis plugins work on (all namespaces). */
export interface AnalysisInput {
  pods: unknown[]
  services: unknown[]
  ingresses: unknown[]
  configmaps: unknown[]
  secrets: unknown[]
  deployments: unknown[]
  statefulsets: unknown[]
  daemonsets: unknown[]
  replicasets: unknown[]
  serviceaccounts: unknown[]
  persistentvolumeclaims: unknown[]
  persistentvolumes: unknown[]
  nodes: unknown[]
  poddisruptionbudgets: unknown[]
  jobs: unknown[]
  roles: unknown[]
  clusterroles: unknown[]
  cronjobs: unknown[]
  networkpolicies: unknown[]
  rolebindings: unknown[]
  clusterrolebindings: unknown[]
  horizontalpodautoscalers: unknown[]
  resourcequotas: unknown[]
  /** Full TLS secrets (type kubernetes.io/tls), for certificate expiry. */
  tlsSecrets: unknown[]
  events: unknown[]
}

/** One workload list together with its resource type (for finding refs). */
export interface WorkloadList {
  resourceType: Extract<ResourceType, 'deployments' | 'statefulsets' | 'daemonsets' | 'replicasets'>
  items: unknown[]
}
