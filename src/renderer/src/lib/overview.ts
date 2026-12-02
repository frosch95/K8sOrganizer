/**
 * Builds the sections shown in the "Overview" tab of the detail panel:
 * quick key facts per resource without reading the raw YAML.
 */

export interface OverviewEntry {
  label: string
  value: string
}

export interface OverviewSection {
  title: string
  entries: OverviewEntry[]
}

interface K8sObject {
  metadata?: {
    name?: string
    namespace?: string
    creationTimestamp?: string
    labels?: Record<string, string>
    annotations?: Record<string, string>
  }
  spec?: Record<string, unknown>
  status?: Record<string, unknown>
}

const str = (v: unknown): string => {
  if (v === undefined || v === null || v === '') return '-'
  // @kubernetes/client-node deserializes date-time fields into real Date
  // objects; React cannot render them, so convert explicitly.
  if (v instanceof Date) return v.toISOString()
  return typeof v === 'object' ? (JSON.stringify(v) ?? String(v)) : String(v)
}

const entry = (label: string, v: unknown): OverviewEntry | null => {
  if (v === undefined || v === null || v === '') return null
  return { label, value: str(v) }
}

function kvSection(
  title: string,
  obj: Record<string, unknown> | undefined,
): OverviewSection | null {
  const entries = Object.entries(obj ?? {})
    .map(([k, v]) => entry(k, v))
    .filter((e): e is OverviewEntry => e !== null)
  return entries.length > 0 ? { title, entries } : null
}

function labelsAnnotations(item: K8sObject): OverviewSection[] {
  const sections: OverviewSection[] = []
  const labels = kvSection('Labels', item.metadata?.labels)
  if (labels) sections.push(labels)
  const annotations = kvSection('Annotations', item.metadata?.annotations)
  if (annotations) sections.push(annotations)
  return sections
}

function typeSection(resourceType: string, item: K8sObject): OverviewSection | null {
  const spec = item.spec ?? {}
  const status = item.status ?? {}
  const entries: OverviewEntry[] = []
  const push = (label: string, v: unknown) => {
    const e = entry(label, v)
    if (e) entries.push(e)
  }

  switch (resourceType) {
    case 'pods': {
      push('Phase', (status as { phase?: string }).phase)
      push('Node', (spec as { nodeName?: string }).nodeName)
      push('Pod IP', (status as { podIP?: string }).podIP)
      push('QoS', (status as { qosClass?: string }).qosClass)
      push(
        'Restarts',
        (
          (status as { containerStatuses?: { restartCount?: number }[] }).containerStatuses ?? []
        ).reduce((n, c) => n + (c.restartCount ?? 0), 0),
      )
      push(
        'Containers',
        ((spec as { containers?: { name: string; image: string }[] }).containers ?? [])
          .map((c) => `${c.name} (${c.image})`)
          .join(', '),
      )
      break
    }
    // Container statuses are rendered separately in the Overview tab.
    case 'deployments':
    case 'replicasets':
    case 'statefulsets':
    case 'replicationcontrollers': {
      push('Replicas', `${status.readyReplicas ?? 0}/${status.replicas ?? spec.replicas ?? 0}`)
      push('Available', status.availableReplicas)
      push('Updated', status.updatedReplicas)
      push('Selector', spec.selector)
      if (resourceType === 'deployments')
        push('Strategy', (spec as { strategy?: { type?: string } }).strategy?.type)
      break
    }
    case 'daemonsets': {
      push('Desired', status.desiredNumberScheduled)
      push('Ready', status.numberReady)
      push('Available', status.numberAvailable)
      push('Updated', status.updatedNumberScheduled)
      break
    }
    case 'jobs': {
      const completions = (spec as { completions?: number }).completions ?? 1
      push('Completions', `${status.succeeded ?? 0}/${completions}`)
      push('Active', status.active)
      push('Failed', status.failed)
      push('Started', status.startTime)
      push('Completed', status.completionTime)
      break
    }
    case 'cronjobs': {
      push('Schedule', spec.schedule)
      push('Suspend', spec.suspend)
      push('Active jobs', ((status as { active?: unknown[] }).active ?? []).length)
      push('Last schedule', status.lastScheduleTime)
      break
    }
    case 'services': {
      push('Type', spec.type)
      push('Cluster IP', spec.clusterIP)
      push('External IPs', (spec as { externalIPs?: string[] }).externalIPs?.join(', '))
      push(
        'Ports',
        (
          (spec as { ports?: { port: number; targetPort?: number | string; protocol?: string }[] })
            .ports ?? []
        )
          .map((p) => `${p.port}->${p.targetPort ?? p.port}/${p.protocol ?? 'TCP'}`)
          .join(', '),
      )
      push('Selector', spec.selector)
      break
    }
    case 'ingresses': {
      push('Class', spec.ingressClassName)
      push(
        'Hosts',
        ((spec as { rules?: { host?: string }[] }).rules ?? [])
          .map((r) => r.host ?? '*')
          .join(', '),
      )
      const lb =
        (status as { loadBalancer?: { ingress?: { hostname?: string; ip?: string }[] } })
          .loadBalancer?.ingress ?? []
      push('Address', lb.map((i) => i.hostname ?? i.ip).join(', '))
      break
    }
    case 'networkpolicies': {
      push(
        'Pod selector',
        (spec as { podSelector?: { matchLabels?: Record<string, string> } }).podSelector
          ?.matchLabels,
      )
      push('Policy types', ((spec as { policyTypes?: string[] }).policyTypes ?? []).join(', '))
      break
    }
    case 'endpoints': {
      const subsets =
        (status as { subsets?: { addresses?: { ip: string }[]; ports?: { port: number }[] }[] })
          .subsets ?? []
      push('Addresses', subsets.flatMap((s) => (s.addresses ?? []).map((a) => a.ip)).join(', '))
      push('Ports', subsets.flatMap((s) => (s.ports ?? []).map((p) => p.port)).join(', '))
      break
    }
    case 'configmaps': {
      push('Keys', Object.keys((spec as { data?: Record<string, string> }).data ?? {}).join(', '))
      break
    }
    case 'secrets': {
      const secretSpec = spec as {
        type?: string
        data?: Record<string, string>
        stringData?: Record<string, string>
      }
      push('Type', secretSpec.type)
      const keys = Object.keys(secretSpec.data ?? secretSpec.stringData ?? {})
      push('Keys', keys.join(', '))
      break
    }
    case 'persistentvolumeclaims': {
      push('Status', (status as { phase?: string }).phase)
      push(
        'Capacity',
        (spec as { resources?: { requests?: { storage?: string } } }).resources?.requests?.storage,
      )
      push('Access modes', ((spec as { accessModes?: string[] }).accessModes ?? []).join(', '))
      push('Storage class', spec.storageClassName)
      push('Volume', spec.volumeName)
      break
    }
    case 'persistentvolumes': {
      push('Status', (status as { phase?: string }).phase)
      push('Capacity', (spec as { capacity?: { storage?: string } }).capacity?.storage)
      push('Access modes', ((spec as { accessModes?: string[] }).accessModes ?? []).join(', '))
      push('Claim', (spec as { claimRef?: { namespace?: string; name?: string } }).claimRef?.name)
      push('Storage class', spec.storageClassName)
      push('Reclaim policy', spec.persistentVolumeReclaimPolicy)
      break
    }
    case 'storageclasses': {
      push('Provisioner', spec.provisioner)
      push('Reclaim policy', spec.reclaimPolicy)
      push('Volume binding mode', spec.volumeBindingMode)
      break
    }
    case 'nodes': {
      const conditions =
        (status as { conditions?: { type: string; status: string }[] }).conditions ?? []
      push('Ready', conditions.find((c) => c.type === 'Ready')?.status)
      push(
        'Version',
        (status as { nodeInfo?: { kubeletVersion?: string } }).nodeInfo?.kubeletVersion,
      )
      push('OS', (status as { nodeInfo?: { osImage?: string } }).nodeInfo?.osImage)
      push(
        'Roles',
        Object.keys(item.metadata?.labels ?? {})
          .filter((k) => k.startsWith('node-role.kubernetes.io/'))
          .map((k) => k.split('/')[1])
          .join(', '),
      )
      break
    }
    case 'namespaces': {
      push('Phase', (status as { phase?: string }).phase)
      break
    }
    case 'serviceaccounts': {
      push('Secrets', ((status as { secrets?: unknown[] }).secrets ?? []).length)
      push(
        'Image pull secrets',
        ((spec as { imagePullSecrets?: unknown[] }).imagePullSecrets ?? []).length,
      )
      break
    }
    case 'resourcequotas': {
      push('Hard', (spec as { hard?: Record<string, string> }).hard)
      push('Used', (status as { used?: Record<string, string> }).used)
      break
    }
    case 'limitranges': {
      push('Limits', (spec as { limits?: unknown[] }).limits)
      break
    }
    case 'roles':
    case 'clusterroles': {
      const rules = (spec as { rules?: { resources?: string[]; verbs?: string[] }[] }).rules ?? []
      push(
        'Rules',
        rules
          .map((r) => `${(r.resources ?? []).join('+')} [${(r.verbs ?? []).join(',')}]`)
          .join(' | '),
      )
      break
    }
    case 'rolebindings':
    case 'clusterrolebindings': {
      push('Role', (spec as { roleRef?: { kind?: string; name?: string } }).roleRef?.name)
      push('Role kind', (spec as { roleRef?: { kind?: string } }).roleRef?.kind)
      push(
        'Subjects',
        (
          (spec as { subjects?: { kind?: string; name?: string; namespace?: string }[] })
            .subjects ?? []
        )
          .map((s) => `${s.kind}:${s.namespace ?? ''}/${s.name}`)
          .join(', '),
      )
      break
    }
    case 'horizontalpodautoscalers': {
      const target = (spec as { scaleTargetRef?: { kind?: string; name?: string } }).scaleTargetRef
      push('Target', target ? `${target.kind}/${target.name}` : undefined)
      push('Min replicas', spec.minReplicas)
      push('Max replicas', spec.maxReplicas)
      push('Current replicas', status.currentReplicas)
      break
    }
    case 'poddisruptionbudgets': {
      push('Min available', spec.minAvailable)
      push('Max unavailable', spec.maxUnavailable)
      push('Allowed disruptions', status.disruptionsAllowed)
      push('Selector', spec.selector)
      break
    }
    case 'customresourcedefinitions': {
      push('Group', spec.group)
      push('Kind', (spec as { names?: { kind?: string } }).names?.kind)
      push('Scope', spec.scope)
      push(
        'Versions',
        (
          (spec as { versions?: { name?: string; served?: boolean; storage?: boolean }[] })
            .versions ?? []
        )
          .map((v) => v.name)
          .join(', '),
      )
      break
    }
    case 'certificatesigningrequests': {
      push('Signer', spec.signerName)
      const conditions =
        (status as { conditions?: { type: string; status: string }[] }).conditions ?? []
      push(
        'Approved',
        conditions.some((c) => c.type === 'Approved' && c.status === 'True') ? 'yes' : 'no',
      )
      push(
        'Denied',
        conditions.some((c) => c.type === 'Denied' && c.status === 'True') ? 'yes' : 'no',
      )
      push('Usages', ((spec as { usages?: string[] }).usages ?? []).join(', '))
      break
    }
    default:
      return null
  }
  return entries.length > 0 ? { title: 'Details', entries } : null
}

export interface ContainerStatusInfo {
  name: string
  image: string
  ready: boolean
  restartCount: number
  state: 'waiting' | 'running' | 'terminated' | 'unknown'
  reason?: string
  message?: string
  exitCode?: number
  startedAt?: string
  finishedAt?: string
  lastState?: string
  lastReason?: string
}

/** Coerce a value that may be a Date (from the k8s client deserializer) to string. */
const dateStr = (v: unknown): string | undefined => {
  if (v === undefined || v === null) return undefined
  if (v instanceof Date) return v.toISOString()
  return String(v)
}

/** Per-container status extracted from a pod's status.containerStatuses. */
export function containerStatusesOf(item: unknown): ContainerStatusInfo[] {
  const pod = item as {
    spec?: { containers?: { name?: string; image?: string }[] }
    status?: {
      containerStatuses?: {
        name?: string
        image?: string
        ready?: boolean
        restartCount?: number
        state?: Record<string, unknown>
        lastState?: Record<string, unknown>
      }[]
    }
  }
  const specs = pod.spec?.containers ?? []
  const statuses = pod.status?.containerStatuses ?? []
  return specs.map((spec) => {
    const s = statuses.find((cs) => cs.name === spec.name)
    const state = s?.state ?? {}
    const lastState = s?.lastState ?? {}
    let stateKey: ContainerStatusInfo['state'] = 'unknown'
    let reason: string | undefined
    let message: string | undefined
    let exitCode: number | undefined
    let startedAt: string | undefined
    let finishedAt: string | undefined
    if (state.running) {
      stateKey = 'running'
      startedAt = dateStr((state.running as { startedAt?: unknown }).startedAt)
    } else if (state.waiting) {
      stateKey = 'waiting'
      reason = (state.waiting as { reason?: string }).reason
      message = (state.waiting as { message?: string }).message
    } else if (state.terminated) {
      stateKey = 'terminated'
      const term = state.terminated as {
        reason?: string
        message?: string
        exitCode?: number
        startedAt?: unknown
        finishedAt?: unknown
      }
      reason = term.reason
      message = term.message
      exitCode = term.exitCode
      startedAt = dateStr(term.startedAt)
      finishedAt = dateStr(term.finishedAt)
    }
    let lastStateLabel: string | undefined
    let lastReason: string | undefined
    if (lastState.running) lastStateLabel = 'running'
    else if (lastState.waiting) {
      lastStateLabel = 'waiting'
      lastReason = (lastState.waiting as { reason?: string }).reason
    } else if (lastState.terminated) {
      lastStateLabel = 'terminated'
      lastReason = (lastState.terminated as { reason?: string }).reason
    }
    return {
      name: spec.name ?? '',
      image: s?.image ?? spec.image ?? '',
      ready: s?.ready ?? false,
      restartCount: s?.restartCount ?? 0,
      state: stateKey,
      reason,
      message,
      exitCode,
      startedAt,
      finishedAt,
      lastState: lastStateLabel,
      lastReason,
    }
  })
}

/** Sections for the overview tab: metadata first, then type-specific details. */
export function overviewSections(resourceType: string, item: unknown): OverviewSection[] {
  const obj = (item ?? {}) as K8sObject
  const sections: OverviewSection[] = [
    {
      title: 'Metadata',
      entries: [
        entry('Name', obj.metadata?.name) ?? { label: 'Name', value: '-' },
        entry('Namespace', obj.metadata?.namespace) ?? { label: 'Namespace', value: '-' },
        entry('Created', obj.metadata?.creationTimestamp) ?? { label: 'Created', value: '-' },
      ].filter((e): e is OverviewEntry => e !== null),
    },
  ]
  const details = typeSection(resourceType, obj)
  if (details) sections.push(details)
  sections.push(...labelsAnnotations(obj))
  // Fallback for types without a dedicated section: show top-level spec/status keys.
  if (!details) {
    const specSec = kvSection('Spec', obj.spec)
    if (specSec) sections.push(specSec)
    const statusSec = kvSection('Status', obj.status)
    if (statusSec) sections.push(statusSec)
  }
  return sections
}
