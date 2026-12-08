import { X509Certificate } from 'node:crypto'

import type { AnalysisFinding, ResourceType } from '@shared/ipc'

/**
 * Pure analysis rules. Each rule takes the raw cluster lists (as returned by
 * the API) and returns the findings; no I/O, so every rule is unit-testable.
 */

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

interface Meta {
  name: string
  namespace?: string
  labels: Record<string, string>
  annotations: Record<string, string>
  type?: string
}

const asObject = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {}

const metaOf = (v: unknown): Meta => {
  const o = asObject(v)
  const meta = asObject(o.metadata)
  const labels = asObject(meta.labels)
  const annotations = asObject(meta.annotations)
  const stringLabels: Record<string, string> = {}
  const stringAnnotations: Record<string, string> = {}
  for (const [k, val] of Object.entries(labels)) {
    if (typeof val === 'string') stringLabels[k] = val
  }
  for (const [k, val] of Object.entries(annotations)) {
    if (typeof val === 'string') stringAnnotations[k] = val
  }
  return {
    name: typeof meta.name === 'string' ? meta.name : '',
    namespace: typeof meta.namespace === 'string' ? meta.namespace : undefined,
    labels: stringLabels,
    annotations: stringAnnotations,
    type: typeof o.type === 'string' ? o.type : undefined,
  }
}

const specOf = (v: unknown): Record<string, unknown> => asObject(asObject(v).spec)

/** Whether every selector entry matches the pod's labels (an empty selector matches nothing). */
export function selectorMatches(labels: Record<string, string>, selector: unknown): boolean {
  if (!selector || typeof selector !== 'object' || Array.isArray(selector)) return false
  const entries = Object.entries(selector as Record<string, unknown>)
  if (entries.length === 0) return false
  return entries.every(([k, v]) => typeof v === 'string' && labels[k] === v)
}

const statusOf = (v: unknown): Record<string, unknown> => asObject(asObject(v).status)

const ref = (resourceType: ResourceType, meta: Meta): AnalysisFinding['ref'] => ({
  resourceType,
  namespace: meta.namespace,
  name: meta.name,
})

/** All containers of a pod spec: regular, init and ephemeral. */
export function allContainersOf(pod: unknown): Record<string, unknown>[] {
  const spec = specOf(pod)
  return [
    ...(Array.isArray(spec.containers) ? spec.containers : []),
    ...(Array.isArray(spec.initContainers) ? spec.initContainers : []),
    ...(Array.isArray(spec.ephemeralContainers) ? spec.ephemeralContainers : []),
  ].map(asObject)
}

/** Container statuses of a pod status: regular and init. */
function containerStatusesOf(pod: unknown): Record<string, unknown>[] {
  const status = statusOf(pod)
  return [
    ...(Array.isArray(status.containerStatuses) ? status.containerStatuses : []),
    ...(Array.isArray(status.initContainerStatuses) ? status.initContainerStatuses : []),
  ].map(asObject)
}

/** Container image of every container in the pod spec. */
export function containerImagesOf(pod: unknown): string[] {
  return allContainersOf(pod)
    .map((c) => (typeof c.image === 'string' ? c.image : ''))
    .filter(Boolean)
}

/** Waiting reason of the first container currently waiting, if any. */
function waitingReasonOf(pod: unknown): string | undefined {
  for (const cs of containerStatusesOf(pod)) {
    const waiting = asObject(asObject(cs.state).waiting)
    if (typeof waiting.reason === 'string' && waiting.reason) return waiting.reason
  }
  return undefined
}

/** Waiting reasons that always indicate a broken pod. */
const POD_ERROR_WAITING_REASONS = new Set([
  'CrashLoopBackOff',
  'ImagePullBackOff',
  'ErrImagePull',
  'InvalidImageName',
  'CreateContainerConfigError',
  'CreateContainerError',
  'RunContainerError',
])

/** One workload list together with its resource type (for finding refs). */
export interface WorkloadList {
  resourceType: Extract<ResourceType, 'deployments' | 'statefulsets' | 'daemonsets' | 'replicasets'>
  items: unknown[]
}

/** Pod template of a workload (spec.template). */
function templateOf(workload: unknown): Record<string, unknown> {
  return asObject(specOf(workload).template)
}

/**
 * Workloads whose pod template containers have no liveness and/or readiness
 * probe. One finding per workload, listing container:probe pairs.
 */
export function missingHealthProbes(workloads: WorkloadList[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const { resourceType, items } of workloads) {
    for (const workload of items) {
      const meta = metaOf(workload)
      if (!meta.name || !meta.namespace) continue
      const template = templateOf(workload)
      const templateSpec = asObject(template.spec)
      const containers = Array.isArray(templateSpec.containers)
        ? templateSpec.containers.map(asObject)
        : []
      const missing: string[] = []
      for (const c of containers) {
        const name = typeof c.name === 'string' ? c.name : 'container'
        if (!c.livenessProbe) missing.push(`${name}: liveness`)
        if (!c.readinessProbe) missing.push(`${name}: readiness`)
      }
      if (missing.length > 0) {
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: `No health probes on: ${missing.join(', ')}`,
          ref: ref(resourceType, meta),
        })
      }
    }
  }
  return findings
}

/**
 * PVCs that are not Bound (Pending/Lost) and PVs in Failed phase — classic
 * storage problems that leave pods unschedulable.
 */
export function pvcNotBound(
  persistentvolumeclaims: unknown[],
  persistentvolumes: unknown[],
): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pvc of persistentvolumeclaims) {
    const meta = metaOf(pvc)
    if (!meta.name || !meta.namespace) continue
    const phase = typeof statusOf(pvc).phase === 'string' ? (statusOf(pvc).phase as string) : ''
    if (phase && phase !== 'Bound') {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `PVC phase: ${phase || 'unknown'} (not Bound)`,
        ref: ref('persistentvolumeclaims', meta),
      })
    }
  }
  for (const pv of persistentvolumes) {
    const meta = metaOf(pv)
    if (!meta.name) continue
    const phase = typeof statusOf(pv).phase === 'string' ? (statusOf(pv).phase as string) : ''
    if (phase === 'Failed') {
      findings.push({
        namespace: undefined,
        name: meta.name,
        message: 'PersistentVolume phase: Failed',
        ref: ref('persistentvolumes', meta),
      })
    }
  }
  return findings
}

/** "namespace/claim" keys of every PVC mounted by any pod. */
export function podPvcReferences(pods: unknown[]): Set<string> {
  const used = new Set<string>()
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(pod)
    const volumes = Array.isArray(spec.volumes) ? spec.volumes : []
    for (const v of volumes) {
      const claim = asObject(asObject(v).persistentVolumeClaim)
      if (typeof claim.claimName === 'string' && claim.claimName) {
        used.add(`${meta.namespace}/${claim.claimName}`)
      }
    }
  }
  return used
}

/**
 * PVCs not mounted by any pod (spec.volumes[].persistentVolumeClaim).
 */
export function unusedPvcs(persistentvolumeclaims: unknown[], pods: unknown[]): AnalysisFinding[] {
  const used = podPvcReferences(pods)
  const findings: AnalysisFinding[] = []
  for (const pvc of persistentvolumeclaims) {
    const meta = metaOf(pvc)
    if (!meta.name || !meta.namespace) continue
    if (!used.has(`${meta.namespace}/${meta.name}`)) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'Not mounted by any pod (spec.volumes[].persistentVolumeClaim)',
        ref: ref('persistentvolumeclaims', meta),
      })
    }
  }
  return findings
}

/**
 * Nodes that are NotReady or under resource pressure (MemoryPressure,
 * DiskPressure, PIDPressure) — workloads on them are at risk.
 */
export function nodesNotReady(nodes: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const node of nodes) {
    const meta = metaOf(node)
    if (!meta.name) continue
    const rawConditions = statusOf(node).conditions
    const conditions = Array.isArray(rawConditions) ? rawConditions.map(asObject) : []
    const problems: string[] = []
    for (const c of conditions) {
      const type = typeof c.type === 'string' ? c.type : ''
      const status = typeof c.status === 'string' ? c.status : ''
      if (type === 'Ready' && status !== 'True') problems.push('NotReady')
      if (
        (type === 'MemoryPressure' || type === 'DiskPressure' || type === 'PIDPressure') &&
        status === 'True'
      ) {
        problems.push(type)
      }
    }
    if (problems.length > 0) {
      findings.push({
        name: meta.name,
        message: problems.join(', '),
        ref: ref('nodes', meta),
      })
    }
  }
  return findings
}

/**
 * ServiceAccounts not referenced by any pod in the same namespace. Pods
 * without an explicit serviceAccountName implicitly use "default".
 */
export function unusedServiceAccounts(
  serviceaccounts: unknown[],
  pods: unknown[],
): AnalysisFinding[] {
  const used = new Set<string>()
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(pod)
    const sa =
      typeof spec.serviceAccountName === 'string' && spec.serviceAccountName
        ? spec.serviceAccountName
        : typeof spec.serviceAccount === 'string' && spec.serviceAccount
          ? spec.serviceAccount
          : 'default'
    used.add(`${meta.namespace}/${sa}`)
  }
  const findings: AnalysisFinding[] = []
  for (const sa of serviceaccounts) {
    const meta = metaOf(sa)
    if (!meta.name || !meta.namespace) continue
    if (!used.has(`${meta.namespace}/${meta.name}`)) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'Not used by any pod (spec.serviceAccountName)',
        ref: ref('serviceaccounts', meta),
      })
    }
  }
  return findings
}

/**
 * Services with named targetPorts that do not resolve on every selected pod.
 * Numeric targetPorts are intentionally not checked because container port
 * declarations are optional. Services without matching pods are skipped.
 */
export function serviceTargetPortMismatch(services: unknown[], pods: unknown[]): AnalysisFinding[] {
  const podsByNamespace = new Map<string, { labels: Record<string, string>; pod: unknown }[]>()
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const list = podsByNamespace.get(meta.namespace) ?? []
    list.push({ labels: meta.labels, pod })
    podsByNamespace.set(meta.namespace, list)
  }
  const findings: AnalysisFinding[] = []
  for (const service of services) {
    const meta = metaOf(service)
    if (!meta.name || !meta.namespace || meta.type === 'ExternalName') continue
    const spec = specOf(service)
    const selector = spec.selector
    if (!selector || typeof selector !== 'object' || Object.keys(selector).length === 0) continue
    const candidates = (podsByNamespace.get(meta.namespace) ?? []).filter((p) =>
      selectorMatches(p.labels, selector),
    )
    if (candidates.length === 0) continue
    const namedPortsByPod = candidates.map(({ pod }) => {
      const names = new Set<string>()
      const containers = specOf(pod).containers
      for (const container of Array.isArray(containers) ? containers.map(asObject) : []) {
        const ports = Array.isArray(container.ports) ? container.ports : []
        for (const port of ports) {
          const po = asObject(port)
          if (typeof po.name !== 'string' || !po.name) continue
          const protocol = typeof po.protocol === 'string' ? po.protocol : 'TCP'
          names.add(`${protocol}/${po.name}`)
        }
      }
      return names
    })
    const bad: string[] = []
    const ports = Array.isArray(spec.ports) ? spec.ports : []
    for (const p of ports) {
      const po = asObject(p)
      const target = po.targetPort === undefined ? po.port : po.targetPort
      const protocol = typeof po.protocol === 'string' ? po.protocol : 'TCP'
      if (
        typeof target === 'string' &&
        namedPortsByPod.some((names) => !names.has(`${protocol}/${target}`))
      ) {
        bad.push(`port ${po.port} -> targetPort "${target}" (not resolved by every selected pod)`)
      }
    }
    if (bad.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: bad.join('; '),
        ref: ref('services', meta),
      })
    }
  }
  return findings
}

/**
 * Deployments and StatefulSets with a single replica (explicit or by default)
 * — a single point of failure during rollouts and node drains.
 */
export function singleReplica(
  workloads: Pick<WorkloadList, 'items'> & { resourceType: 'deployments' | 'statefulsets' },
): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const workload of workloads.items) {
    const meta = metaOf(workload)
    if (!meta.name || !meta.namespace) continue
    const replicas = specOf(workload).replicas
    if (replicas === undefined || replicas === 1) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Single replica (${replicas === undefined ? 'default' : replicas}) — no redundancy`,
        ref: ref(workloads.resourceType, meta),
      })
    }
  }
  return findings
}

/**
 * Multi-replica Deployments/StatefulSets without a PodDisruptionBudget whose
 * selector covers their pod template labels — a node drain can kill all
 * replicas at once.
 */
export function missingPdb(
  workloads: (Pick<WorkloadList, 'items'> & { resourceType: 'deployments' | 'statefulsets' })[],
  poddisruptionbudgets: unknown[],
): AnalysisFinding[] {
  const pdbsByNamespace = new Map<string, Record<string, unknown>[]>()
  for (const pdb of poddisruptionbudgets) {
    const meta = metaOf(pdb)
    if (!meta.name || !meta.namespace) continue
    const list = pdbsByNamespace.get(meta.namespace) ?? []
    list.push(asObject(specOf(pdb).selector))
    pdbsByNamespace.set(meta.namespace, list)
  }
  const findings: AnalysisFinding[] = []
  for (const { resourceType, items } of workloads) {
    for (const workload of items) {
      const meta = metaOf(workload)
      if (!meta.name || !meta.namespace) continue
      const replicas = specOf(workload).replicas
      if (typeof replicas !== 'number' || replicas <= 1) continue
      const templateLabels = asObject(asObject(templateOf(workload).metadata).labels)
      const stringLabels: Record<string, string> = {}
      for (const [k, v] of Object.entries(templateLabels)) {
        if (typeof v === 'string') stringLabels[k] = v
      }
      const selectors = pdbsByNamespace.get(meta.namespace) ?? []
      const covered = selectors.some(
        (sel) => Object.keys(sel).length > 0 && labelSelectorCovers(sel, stringLabels),
      )
      if (!covered) {
        const unsupported = [
          ...new Set(selectors.flatMap(unsupportedLabelSelectorOperators)),
        ].sort()
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: `${replicas} replicas but no PodDisruptionBudget covers the pod template labels${
            unsupported.length > 0
              ? ` (unsupported selector operator(s): ${unsupported.join(', ')})`
              : ''
          }`,
          ref: ref(resourceType, meta),
        })
      }
    }
  }
  return findings
}

/** Capabilities that should never be added to a container. */
const DANGEROUS_CAPABILITIES = new Set([
  'ALL',
  'SYS_ADMIN',
  'SYS_PTRACE',
  'SYS_MODULE',
  'NET_ADMIN',
  'NET_RAW',
  'DAC_READ_SEARCH',
  'DAC_OVERRIDE',
  'SETUID',
  'SETGID',
])

/** Seccomp profile types accepted by the Pod Security "restricted" level. */
const RESTRICTED_SECCOMP_TYPES = new Set(['RuntimeDefault', 'Localhost'])

/**
 * Pods with security-relevant spec problems: privileged containers, host
 * network/PID/IPC, runAsNonRoot not enforced, dangerous added capabilities,
 * plus the Pod Security "restricted" requirements of a seccomp profile
 * (RuntimeDefault/Localhost) and dropping all capabilities.
 * One finding per pod, listing the issues.
 */
export function insecurePodSpec(pods: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(pod)
    const issues: string[] = []
    if (spec.hostNetwork === true) issues.push('hostNetwork')
    if (spec.hostPID === true) issues.push('hostPID')
    if (spec.hostIPC === true) issues.push('hostIPC')
    const podSec = asObject(spec.securityContext)
    const podNonRoot = podSec.runAsNonRoot === true
    const containers = allContainersOf(pod)
    let allNonRoot = containers.length > 0
    const podSeccomp = RESTRICTED_SECCOMP_TYPES.has(String(asObject(podSec.seccompProfile).type))
    let allSeccomp = containers.length > 0
    const capsNotDropped: string[] = []
    for (const c of containers) {
      const name = typeof c.name === 'string' ? c.name : 'container'
      const sec = asObject(c.securityContext)
      if (sec.privileged === true) issues.push(`${name}: privileged`)
      if (sec.allowPrivilegeEscalation === true) issues.push(`${name}: allowPrivilegeEscalation`)
      if (sec.runAsNonRoot !== true) allNonRoot = false
      if (!RESTRICTED_SECCOMP_TYPES.has(String(asObject(sec.seccompProfile).type))) {
        allSeccomp = false
      }
      const drop = asObject(sec.capabilities).drop
      if (!Array.isArray(drop) || !drop.includes('ALL')) capsNotDropped.push(name)
      const caps = asObject(asObject(sec.capabilities).add)
      const added = Array.isArray(caps) ? caps : []
      const dangerous = added.filter(
        (cap) => typeof cap === 'string' && DANGEROUS_CAPABILITIES.has(cap),
      )
      if (dangerous.length > 0) issues.push(`${name}: capabilities ${dangerous.join(',')}`)
    }
    if (!podNonRoot && !allNonRoot) issues.push('runAsNonRoot not enforced')
    if (!podSeccomp && !allSeccomp) issues.push('no seccompProfile (RuntimeDefault)')
    if (capsNotDropped.length > 0) {
      issues.push(`capabilities not dropped (drop: [ALL]): ${capsNotDropped.join(', ')}`)
    }
    if (issues.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: issues.join('; '),
        ref: ref('pods', meta),
      })
    }
  }
  return findings
}

/** Certificates expiring within this window (or already expired) are flagged. */
const TLS_EXPIRY_WARNING_MS = 30 * 24 * 60 * 60 * 1000

/**
 * TLS secrets (kubernetes.io/tls) whose certificate is expired or expires
 * within the warning window. Parses data['tls.crt'] via node:crypto.
 */
export function tlsCertsExpiring(tlsSecrets: unknown[], now = Date.now()): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const secret of tlsSecrets) {
    const meta = metaOf(secret)
    if (!meta.name || !meta.namespace) continue
    const data = asObject(asObject(secret).data)
    const crt = typeof data['tls.crt'] === 'string' ? data['tls.crt'] : undefined
    if (!crt) continue
    let validTo: Date | null = null
    try {
      const pem = Buffer.from(crt, 'base64').toString('utf8')
      validTo = new X509Certificate(pem).validToDate
    } catch {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'tls.crt could not be parsed as a certificate',
        ref: ref('secrets', meta),
      })
      continue
    }
    if (Number.isNaN(validTo.getTime())) continue
    const msLeft = validTo.getTime() - now
    if (msLeft <= TLS_EXPIRY_WARNING_MS) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message:
          msLeft <= 0
            ? `Certificate expired on ${validTo.toISOString().slice(0, 10)}`
            : `Certificate expires on ${validTo.toISOString().slice(0, 10)} (in ${Math.ceil(msLeft / 86_400_000)}d)`,
        ref: ref('secrets', meta),
      })
    }
  }
  return findings
}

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

/**
 * Roles/ClusterRoles with wildcard rules (apiGroups, resources or verbs
 * containing '*') — over-privileged RBAC.
 */
export function rbacWildcard(
  roles: { resourceType: 'roles' | 'clusterroles'; items: unknown[] }[],
): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const { resourceType, items } of roles) {
    for (const role of items) {
      const meta = metaOf(role)
      if (!meta.name) continue
      const rawRules = asObject(role).rules
      const rules = Array.isArray(rawRules) ? rawRules : []
      const wildcards: string[] = []
      for (const rule of rules) {
        const r = asObject(rule)
        for (const field of ['apiGroups', 'resources', 'verbs'] as const) {
          const values = Array.isArray(r[field]) ? r[field] : []
          if (values.includes('*')) wildcards.push(field)
        }
      }
      if (wildcards.length > 0) {
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: `Wildcard in rule fields: ${[...new Set(wildcards)].join(', ')}`,
          ref: ref(resourceType, meta),
        })
      }
    }
  }
  return findings
}

/**
 * Ingresses without any spec.tls entry — their routes are served over plain
 * HTTP without a certificate.
 */
export function ingressWithoutTls(ingresses: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const ingress of ingresses) {
    const meta = metaOf(ingress)
    if (!meta.name || !meta.namespace) continue
    const tls = specOf(ingress).tls
    if (!Array.isArray(tls) || tls.length === 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'No spec.tls — routes are exposed without TLS certificate',
        ref: ref('ingresses', meta),
      })
    }
  }
  return findings
}

/**
 * Jobs without spec.ttlSecondsAfterFinished — finished job objects and their
 * pods accumulate in the cluster forever (kube-linter: job-ttl-seconds-after-finished).
 */
export function jobsWithoutTtl(jobs: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const job of jobs) {
    const meta = metaOf(job)
    if (!meta.name || !meta.namespace) continue
    if (specOf(job).ttlSecondsAfterFinished === undefined) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'No ttlSecondsAfterFinished — finished job objects accumulate',
        ref: ref('jobs', meta),
      })
    }
  }
  return findings
}

/**
 * Whether a label set satisfies all parts of a Kubernetes LabelSelector.
 */
export function labelSelectorCovers(selector: unknown, labels: Record<string, string>): boolean {
  const sel = asObject(selector)
  const matchLabels = asObject(sel.matchLabels)
  for (const [k, v] of Object.entries(matchLabels)) {
    if (typeof v === 'string' && labels[k] !== v) return false
  }
  const exprs = Array.isArray(sel.matchExpressions) ? sel.matchExpressions : []
  for (const e of exprs) {
    const expr = asObject(e)
    const key = typeof expr.key === 'string' ? expr.key : ''
    const op = typeof expr.operator === 'string' ? expr.operator : ''
    const values = Array.isArray(expr.values)
      ? expr.values.filter((v) => typeof v === 'string')
      : []
    const exists = Object.hasOwn(labels, key)
    switch (op) {
      case 'In':
        if (!exists || !values.includes(labels[key])) return false
        break
      case 'NotIn':
        if (exists && values.includes(labels[key])) return false
        break
      case 'Exists':
        if (!exists) return false
        break
      case 'DoesNotExist':
        if (exists) return false
        break
      default:
        return false
    }
  }
  return true
}

/** Invalid operators are reported in findings instead of being silently ignored. */
function unsupportedLabelSelectorOperators(selector: unknown): string[] {
  const expressions = asObject(selector).matchExpressions
  if (!Array.isArray(expressions)) return []
  const supported = new Set(['In', 'NotIn', 'Exists', 'DoesNotExist'])
  return expressions
    .map((expression) => asObject(expression).operator)
    .filter(
      (operator): operator is string => typeof operator === 'string' && !supported.has(operator),
    )
}

/**
 * Workloads whose spec.selector does not match the labels of their own pod
 * template — such a workload can never roll out its pods (kube-linter:
 * mismatching-selector).
 */
export function selectorMismatch(workloads: WorkloadList[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const { resourceType, items } of workloads) {
    for (const workload of items) {
      const meta = metaOf(workload)
      if (!meta.name || !meta.namespace) continue
      const spec = specOf(workload)
      const selector = spec.selector
      if (!selector || typeof selector !== 'object' || Array.isArray(selector)) continue
      const templateMeta = asObject(templateOf(workload).metadata)
      const templateLabels = asObject(templateMeta.labels)
      const stringLabels: Record<string, string> = {}
      for (const [k, v] of Object.entries(templateLabels)) {
        if (typeof v === 'string') stringLabels[k] = v
      }
      if (!labelSelectorCovers(selector, stringLabels)) {
        const unsupported = [...new Set(unsupportedLabelSelectorOperators(selector))].sort()
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: `Selector ${JSON.stringify(selector)} does not match template labels ${JSON.stringify(stringLabels)}${
            unsupported.length > 0
              ? ` (unsupported selector operator(s): ${unsupported.join(', ')})`
              : ''
          }`,
          ref: ref(resourceType, meta),
        })
      }
    }
  }
  return findings
}

/**
 * Pods using an unpinned image: no tag at all (implicitly latest) or the
 * mutable `latest` tag. One finding per pod, listing the images.
 */
export function latestImageTag(pods: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const unpinned = containerImagesOf(pod).filter((image) => {
      const lastSegment = image.split('/').pop() ?? image
      const tag = lastSegment.includes(':') ? lastSegment.split(':')[1] : undefined
      return tag === undefined || tag === 'latest'
    })
    if (unpinned.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Unpinned image (no tag or latest): ${unpinned.join(', ')}`,
        ref: ref('pods', meta),
      })
    }
  }
  return findings
}

/**
 * Pods whose containers miss resource requests or limits (noisy-neighbor and
 * scheduling risk). One finding per pod, listing the missing fields.
 */
export function missingResourceLimits(pods: unknown[]): AnalysisFinding[] {
  const fields = [
    ['requests', 'cpu'],
    ['requests', 'memory'],
    ['limits', 'cpu'],
    ['limits', 'memory'],
  ] as const
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const missing: string[] = []
    for (const c of allContainersOf(pod)) {
      const name = typeof c.name === 'string' ? c.name : 'container'
      const resources = asObject(c.resources)
      for (const [group, field] of fields) {
        const g = asObject(resources[group])
        if (!g[field]) missing.push(`${name}: ${group}.${field}`)
      }
    }
    if (missing.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Missing resource settings: ${missing.join(', ')}`,
        ref: ref('pods', meta),
      })
    }
  }
  return findings
}

/** Restart count from which a container is considered unstable. */
const RESTART_COUNT_THRESHOLD = 5

/**
 * Pods whose containers restart frequently (>= threshold) or were last
 * terminated by OOMKilled — usually a too-tight memory limit.
 */
export function frequentRestarts(pods: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    for (const cs of containerStatusesOf(pod)) {
      const name = typeof cs.name === 'string' ? cs.name : 'container'
      const restartCount = typeof cs.restartCount === 'number' ? cs.restartCount : 0
      const terminated = asObject(asObject(cs.lastState).terminated)
      const termReason = typeof terminated.reason === 'string' ? terminated.reason : ''
      if (termReason === 'OOMKilled') {
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: `Container "${name}" was OOMKilled (memory limit too low?)`,
          ref: ref('pods', meta),
        })
        break
      }
      if (restartCount >= RESTART_COUNT_THRESHOLD) {
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: `Container "${name}" restarted ${restartCount} times`,
          ref: ref('pods', meta),
        })
        break
      }
    }
  }
  return findings
}

/** Pending pods younger than this are considered to be starting normally. */
const PENDING_GRACE_MS = 5 * 60 * 1000

/**
 * Pods in a broken state: phase Failed, a container stuck in a known error
 * waiting reason (CrashLoopBackOff, ImagePullBackOff, ...), or Pending while
 * unschedulable or for longer than five minutes. Pods that just started and
 * are still pending (e.g. during a rollout) are not flagged.
 */
export function podsInErrorState(pods: unknown[], now = Date.now()): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const status = statusOf(pod)
    const phase = typeof status.phase === 'string' ? status.phase : ''
    const waiting = waitingReasonOf(pod)
    if (phase === 'Failed') {
      const reason = typeof status.reason === 'string' ? status.reason : ''
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Pod phase Failed${reason ? ` (${reason})` : ''}`,
        ref: ref('pods', meta),
      })
    } else if (phase === 'Pending') {
      const scheduled = conditionOf(pod, 'PodScheduled')
      const unschedulable = scheduled?.status === 'False' && scheduled.reason === 'Unschedulable'
      const created = timeMs(asObject(asObject(pod).metadata).creationTimestamp)
      const stale = created === undefined || now - created >= PENDING_GRACE_MS
      const broken = waiting !== undefined && POD_ERROR_WAITING_REASONS.has(waiting)
      if (!unschedulable && !stale && !broken) continue
      const reason = unschedulable ? 'Unschedulable' : waiting
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: reason ? `Pending (${reason})` : 'Pending',
        ref: ref('pods', meta),
      })
    } else if (waiting && POD_ERROR_WAITING_REASONS.has(waiting)) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Container waiting: ${waiting}`,
        ref: ref('pods', meta),
      })
    }
  }
  return findings
}

/**
 * Services whose selector matches no pod in the same namespace, or whose
 * matching pods are all not ready (the Service has no ready endpoints).
 * Services without a selector (manual Endpoints, ExternalName) are not flagged.
 */
export function servicesWithoutPods(services: unknown[], pods: unknown[]): AnalysisFinding[] {
  const podsByNamespace = new Map<string, { labels: Record<string, string>; ready: boolean }[]>()
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const list = podsByNamespace.get(meta.namespace) ?? []
    list.push({ labels: meta.labels, ready: conditionOf(pod, 'Ready')?.status === 'True' })
    podsByNamespace.set(meta.namespace, list)
  }
  const findings: AnalysisFinding[] = []
  for (const service of services) {
    const meta = metaOf(service)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(service)
    if (meta.type === 'ExternalName') continue
    const selector = spec.selector
    if (!selector || typeof selector !== 'object' || Object.keys(selector).length === 0) continue
    const matching = (podsByNamespace.get(meta.namespace) ?? []).filter((p) =>
      selectorMatches(p.labels, selector),
    )
    let message: string | undefined
    if (matching.length === 0) {
      message = `Selector matches no pod: ${Object.entries(selector as Record<string, string>)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ')}`
    } else if (!matching.some((p) => p.ready)) {
      message = `Selector matches ${matching.length} ${matching.length === 1 ? 'pod' : 'pods'}, none ready — no ready endpoints`
    }
    if (message) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message,
        ref: ref('services', meta),
      })
    }
  }
  return findings
}

/**
 * Ingress backends (rules and defaultBackend) that reference a service which
 * does not exist in the ingress' namespace.
 */
export function ingressesWithoutService(
  ingresses: unknown[],
  services: unknown[],
): AnalysisFinding[] {
  const serviceNames = new Map<string, Set<string>>()
  for (const service of services) {
    const meta = metaOf(service)
    if (!meta.name || !meta.namespace) continue
    const set = serviceNames.get(meta.namespace) ?? new Set<string>()
    set.add(meta.name)
    serviceNames.set(meta.namespace, set)
  }
  const missing = (namespace: string, name: string): string | null =>
    serviceNames.get(namespace)?.has(name) ? null : name

  const findings: AnalysisFinding[] = []
  for (const ingress of ingresses) {
    const meta = metaOf(ingress)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(ingress)
    const missingServices = new Set<string>()

    const backend = asObject(spec.defaultBackend)
    const defaultSvc = asObject(backend.service)
    if (typeof defaultSvc.name === 'string') {
      const m = missing(meta.namespace, defaultSvc.name)
      if (m) missingServices.add(m)
    }

    const rules = Array.isArray(spec.rules) ? spec.rules : []
    for (const rule of rules) {
      const http = asObject(asObject(rule).http)
      const paths = Array.isArray(http.paths) ? http.paths : []
      for (const p of paths) {
        const svc = asObject(asObject(asObject(p).backend).service)
        if (typeof svc.name === 'string') {
          const m = missing(meta.namespace, svc.name)
          if (m) missingServices.add(m)
        }
      }
    }

    if (missingServices.size > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Backend service(s) not found in namespace ${meta.namespace}: ${[...missingServices].sort().join(', ')}`,
        ref: ref('ingresses', meta),
      })
    }
  }
  return findings
}

const CONFIGMAP_AUTO_INJECTED = 'kube-root-ca.crt'

/** "namespace/name" keys of every ConfigMap/Secret referenced by any pod. */
export function podConfigReferences(pods: unknown[]): {
  configMaps: Set<string>
  secrets: Set<string>
} {
  const configMaps = new Set<string>()
  const secrets = new Set<string>()
  const addRefs = (namespace: string | undefined, volume: Record<string, unknown>) => {
    const cm = asObject(volume.configMap)
    if (typeof cm.name === 'string' && namespace) configMaps.add(`${namespace}/${cm.name}`)
    const sec = asObject(volume.secret)
    if (typeof sec.secretName === 'string' && namespace)
      secrets.add(`${namespace}/${sec.secretName}`)
    const projected = asObject(volume.projected)
    const sources = Array.isArray(projected.sources) ? projected.sources : []
    for (const source of sources) {
      const s = asObject(source)
      const pcm = asObject(s.configMap)
      if (typeof pcm.name === 'string' && namespace) configMaps.add(`${namespace}/${pcm.name}`)
      const psec = asObject(s.secret)
      if (typeof psec.name === 'string' && namespace) secrets.add(`${namespace}/${psec.name}`)
    }
  }
  const addContainerRefs = (namespace: string | undefined, container: Record<string, unknown>) => {
    const envFrom = Array.isArray(container.envFrom) ? container.envFrom : []
    for (const e of envFrom) {
      const eo = asObject(e)
      const cmRef = asObject(eo.configMapRef)
      if (typeof cmRef.name === 'string' && namespace) configMaps.add(`${namespace}/${cmRef.name}`)
      const secRef = asObject(eo.secretRef)
      if (typeof secRef.name === 'string' && namespace) secrets.add(`${namespace}/${secRef.name}`)
    }
    const env = Array.isArray(container.env) ? container.env : []
    for (const e of env) {
      const valueFrom = asObject(asObject(e).valueFrom)
      const cmKey = asObject(valueFrom.configMapKeyRef)
      if (typeof cmKey.name === 'string' && namespace) configMaps.add(`${namespace}/${cmKey.name}`)
      const secKey = asObject(valueFrom.secretKeyRef)
      if (typeof secKey.name === 'string' && namespace) secrets.add(`${namespace}/${secKey.name}`)
    }
  }
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(pod)
    const imagePullSecrets = Array.isArray(spec.imagePullSecrets) ? spec.imagePullSecrets : []
    for (const imagePullSecret of imagePullSecrets) {
      const name = asObject(imagePullSecret).name
      if (typeof name === 'string') secrets.add(`${meta.namespace}/${name}`)
    }
    const volumes = Array.isArray(spec.volumes) ? spec.volumes : []
    for (const v of volumes) addRefs(meta.namespace, asObject(v))
    const containers = [
      ...(Array.isArray(spec.containers) ? spec.containers : []),
      ...(Array.isArray(spec.initContainers) ? spec.initContainers : []),
      ...(Array.isArray(spec.ephemeralContainers) ? spec.ephemeralContainers : []),
    ]
    for (const c of containers) addContainerRefs(meta.namespace, asObject(c))
  }
  return { configMaps, secrets }
}

/**
 * ConfigMaps not referenced by any pod (volumes, envFrom, env valueFrom).
 * The automatically injected kube-root-ca.crt is never flagged.
 */
export function unusedConfigMaps(configmaps: unknown[], pods: unknown[]): AnalysisFinding[] {
  const used = podConfigReferences(pods).configMaps
  const findings: AnalysisFinding[] = []
  for (const cm of configmaps) {
    const meta = metaOf(cm)
    if (!meta.name || !meta.namespace) continue
    if (meta.name === CONFIGMAP_AUTO_INJECTED) continue
    if (!used.has(`${meta.namespace}/${meta.name}`)) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'Not referenced by any pod (volume, envFrom or env valueFrom)',
        ref: ref('configmaps', meta),
      })
    }
  }
  return findings
}

/**
 * Secrets not referenced by any pod. Service-account tokens and Helm release
 * secrets are managed by the cluster/Helm, not by pods, and are skipped.
 */
export function unusedSecrets(
  secrets: unknown[],
  pods: unknown[],
  serviceaccounts: unknown[] = [],
  ingresses: unknown[] = [],
): AnalysisFinding[] {
  const used = podConfigReferences(pods).secrets
  for (const serviceaccount of serviceaccounts) {
    const meta = metaOf(serviceaccount)
    if (!meta.name || !meta.namespace) continue
    const addReferences = (value: unknown) => {
      if (!Array.isArray(value)) return
      for (const item of value) {
        const name = asObject(item).name
        if (typeof name === 'string') used.add(`${meta.namespace}/${name}`)
      }
    }
    addReferences(asObject(serviceaccount).secrets)
    addReferences(asObject(serviceaccount).imagePullSecrets)
  }
  for (const ingress of ingresses) {
    const meta = metaOf(ingress)
    if (!meta.namespace) continue
    const tlsEntries = specOf(ingress).tls
    if (!Array.isArray(tlsEntries)) continue
    for (const entry of tlsEntries) {
      const secretName = asObject(entry).secretName
      if (typeof secretName === 'string') used.add(`${meta.namespace}/${secretName}`)
    }
  }
  const findings: AnalysisFinding[] = []
  for (const secret of secrets) {
    const meta = metaOf(secret)
    if (!meta.name || !meta.namespace) continue
    if (meta.type === 'kubernetes.io/service-account-token') continue
    if (meta.annotations['kubernetes.io/service-account.name']) continue
    if (meta.labels.owner === 'helm') continue
    if (!used.has(`${meta.namespace}/${meta.name}`)) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message:
          'Not referenced by a pod, ServiceAccount, or Ingress (including image pull references)',
        ref: ref('secrets', meta),
      })
    }
  }
  return findings
}

/** Status conditions of an object as plain records. */
function conditionsOf(v: unknown): Record<string, unknown>[] {
  const raw = statusOf(v).conditions
  return Array.isArray(raw) ? raw.map(asObject) : []
}

/** The condition of the given type, if present. */
function conditionOf(v: unknown, type: string): Record<string, unknown> | undefined {
  return conditionsOf(v).find((c) => c.type === type)
}

const numberOr = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback

/**
 * Deployments, StatefulSets and DaemonSets that are not fully available:
 * fewer ready pods than desired, or a Deployment whose rollout exceeded its
 * progress deadline. Workloads scaled to zero are skipped.
 */
export function unhealthyRollouts(
  workloads: (Pick<WorkloadList, 'items'> & {
    resourceType: 'deployments' | 'statefulsets' | 'daemonsets'
  })[],
): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const { resourceType, items } of workloads) {
    for (const workload of items) {
      const meta = metaOf(workload)
      if (!meta.name || !meta.namespace) continue
      const status = statusOf(workload)
      const problems: string[] = []
      if (resourceType === 'daemonsets') {
        const desired = numberOr(status.desiredNumberScheduled, 0)
        const ready = numberOr(status.numberReady, 0)
        if (desired > 0 && ready < desired) problems.push(`${ready}/${desired} pods ready`)
        const misscheduled = numberOr(status.numberMisscheduled, 0)
        if (misscheduled > 0) problems.push(`${misscheduled} pods misscheduled`)
      } else {
        const desired = numberOr(specOf(workload).replicas, 1)
        const ready = numberOr(status.readyReplicas, 0)
        if (desired > 0 && ready < desired) problems.push(`${ready}/${desired} replicas ready`)
      }
      if (resourceType === 'deployments') {
        const progressing = conditionOf(workload, 'Progressing')
        if (progressing?.status === 'False' && progressing.reason === 'ProgressDeadlineExceeded') {
          problems.push('rollout exceeded its progress deadline')
        }
      }
      if (problems.length > 0) {
        findings.push({
          namespace: meta.namespace,
          name: meta.name,
          message: problems.join(', '),
          ref: ref(resourceType, meta),
        })
      }
    }
  }
  return findings
}

/**
 * Epoch milliseconds of an API timestamp. The typed client returns Date
 * objects, persisted/raw objects carry ISO strings; both are accepted.
 */
function timeMs(v: unknown): number | undefined {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v.getTime()
  if (typeof v === 'string' && v) {
    const ms = Date.parse(v)
    return Number.isNaN(ms) ? undefined : ms
  }
  return undefined
}

/**
 * Jobs that failed (Failed condition, e.g. BackoffLimitExceeded) and CronJobs
 * that are suspended or whose last scheduled run did not succeed.
 */
export function failedJobs(jobs: unknown[], cronjobs: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const job of jobs) {
    const meta = metaOf(job)
    if (!meta.name || !meta.namespace) continue
    const failed = conditionOf(job, 'Failed')
    if (failed?.status !== 'True') continue
    const reason = typeof failed.reason === 'string' && failed.reason ? failed.reason : ''
    findings.push({
      namespace: meta.namespace,
      name: meta.name,
      message: `Job failed${reason ? ` (${reason})` : ''}`,
      ref: ref('jobs', meta),
    })
  }
  for (const cronjob of cronjobs) {
    const meta = metaOf(cronjob)
    if (!meta.name || !meta.namespace) continue
    const status = statusOf(cronjob)
    const problems: string[] = []
    if (specOf(cronjob).suspend === true) problems.push('Suspended')
    const lastSchedule = timeMs(status.lastScheduleTime)
    const lastSuccess = timeMs(status.lastSuccessfulTime)
    const active = Array.isArray(status.active) && status.active.length > 0
    // The latest run is finished but did not succeed after it was scheduled.
    if (lastSchedule !== undefined && !active && (lastSuccess ?? 0) < lastSchedule) {
      problems.push(
        lastSuccess === undefined
          ? 'No successful run yet'
          : `Last run failed; last success ${new Date(lastSuccess).toISOString()}`,
      )
    }
    if (problems.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: problems.join(', '),
        ref: ref('cronjobs', meta),
      })
    }
  }
  return findings
}

/** Control-plane namespaces that are managed by the cluster itself. */
const SYSTEM_NAMESPACES = new Set(['kube-system', 'kube-public', 'kube-node-lease'])

/** Pods that are still running or about to run (not Succeeded/Failed). */
function isActivePod(pod: unknown): boolean {
  const phase = statusOf(pod).phase
  return phase !== 'Succeeded' && phase !== 'Failed'
}

/** Whether a NetworkPolicy restricts ingress (policyTypes defaults to Ingress). */
function restrictsIngress(policy: unknown): boolean {
  const types = specOf(policy).policyTypes
  return !Array.isArray(types) || types.length === 0 || types.includes('Ingress')
}

/**
 * Namespaces (outside the control plane) whose pods accept traffic from
 * anywhere: no NetworkPolicy at all, or pods not selected by any ingress
 * policy. Host-network pods are skipped; NetworkPolicies don't apply to them.
 */
export function namespacesWithoutNetworkPolicy(
  pods: unknown[],
  networkpolicies: unknown[],
): AnalysisFinding[] {
  const podsByNamespace = new Map<string, Record<string, string>[]>()
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace || SYSTEM_NAMESPACES.has(meta.namespace)) continue
    if (!isActivePod(pod) || specOf(pod).hostNetwork === true) continue
    const list = podsByNamespace.get(meta.namespace) ?? []
    list.push(meta.labels)
    podsByNamespace.set(meta.namespace, list)
  }
  const policiesByNamespace = new Map<string, unknown[]>()
  for (const policy of networkpolicies) {
    const meta = metaOf(policy)
    if (!meta.namespace) continue
    const list = policiesByNamespace.get(meta.namespace) ?? []
    list.push(policy)
    policiesByNamespace.set(meta.namespace, list)
  }
  const findings: AnalysisFinding[] = []
  for (const [namespace, podLabels] of [...podsByNamespace].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const policies = policiesByNamespace.get(namespace) ?? []
    let message: string | undefined
    if (policies.length === 0) {
      const n = podLabels.length
      message = `No NetworkPolicy — ${n} ${n === 1 ? 'pod accepts' : 'pods accept'} traffic from anywhere`
    } else {
      const selectors = policies.filter(restrictsIngress).map((p) => specOf(p).podSelector)
      const uncovered = podLabels.filter(
        (labels) => !selectors.some((sel) => labelSelectorCovers(sel, labels)),
      ).length
      if (uncovered > 0) {
        message = `${uncovered} of ${podLabels.length} pods not selected by any ingress NetworkPolicy`
      }
    }
    if (message) {
      findings.push({
        name: namespace,
        message,
        ref: { resourceType: 'namespaces', name: namespace },
      })
    }
  }
  return findings
}

/** Whether a Role/ClusterRole grants every verb on every resource. */
function grantsEverything(role: unknown): boolean {
  const rules = asObject(role).rules
  return (
    Array.isArray(rules) &&
    rules.some((rule) => {
      const r = asObject(rule)
      const verbs = Array.isArray(r.verbs) ? r.verbs : []
      const resources = Array.isArray(r.resources) ? r.resources : []
      return verbs.includes('*') && resources.includes('*')
    })
  )
}

/**
 * RoleBindings/ClusterRoleBindings that grant full admin rights (cluster-admin
 * or a role with '*' verbs on '*' resources) to subjects outside the system
 * (not system:*, not kube-system ServiceAccounts), or that reference a role or
 * ServiceAccount that does not exist. Built-in system bindings are skipped.
 */
export function riskyRbacBindings(input: {
  rolebindings: unknown[]
  clusterrolebindings: unknown[]
  roles: unknown[]
  clusterroles: unknown[]
  serviceaccounts: unknown[]
}): AnalysisFinding[] {
  const clusterRoles = new Map<string, unknown>()
  for (const r of input.clusterroles) clusterRoles.set(metaOf(r).name, r)
  const roles = new Map<string, unknown>()
  for (const r of input.roles) roles.set(`${metaOf(r).namespace}/${metaOf(r).name}`, r)
  const serviceAccounts = new Set(
    input.serviceaccounts.map((sa) => `${metaOf(sa).namespace}/${metaOf(sa).name}`),
  )
  const findings: AnalysisFinding[] = []
  const bindings = [
    ...input.clusterrolebindings.map((b) => ({ resourceType: 'clusterrolebindings' as const, b })),
    ...input.rolebindings.map((b) => ({ resourceType: 'rolebindings' as const, b })),
  ]
  for (const { resourceType, b } of bindings) {
    const meta = metaOf(b)
    if (!meta.name || meta.name.startsWith('system:')) continue
    if (meta.labels['kubernetes.io/bootstrapping'] === 'rbac-defaults') continue
    const roleRef = asObject(asObject(b).roleRef)
    const roleKind = typeof roleRef.kind === 'string' ? roleRef.kind : ''
    const roleName = typeof roleRef.name === 'string' ? roleRef.name : ''
    const role =
      roleKind === 'Role' ? roles.get(`${meta.namespace}/${roleName}`) : clusterRoles.get(roleName)
    const problems: string[] = []
    if (role === undefined) problems.push(`references missing ${roleKind || 'role'} "${roleName}"`)

    const rawSubjects = asObject(b).subjects
    const subjects = Array.isArray(rawSubjects) ? rawSubjects.map(asObject) : []
    const external: string[] = []
    for (const s of subjects) {
      const kind = typeof s.kind === 'string' ? s.kind : ''
      const name = typeof s.name === 'string' ? s.name : ''
      if (kind === 'ServiceAccount') {
        const ns = typeof s.namespace === 'string' && s.namespace ? s.namespace : meta.namespace
        if (!serviceAccounts.has(`${ns}/${name}`)) {
          problems.push(`subject ServiceAccount ${ns}/${name} does not exist`)
        }
        if (ns !== 'kube-system') external.push(`ServiceAccount ${ns}/${name}`)
      } else if (!name.startsWith('system:')) {
        external.push(`${kind} ${name}`)
      }
    }
    const admin = roleName === 'cluster-admin' || (role !== undefined && grantsEverything(role))
    if (admin && external.length > 0) {
      problems.unshift(`grants full admin (${roleName}) to ${external.join(', ')}`)
    }
    if (problems.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: problems.join('; '),
        ref: ref(resourceType, meta),
      })
    }
  }
  return findings
}

/**
 * Services of type LoadBalancer that have no external IP or hostname yet —
 * the cloud/load-balancer controller did not (or cannot) provision them.
 */
export function loadBalancersWithoutAddress(services: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const service of services) {
    const meta = metaOf(service)
    if (!meta.name || !meta.namespace) continue
    if (specOf(service).type !== 'LoadBalancer') continue
    const ingress = asObject(statusOf(service).loadBalancer).ingress
    const entries = Array.isArray(ingress) ? ingress.map(asObject) : []
    if (!entries.some((e) => e.ip || e.hostname)) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: 'No external IP or hostname assigned (load balancer pending)',
        ref: ref('services', meta),
      })
    }
  }
  return findings
}

const HPA_TARGET_KINDS: Record<string, 'deployments' | 'statefulsets' | 'replicasets'> = {
  Deployment: 'deployments',
  StatefulSet: 'statefulsets',
  ReplicaSet: 'replicasets',
}

/**
 * HorizontalPodAutoscalers that cannot do their job: the scale target does
 * not exist, scaling is inactive (e.g. metrics unavailable) or impossible,
 * the HPA is pinned at maxReplicas, or a utilization target refers to a
 * resource that some target containers don't request.
 */
export function hpaProblems(
  hpas: unknown[],
  targets: Record<'deployments' | 'statefulsets' | 'replicasets', unknown[]>,
): AnalysisFinding[] {
  const index = new Map<string, unknown>()
  for (const [resourceType, items] of Object.entries(targets)) {
    for (const item of items) {
      const meta = metaOf(item)
      index.set(`${resourceType}/${meta.namespace}/${meta.name}`, item)
    }
  }
  const findings: AnalysisFinding[] = []
  for (const hpa of hpas) {
    const meta = metaOf(hpa)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(hpa)
    const problems: string[] = []
    const targetRef = asObject(spec.scaleTargetRef)
    const kind = typeof targetRef.kind === 'string' ? targetRef.kind : ''
    const targetName = typeof targetRef.name === 'string' ? targetRef.name : ''
    const targetType = HPA_TARGET_KINDS[kind]
    const target = targetType
      ? index.get(`${targetType}/${meta.namespace}/${targetName}`)
      : undefined
    if (targetType && target === undefined)
      problems.push(`target ${kind} "${targetName}" not found`)

    for (const type of ['AbleToScale', 'ScalingActive']) {
      const c = conditionOf(hpa, type)
      if (c?.status === 'False') {
        const reason = typeof c.reason === 'string' && c.reason ? ` (${c.reason})` : ''
        problems.push(`${type === 'AbleToScale' ? 'unable to scale' : 'scaling inactive'}${reason}`)
      }
    }
    const max = numberOr(spec.maxReplicas, 0)
    const current = numberOr(statusOf(hpa).currentReplicas, 0)
    if (max > 0 && current >= max) problems.push(`at maxReplicas (${max})`)

    if (target !== undefined) {
      const podSpec = specOf(templateOf(target))
      const containers = Array.isArray(podSpec.containers) ? podSpec.containers.map(asObject) : []
      const metrics = Array.isArray(spec.metrics) ? spec.metrics.map(asObject) : []
      for (const m of metrics) {
        const resource = asObject(m.resource)
        const name = typeof resource.name === 'string' ? resource.name : ''
        if (m.type !== 'Resource' || asObject(resource.target).type !== 'Utilization') continue
        const missing = containers
          .filter((c) => !asObject(asObject(c.resources).requests)[name])
          .map((c) => (typeof c.name === 'string' ? c.name : 'container'))
        if (missing.length > 0) {
          problems.push(`${name} utilization target but no ${name} request: ${missing.join(', ')}`)
        }
      }
    }
    if (problems.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: problems.join('; '),
        ref: ref('horizontalpodautoscalers', meta),
      })
    }
  }
  return findings
}

const QUANTITY_SUFFIXES: Record<string, number> = {
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
  '': 1,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  Ki: 2 ** 10,
  Mi: 2 ** 20,
  Gi: 2 ** 30,
  Ti: 2 ** 40,
  Pi: 2 ** 50,
  Ei: 2 ** 60,
}

/**
 * Parses a Kubernetes resource quantity ("500m", "1.5", "128Mi", "2G",
 * "1e3") into a plain number. Returns undefined for anything unparsable.
 */
export function parseQuantity(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value !== 'string') return undefined
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([a-zA-Z]*)$/.exec(value.trim())
  if (!match) return undefined
  const factor = QUANTITY_SUFFIXES[match[2]]
  if (factor === undefined) return undefined
  return Number(match[1]) * factor
}

/** Quota usage (used/hard) from which a resource counts as nearly exhausted. */
const QUOTA_USAGE_THRESHOLD = 0.9

/**
 * ResourceQuotas where at least one resource is at 90% or more of its hard
 * limit — new pods, PVCs or objects in the namespace will soon be rejected.
 */
export function resourceQuotasNearLimit(resourcequotas: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const quota of resourcequotas) {
    const meta = metaOf(quota)
    if (!meta.name || !meta.namespace) continue
    const status = statusOf(quota)
    const hard = asObject(status.hard)
    const used = asObject(status.used)
    const exhausted: string[] = []
    for (const [resource, hardValue] of Object.entries(hard)) {
      const limit = parseQuantity(hardValue)
      const usage = parseQuantity(used[resource])
      if (limit === undefined || usage === undefined || limit <= 0) continue
      if (usage / limit >= QUOTA_USAGE_THRESHOLD) {
        exhausted.push(
          `${resource} ${String(used[resource])}/${String(hardValue)} (${Math.round((usage / limit) * 100)}%)`,
        )
      }
    }
    if (exhausted.length > 0) {
      findings.push({
        namespace: meta.namespace,
        name: meta.name,
        message: `Nearly exhausted: ${exhausted.join(', ')}`,
        ref: ref('resourcequotas', meta),
      })
    }
  }
  return findings
}

/**
 * Nodes marked unschedulable (cordoned), e.g. left over after maintenance —
 * no new pods are placed on them.
 */
export function cordonedNodes(nodes: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const node of nodes) {
    const meta = metaOf(node)
    if (!meta.name || specOf(node).unschedulable !== true) continue
    findings.push({
      name: meta.name,
      message: 'Node is cordoned (unschedulable) — no new pods are scheduled on it',
      ref: ref('nodes', meta),
    })
  }
  return findings
}

/** Pods terminating longer than this are considered stuck. */
const TERMINATING_GRACE_MS = 10 * 60 * 1000

/**
 * Pods that have been terminating for more than ten minutes (deletion
 * timestamp set) — usually blocked by a finalizer or an unreachable node.
 */
export function podsStuckTerminating(pods: unknown[], now = Date.now()): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace) continue
    const deletedAt = timeMs(asObject(asObject(pod).metadata).deletionTimestamp)
    if (deletedAt === undefined || now - deletedAt < TERMINATING_GRACE_MS) continue
    const minutes = Math.floor((now - deletedAt) / 60000)
    const finalizers = asObject(asObject(pod).metadata).finalizers
    const blockers = Array.isArray(finalizers) && finalizers.length > 0
    findings.push({
      namespace: meta.namespace,
      name: meta.name,
      message: `Terminating for ${minutes} min${blockers ? ` (finalizers: ${finalizers.join(', ')})` : ''}`,
      ref: ref('pods', meta),
    })
  }
  return findings
}

/**
 * PersistentVolumes in phase Released (their claim was deleted, the volume and
 * its data are retained) or Failed (automatic reclamation failed). Both keep
 * storage allocated until an admin cleans them up.
 */
export function releasedPersistentVolumes(persistentvolumes: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pv of persistentvolumes) {
    const meta = metaOf(pv)
    if (!meta.name) continue
    const phase = statusOf(pv).phase
    if (phase !== 'Released' && phase !== 'Failed') continue
    const claim = asObject(specOf(pv).claimRef)
    const claimName =
      typeof claim.name === 'string' ? `${String(claim.namespace ?? '')}/${claim.name}` : ''
    const policy = specOf(pv).persistentVolumeReclaimPolicy
    findings.push({
      name: meta.name,
      message: `Phase ${phase}${claimName ? `, former claim ${claimName}` : ''}${
        typeof policy === 'string' ? `, reclaim policy ${policy}` : ''
      }`,
      ref: ref('persistentvolumes', meta),
    })
  }
  return findings
}

/**
 * Active pods without ownerReferences ("naked" pods): nothing recreates them
 * when they are deleted, evicted or their node fails. Static/mirror pods
 * (kubernetes.io/config.mirror) and control-plane namespaces are skipped.
 */
export function podsWithoutController(pods: unknown[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  for (const pod of pods) {
    const meta = metaOf(pod)
    if (!meta.name || !meta.namespace || SYSTEM_NAMESPACES.has(meta.namespace)) continue
    if (!isActivePod(pod) || meta.annotations['kubernetes.io/config.mirror']) continue
    const owners = asObject(asObject(pod).metadata).ownerReferences
    if (Array.isArray(owners) && owners.length > 0) continue
    findings.push({
      namespace: meta.namespace,
      name: meta.name,
      message: 'No owning controller — the pod is not recreated if it is deleted or its node fails',
      ref: ref('pods', meta),
    })
  }
  return findings
}

/**
 * Ingresses of the same ingress class that define the same host and path —
 * which backend receives the traffic depends on the controller. One finding
 * per involved Ingress, naming the routes and the other Ingresses.
 */
export function ingressConflicts(ingresses: unknown[]): AnalysisFinding[] {
  const owners = new Map<string, Set<string>>()
  for (const ingress of ingresses) {
    const meta = metaOf(ingress)
    if (!meta.name || !meta.namespace) continue
    const spec = specOf(ingress)
    const ingressClass =
      typeof spec.ingressClassName === 'string'
        ? spec.ingressClassName
        : (meta.annotations['kubernetes.io/ingress.class'] ?? '')
    const rules = Array.isArray(spec.rules) ? spec.rules.map(asObject) : []
    for (const rule of rules) {
      const host = typeof rule.host === 'string' && rule.host ? rule.host : '*'
      const rawPaths = asObject(rule.http).paths
      const paths = Array.isArray(rawPaths) ? rawPaths.map(asObject) : []
      for (const p of paths) {
        const path = typeof p.path === 'string' && p.path ? p.path : '/'
        const key = `${ingressClass}\u0000${host}${path}`
        const set = owners.get(key) ?? new Set<string>()
        set.add(`${meta.namespace}/${meta.name}`)
        owners.set(key, set)
      }
    }
  }
  const conflicts = new Map<string, { routes: string[]; others: Set<string> }>()
  for (const [key, set] of owners) {
    if (set.size < 2) continue
    const route = key.split('\u0000')[1]
    for (const id of set) {
      const entry = conflicts.get(id) ?? { routes: [], others: new Set<string>() }
      entry.routes.push(route)
      for (const other of set) if (other !== id) entry.others.add(other)
      conflicts.set(id, entry)
    }
  }
  const findings: AnalysisFinding[] = []
  for (const [id, { routes, others }] of [...conflicts].sort(([a], [b]) => a.localeCompare(b))) {
    const [namespace, name] = id.split('/')
    findings.push({
      namespace,
      name,
      message: `${routes.join(', ')} also defined in ${[...others].join(', ')}`,
      ref: { resourceType: 'ingresses', namespace, name },
    })
  }
  return findings
}

/** Limit-to-allocatable ratios above which a node counts as overcommitted. */
const OVERCOMMIT_RATIO = { cpu: 2, memory: 1.5 } as const

/**
 * Nodes where the summed container limits of their active pods far exceed
 * the allocatable capacity (CPU > 200%, memory > 150%). Under load such
 * nodes throttle CPU and OOM-kill or evict pods.
 */
export function nodeOvercommit(nodes: unknown[], pods: unknown[]): AnalysisFinding[] {
  const limits = new Map<string, { cpu: number; memory: number }>()
  for (const pod of pods) {
    const nodeName = specOf(pod).nodeName
    if (typeof nodeName !== 'string' || !nodeName || !isActivePod(pod)) continue
    const sum = limits.get(nodeName) ?? { cpu: 0, memory: 0 }
    const containers = specOf(pod).containers
    for (const c of Array.isArray(containers) ? containers.map(asObject) : []) {
      const lim = asObject(asObject(c.resources).limits)
      sum.cpu += parseQuantity(lim.cpu) ?? 0
      sum.memory += parseQuantity(lim.memory) ?? 0
    }
    limits.set(nodeName, sum)
  }
  const findings: AnalysisFinding[] = []
  for (const node of nodes) {
    const meta = metaOf(node)
    const sum = limits.get(meta.name)
    if (!meta.name || !sum) continue
    const allocatable = asObject(statusOf(node).allocatable)
    const problems: string[] = []
    const cpu = parseQuantity(allocatable.cpu)
    if (cpu && sum.cpu / cpu > OVERCOMMIT_RATIO.cpu) {
      problems.push(
        `CPU limits ${sum.cpu.toFixed(1)} of ${cpu.toFixed(1)} cores (${Math.round((sum.cpu / cpu) * 100)}%)`,
      )
    }
    const memory = parseQuantity(allocatable.memory)
    if (memory && sum.memory / memory > OVERCOMMIT_RATIO.memory) {
      const gi = (n: number) => `${(n / 2 ** 30).toFixed(1)}Gi`
      problems.push(
        `memory limits ${gi(sum.memory)} of ${gi(memory)} (${Math.round((sum.memory / memory) * 100)}%)`,
      )
    }
    if (problems.length > 0) {
      findings.push({ name: meta.name, message: problems.join(', '), ref: ref('nodes', meta) })
    }
  }
  return findings
}
