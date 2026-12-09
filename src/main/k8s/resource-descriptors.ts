import type { ResourceType } from '@shared/ipc'

/** Static metadata of one built-in resource type. */
export interface ResourceDescriptor {
  /** API group ('' for the core group). */
  group: string
  version: string
  plural: string
  kind: string
  namespaced: boolean
}

const core = (plural: string, kind: string, namespaced: boolean): ResourceDescriptor => ({
  group: '',
  version: 'v1',
  plural,
  kind,
  namespaced,
})

const grouped = (
  group: string,
  version: string,
  plural: string,
  kind: string,
  namespaced: boolean,
): ResourceDescriptor => ({ group, version, plural, kind, namespaced })

/** The single source of truth for built-in resource type metadata. */
export const RESOURCES: Record<ResourceType, ResourceDescriptor> = {
  pods: core('pods', 'Pod', true),
  services: core('services', 'Service', true),
  configmaps: core('configmaps', 'ConfigMap', true),
  secrets: core('secrets', 'Secret', true),
  namespaces: core('namespaces', 'Namespace', false),
  nodes: core('nodes', 'Node', false),
  persistentvolumeclaims: core('persistentvolumeclaims', 'PersistentVolumeClaim', true),
  persistentvolumes: core('persistentvolumes', 'PersistentVolume', false),
  endpoints: core('endpoints', 'Endpoints', true),
  serviceaccounts: core('serviceaccounts', 'ServiceAccount', true),
  resourcequotas: core('resourcequotas', 'ResourceQuota', true),
  limitranges: core('limitranges', 'LimitRange', true),
  replicationcontrollers: core('replicationcontrollers', 'ReplicationController', true),
  deployments: grouped('apps', 'v1', 'deployments', 'Deployment', true),
  replicasets: grouped('apps', 'v1', 'replicasets', 'ReplicaSet', true),
  daemonsets: grouped('apps', 'v1', 'daemonsets', 'DaemonSet', true),
  statefulsets: grouped('apps', 'v1', 'statefulsets', 'StatefulSet', true),
  jobs: grouped('batch', 'v1', 'jobs', 'Job', true),
  cronjobs: grouped('batch', 'v1', 'cronjobs', 'CronJob', true),
  ingresses: grouped('networking.k8s.io', 'v1', 'ingresses', 'Ingress', true),
  networkpolicies: grouped('networking.k8s.io', 'v1', 'networkpolicies', 'NetworkPolicy', true),
  storageclasses: grouped('storage.k8s.io', 'v1', 'storageclasses', 'StorageClass', false),
  roles: grouped('rbac.authorization.k8s.io', 'v1', 'roles', 'Role', true),
  rolebindings: grouped('rbac.authorization.k8s.io', 'v1', 'rolebindings', 'RoleBinding', true),
  clusterroles: grouped('rbac.authorization.k8s.io', 'v1', 'clusterroles', 'ClusterRole', false),
  clusterrolebindings: grouped(
    'rbac.authorization.k8s.io',
    'v1',
    'clusterrolebindings',
    'ClusterRoleBinding',
    false,
  ),
  horizontalpodautoscalers: grouped(
    'autoscaling',
    'v2',
    'horizontalpodautoscalers',
    'HorizontalPodAutoscaler',
    true,
  ),
  poddisruptionbudgets: grouped(
    'policy',
    'v1',
    'poddisruptionbudgets',
    'PodDisruptionBudget',
    true,
  ),
  customresourcedefinitions: grouped(
    'apiextensions.k8s.io',
    'v1',
    'customresourcedefinitions',
    'CustomResourceDefinition',
    false,
  ),
  certificatesigningrequests: grouped(
    'certificates.k8s.io',
    'v1',
    'certificatesigningrequests',
    'CertificateSigningRequest',
    false,
  ),
}

const entries = Object.entries(RESOURCES) as [ResourceType, ResourceDescriptor][]

/** REST collection path of a built-in resource type. */
export function resourceTypeToPath(resourceType: ResourceType, namespace?: string): string {
  const d = RESOURCES[resourceType]
  const base = d.group ? `/apis/${d.group}/${d.version}` : `/api/${d.version}`
  return d.namespaced && namespace
    ? `${base}/namespaces/${namespace}/${d.plural}`
    : `${base}/${d.plural}`
}

/** Built-in resource types that live inside a namespace. */
export const NAMESPACED_RESOURCE_TYPES: ResourceType[] = entries
  .filter(([, d]) => d.namespaced)
  .map(([t]) => t)

/** Uppercase kind of each built-in resource type. */
export const RESOURCE_TYPE_TO_KIND = Object.fromEntries(
  entries.map(([t, d]) => [t, d.kind]),
) as Record<ResourceType, string>

/** Descriptor of a built-in kind (lowercase), if any. */
export function kindDescriptor(kind: string): ResourceDescriptor | undefined {
  return (Object.values(RESOURCES) as ResourceDescriptor[]).find(
    (d) => d.kind.toLowerCase() === kind,
  )
}
