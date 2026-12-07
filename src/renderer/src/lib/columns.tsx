import type { NamespaceStats } from '@shared/ipc'

import type { ReactNode } from 'react'

import { Badge } from '../components/ui/badge'
import { ageOf, dateOf } from './age'
import { type ContainerHealth, describeContainer, podContainerSummary } from './pod-containers'

export interface K8sObject {
  metadata?: { name?: string; namespace?: string; creationTimestamp?: string }
  status?: Record<string, unknown>
  spec?: Record<string, unknown>
}

type BadgeVariant = 'ok' | 'warn' | 'error' | 'info' | 'neutral'

/**
 * One table column. `cell` renders the display value (string or a Badge),
 * `sort` returns the comparable key so numeric/timestamp columns sort
 * meaningfully instead of lexicographically. `optional` columns are hidden
 * until the user enables them in the column picker.
 */
export interface Column {
  id: string
  label: string
  cell: (item: K8sObject) => ReactNode
  sort: (item: K8sObject) => string | number
  optional?: boolean
}

export function statusBadge(
  resourceType: string,
  item: K8sObject,
): { variant: BadgeVariant; label: string } {
  if (resourceType === 'pods') {
    const phase = (item.status as { phase?: string } | undefined)?.phase ?? 'Unknown'
    if (phase === 'Running') return { variant: 'ok', label: phase }
    if (phase === 'Pending') return { variant: 'warn', label: phase }
    if (phase === 'Failed') return { variant: 'error', label: phase }
    return { variant: 'info', label: phase }
  }
  if (
    resourceType === 'deployments' ||
    resourceType === 'replicasets' ||
    resourceType === 'statefulsets' ||
    resourceType === 'replicationcontrollers'
  ) {
    const s = item.status ?? {}
    const ready = Number(s.readyReplicas ?? 0)
    const replicas = Number(s.replicas ?? 0)
    if (replicas > 0 && ready === replicas) return { variant: 'ok', label: 'Ready' }
    return { variant: 'warn', label: ready > 0 ? 'Progressing' : 'Unavailable' }
  }
  if (resourceType === 'daemonsets') {
    const s = item.status ?? {}
    const ready = Number(s.numberReady ?? 0)
    const desired = Number(s.desiredNumberScheduled ?? 0)
    if (desired > 0 && ready === desired) return { variant: 'ok', label: 'Ready' }
    return { variant: 'warn', label: ready > 0 ? 'Progressing' : 'Unavailable' }
  }
  if (resourceType === 'jobs') {
    const conditions =
      (item.status as { conditions?: { type: string; status: string }[] } | undefined)
        ?.conditions ?? []
    if (conditions.some((c) => c.type === 'Complete' && c.status === 'True')) {
      return { variant: 'ok', label: 'Complete' }
    }
    if (conditions.some((c) => c.type === 'Failed' && c.status === 'True')) {
      return { variant: 'error', label: 'Failed' }
    }
    const active = Number((item.status as { active?: number } | undefined)?.active ?? 0)
    if (active > 0) return { variant: 'info', label: 'Active' }
    return { variant: 'warn', label: 'Pending' }
  }
  if (resourceType === 'services') {
    return { variant: 'ok', label: 'Active' }
  }
  if (resourceType === 'persistentvolumeclaims') {
    const phase = (item.status as { phase?: string } | undefined)?.phase ?? 'Unknown'
    if (phase === 'Bound') return { variant: 'ok', label: phase }
    if (phase === 'Pending') return { variant: 'warn', label: phase }
    return { variant: 'info', label: phase }
  }
  if (resourceType === 'nodes') {
    const ready = (
      item.status as { conditions?: { type: string; status: string }[] } | undefined
    )?.conditions?.find((c) => c.type === 'Ready')
    return ready?.status === 'True'
      ? { variant: 'ok', label: 'Ready' }
      : { variant: 'error', label: 'NotReady' }
  }
  if (resourceType === 'persistentvolumes') {
    const phase = (item.status as { phase?: string } | undefined)?.phase ?? 'Unknown'
    if (phase === 'Bound') return { variant: 'ok', label: phase }
    if (phase === 'Available') return { variant: 'info', label: phase }
    if (phase === 'Failed') return { variant: 'error', label: phase }
    return { variant: 'warn', label: phase }
  }
  if (resourceType === 'certificatesigningrequests') {
    const conditions =
      (item.status as { conditions?: { type: string; status: string }[] } | undefined)
        ?.conditions ?? []
    if (conditions.some((c) => c.type === 'Approved' && c.status === 'True')) {
      return { variant: 'ok', label: 'Approved' }
    }
    if (conditions.some((c) => c.type === 'Denied' && c.status === 'True')) {
      return { variant: 'error', label: 'Denied' }
    }
    return { variant: 'warn', label: 'Pending' }
  }
  if (resourceType === 'namespaces') {
    const phase = (item.status as { phase?: string } | undefined)?.phase ?? 'Unknown'
    return phase === 'Active' ? { variant: 'ok', label: phase } : { variant: 'warn', label: phase }
  }
  return { variant: 'neutral', label: '—' }
}

const str = (v: unknown, fallback = '-'): string =>
  v === undefined || v === null || v === '' ? fallback : String(v)

const nameOf = (i: K8sObject): string => i.metadata?.name ?? ''
const nsOf = (i: K8sObject): string => i.metadata?.namespace ?? '-'

/** Milliseconds since creation, for age sorting (oldest = smallest). */
const tsOf = (i: K8sObject): number =>
  i.metadata?.creationTimestamp ? new Date(i.metadata.creationTimestamp).getTime() : 0

/** Age column; hovering shows the creation date and time. */
function ageCol(): Column {
  return {
    id: 'age',
    label: 'Age',
    cell: (i) => {
      const ts = i.metadata?.creationTimestamp
      return (
        <span className="tabular-nums" title={dateOf(ts)}>
          {ageOf(ts)}
        </span>
      )
    },
    sort: tsOf,
  }
}

/** Extract the first number in a string for numeric-ish sorting ("3/5" -> 3). */
const numOf = (s: string): number => {
  const m = s.match(/-?\d+(\.\d+)?/)
  return m ? Number.parseFloat(m[0]) : Number.NEGATIVE_INFINITY
}

function text(
  id: string,
  label: string,
  get: (i: K8sObject) => string,
  sort?: (i: K8sObject) => string | number,
  optional = false,
): Column {
  return { id, label, cell: (i) => get(i), sort: sort ?? ((i) => get(i)), optional }
}

function statusCol(id: string, label: string, resourceType: string): Column {
  return {
    id,
    label,
    cell: (i) => {
      const s = statusBadge(resourceType, i)
      return <Badge variant={s.variant}>{s.label}</Badge>
    },
    sort: (i) => statusBadge(resourceType, i).label,
  }
}

const HEALTH_DOT: Record<ContainerHealth, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  error: 'bg-error',
  done: 'bg-ink-3',
  unknown: 'bg-ink-3/40',
}

/**
 * Pod containers: ready/total (like kubectl's READY) plus one dot per
 * container colored by its state; hovering lists each container's state.
 * Sorts by the ready ratio, so pods with unready containers group together.
 */
function containersCol(): Column {
  return {
    id: 'containers',
    label: 'Containers',
    cell: (i) => {
      const s = podContainerSummary(i)
      if (s.total === 0) return '-'
      return (
        <span
          className="inline-flex items-center gap-1.5"
          title={s.containers.map(describeContainer).join('\n')}
        >
          <span className="tabular-nums">
            {s.ready}/{s.total}
          </span>
          <span className="inline-flex items-center gap-0.5" aria-hidden>
            {s.containers.map((c) => (
              <span key={c.name} className={`h-2 w-2 rounded-full ${HEALTH_DOT[c.health]}`} />
            ))}
          </span>
        </span>
      )
    },
    sort: (i) => {
      const s = podContainerSummary(i)
      return s.total === 0 ? -1 : s.ready / s.total
    },
  }
}

function portsOf(item: K8sObject): string {
  const spec = (item.spec ?? {}) as {
    ports?: { port?: number; targetPort?: number | string; protocol?: string }[]
    containers?: { ports?: { containerPort?: number; protocol?: string }[] }[]
  }
  if (Array.isArray(spec.ports)) {
    return (
      spec.ports
        .map((p) => {
          const proto = p.protocol ?? 'TCP'
          const tp = p.targetPort !== undefined ? `:${p.targetPort}` : ''
          return `${p.port ?? ''}/${proto}${tp}`
        })
        .join(',') || '-'
    )
  }
  if (Array.isArray(spec.containers)) {
    const all = spec.containers.flatMap((c) => c.ports ?? [])
    return all.map((p) => `${p.containerPort ?? ''}/${p.protocol ?? 'TCP'}`).join(',') || '-'
  }
  return '-'
}

function nodeAddresses(item: K8sObject, type: string): string {
  const addrs =
    (item.status as { addresses?: { type?: string; address?: string }[] } | undefined)?.addresses ??
    []
  const found = addrs.find((a) => a.type === type)?.address
  return found ?? '-'
}

/**
 * All columns for a resource type. Optional ones start hidden.
 * `namespaceStats` is only used by the namespaces table (object/pod counts);
 * every other view ignores it.
 */
export function columnsFor(
  resourceType: string,
  namespaceStats?: Record<string, NamespaceStats>,
): Column[] {
  const name = text('name', 'Name', nameOf)
  const ns = text('namespace', 'Namespace', nsOf)
  const age = ageCol()
  const status = statusCol('status', 'Status', resourceType)
  switch (resourceType) {
    case 'pods':
      return [
        name,
        ns,
        status,
        containersCol(),
        text(
          'restarts',
          'Restarts',
          (i) => String(podContainerSummary(i).restarts),
          (i) => podContainerSummary(i).restarts,
          true,
        ),
        text('node', 'Node', (i) => str((i.spec as { nodeName?: string } | undefined)?.nodeName)),
        text(
          'ip',
          'IP',
          (i) => str((i.status as { podIP?: string } | undefined)?.podIP),
          undefined,
          true,
        ),
        text('ports', 'Ports', portsOf, undefined, true),
        age,
      ]
    case 'deployments':
      return [
        name,
        ns,
        text(
          'ready',
          'Ready',
          (i) =>
            `${(i.status as { readyReplicas?: number })?.readyReplicas ?? 0}/${(i.status as { replicas?: number })?.replicas ?? 0}`,
          (i) => numOf(`${(i.status as { readyReplicas?: number })?.readyReplicas ?? 0}`),
        ),
        text(
          'uptodate',
          'Up-to-date',
          (i) => str((i.status as { updatedReplicas?: number })?.updatedReplicas ?? 0),
          (i) => Number((i.status as { updatedReplicas?: number })?.updatedReplicas ?? 0),
        ),
        text(
          'available',
          'Available',
          (i) => str((i.status as { availableReplicas?: number })?.availableReplicas ?? 0),
          (i) => Number((i.status as { availableReplicas?: number })?.availableReplicas ?? 0),
        ),
        status,
        age,
      ]
    case 'replicasets':
    case 'statefulsets':
    case 'replicationcontrollers':
      return [
        name,
        ns,
        text(
          'ready',
          'Ready',
          (i) =>
            `${(i.status as { readyReplicas?: number })?.readyReplicas ?? 0}/${(i.status as { replicas?: number })?.replicas ?? 0}`,
          (i) => numOf(`${(i.status as { readyReplicas?: number })?.readyReplicas ?? 0}`),
        ),
        text(
          'available',
          'Available',
          (i) => str((i.status as { availableReplicas?: number })?.availableReplicas ?? 0),
          (i) => Number((i.status as { availableReplicas?: number })?.availableReplicas ?? 0),
        ),
        status,
        age,
      ]
    case 'daemonsets':
      return [
        name,
        ns,
        text(
          'desired',
          'Desired',
          (i) =>
            str((i.status as { desiredNumberScheduled?: number })?.desiredNumberScheduled ?? 0),
          (i) =>
            Number((i.status as { desiredNumberScheduled?: number })?.desiredNumberScheduled ?? 0),
        ),
        text(
          'ready',
          'Ready',
          (i) => str((i.status as { numberReady?: number })?.numberReady ?? 0),
          (i) => Number((i.status as { numberReady?: number })?.numberReady ?? 0),
        ),
        text(
          'available',
          'Available',
          (i) => str((i.status as { numberAvailable?: number })?.numberAvailable ?? 0),
          (i) => Number((i.status as { numberAvailable?: number })?.numberAvailable ?? 0),
        ),
        status,
        age,
      ]
    case 'jobs':
      return [
        name,
        ns,
        text(
          'completions',
          'Completions',
          (i) =>
            `${(i.status as { succeeded?: number })?.succeeded ?? 0}/${(i.spec as { completions?: number })?.completions ?? 1}`,
          (i) => Number((i.status as { succeeded?: number })?.succeeded ?? 0),
        ),
        status,
        age,
      ]
    case 'cronjobs': {
      const lastSch = (i: K8sObject) => {
        const t = (i.status as { lastScheduleTime?: string } | undefined)?.lastScheduleTime
        return t ? new Date(t).toLocaleString() : '-'
      }
      return [
        name,
        ns,
        text('schedule', 'Schedule', (i) => str((i.spec as { schedule?: string })?.schedule)),
        text('suspend', 'Suspend', (i) =>
          (i.spec as { suspend?: boolean })?.suspend ? 'True' : 'False',
        ),
        text(
          'active',
          'Active',
          (i) => str(((i.status as { active?: unknown[] })?.active ?? []).length),
          (i) => ((i.status as { active?: unknown[] })?.active ?? []).length,
        ),
        text(
          'lastSchedule',
          'Last Schedule',
          lastSch,
          (i) => (i.status as { lastScheduleTime?: string })?.lastScheduleTime ?? '',
        ),
        age,
      ]
    }
    case 'ingresses': {
      const hosts = (i: K8sObject) => {
        const rules = (i.spec as { rules?: { host?: string }[] } | undefined)?.rules ?? []
        return rules.map((r) => r.host ?? '*').join(',') || '*'
      }
      const address = (i: K8sObject) => {
        const lb =
          (
            i.status as
              | { loadBalancer?: { ingress?: { hostname?: string; ip?: string }[] } }
              | undefined
          )?.loadBalancer?.ingress ?? []
        return (
          lb
            .map((x) => x.hostname ?? x.ip ?? '')
            .filter(Boolean)
            .join(',') || '-'
        )
      }
      return [
        name,
        ns,
        text('class', 'Class', (i) =>
          str((i.spec as { ingressClassName?: string })?.ingressClassName),
        ),
        text('hosts', 'Hosts', hosts),
        text('address', 'Address', address),
        age,
      ]
    }
    case 'networkpolicies': {
      const selector = (i: K8sObject) => {
        const labels =
          (i.spec as { podSelector?: { matchLabels?: Record<string, string> } } | undefined)
            ?.podSelector?.matchLabels ?? {}
        return (
          Object.entries(labels)
            .map(([k, v]) => `${k}=${v}`)
            .join(',') || '<all>'
        )
      }
      return [name, ns, text('podSelector', 'Pod Selector', selector), age]
    }
    case 'endpoints':
      return [
        name,
        ns,
        text('endpoints', 'Endpoints', (i) => {
          const subsets =
            (i.status as { subsets?: { addresses?: { ip?: string }[] }[] } | undefined)?.subsets ??
            []
          const addrs = subsets.flatMap((s) =>
            (s.addresses ?? []).map((a) => a.ip ?? '').filter(Boolean),
          )
          return addrs.join(',') || '<none>'
        }),
        text('ports', 'Ports', portsOf),
        age,
      ]
    case 'serviceaccounts':
      return [
        name,
        ns,
        text(
          'secrets',
          'Secrets',
          (i) => str(((i.status as { secrets?: unknown[] })?.secrets ?? []).length),
          (i) => ((i.status as { secrets?: unknown[] })?.secrets ?? []).length,
        ),
        age,
      ]
    case 'persistentvolumes':
      return [
        name,
        text('capacity', 'Capacity', (i) =>
          str((i.spec as { capacity?: Record<string, string> })?.capacity?.storage),
        ),
        text(
          'accessModes',
          'Access Modes',
          (i) => ((i.spec as { accessModes?: string[] })?.accessModes ?? []).join(',') || '-',
        ),
        status,
        text('claim', 'Claim', (i) =>
          str((i.spec as { claimRef?: { name?: string } })?.claimRef?.name),
        ),
        age,
      ]
    case 'storageclasses':
      return [
        name,
        text('provisioner', 'Provisioner', (i) =>
          str((i.spec as { provisioner?: string })?.provisioner),
        ),
        text('reclaimPolicy', 'Reclaim Policy', (i) =>
          str((i.spec as { reclaimPolicy?: string })?.reclaimPolicy),
        ),
        text('volumeBindingMode', 'Volume Binding Mode', (i) =>
          str((i.spec as { volumeBindingMode?: string })?.volumeBindingMode),
        ),
        age,
      ]
    case 'resourcequotas':
    case 'limitranges':
    case 'roles':
    case 'rolebindings':
      return [name, ns, age]
    case 'clusterroles':
    case 'clusterrolebindings':
      return [name, age]
    case 'horizontalpodautoscalers': {
      const ref = (i: K8sObject) => {
        const t = (i.spec as { scaleTargetRef?: { kind?: string; name?: string } })?.scaleTargetRef
        return t ? `${t.kind}/${t.name}` : '-'
      }
      return [
        name,
        ns,
        text('reference', 'Reference', ref),
        text(
          'minPods',
          'MinPods',
          (i) => str((i.spec as { minReplicas?: number })?.minReplicas ?? 1),
          (i) => Number((i.spec as { minReplicas?: number })?.minReplicas ?? 1),
        ),
        text(
          'maxPods',
          'MaxPods',
          (i) => str((i.spec as { maxReplicas?: number })?.maxReplicas ?? 1),
          (i) => Number((i.spec as { maxReplicas?: number })?.maxReplicas ?? 1),
        ),
        text(
          'replicas',
          'Replicas',
          (i) => str((i.status as { currentReplicas?: number })?.currentReplicas ?? 0),
          (i) => Number((i.status as { currentReplicas?: number })?.currentReplicas ?? 0),
        ),
        age,
      ]
    }
    case 'poddisruptionbudgets':
      return [
        name,
        ns,
        text('minAvailable', 'Min Available', (i) =>
          str((i.spec as { minAvailable?: unknown })?.minAvailable),
        ),
        text('maxUnavailable', 'Max Unavailable', (i) =>
          str((i.spec as { maxUnavailable?: unknown })?.maxUnavailable),
        ),
        text(
          'allowed',
          'Allowed Disruptions',
          (i) => str((i.status as { disruptionsAllowed?: number })?.disruptionsAllowed ?? 0),
          (i) => Number((i.status as { disruptionsAllowed?: number })?.disruptionsAllowed ?? 0),
        ),
        age,
      ]
    case 'customresourcedefinitions':
      return [
        name,
        text('group', 'Group', (i) => str((i.spec as { group?: string })?.group)),
        text(
          'versions',
          'Versions',
          (i) =>
            ((i.spec as { versions?: { name?: string }[] })?.versions ?? [])
              .map((v) => v.name ?? '')
              .join(',') || '-',
        ),
        age,
      ]
    case 'certificatesigningrequests':
      return [
        name,
        text('signer', 'Signer', (i) => str((i.spec as { signerName?: string })?.signerName)),
        status,
        age,
      ]
    case 'services':
      return [
        name,
        ns,
        text('type', 'Type', (i) => str((i.spec as { type?: string })?.type ?? 'ClusterIP')),
        text('clusterIP', 'Cluster IP', (i) => str((i.spec as { clusterIP?: string })?.clusterIP)),
        text(
          'externalIP',
          'External IP',
          (i) => {
            const ext = (i.spec as { externalIPs?: string[] })?.externalIPs ?? []
            const lb =
              (
                i.status as
                  | { loadBalancer?: { ingress?: { ip?: string; hostname?: string }[] } }
                  | undefined
              )?.loadBalancer?.ingress ?? []
            return (
              [...ext, ...lb.map((x) => x.ip ?? x.hostname ?? '')].filter(Boolean).join(',') || '-'
            )
          },
          undefined,
          true,
        ),
        text('ports', 'Ports', portsOf),
        status,
        age,
      ]
    case 'nodes':
      return [
        name,
        status,
        text('roles', 'Roles', (i) => {
          const labels =
            (i.metadata as { labels?: Record<string, string> } | undefined)?.labels ?? {}
          return (
            Object.keys(labels)
              .filter((k) => k.startsWith('node-role.kubernetes.io/'))
              .join(',') || '-'
          )
        }),
        text('version', 'Version', (i) =>
          str((i.status as { nodeInfo?: { kubeletVersion?: string } })?.nodeInfo?.kubeletVersion),
        ),
        text('internalIP', 'Internal IP', (i) => nodeAddresses(i, 'InternalIP'), undefined, true),
        text('externalIP', 'External IP', (i) => nodeAddresses(i, 'ExternalIP'), undefined, true),
        age,
      ]
    case 'namespaces': {
      // While the stats are still loading (undefined map), show '-' instead
      // of 0 so rows don't look empty before the counts arrive. Once loaded,
      // a namespace missing from the map has no objects and counts as 0;
      // that 0 is rendered muted so empty namespaces stand out at a glance.
      const countOf = (i: K8sObject, field: keyof NamespaceStats): number | undefined =>
        namespaceStats ? (namespaceStats[i.metadata?.name ?? '']?.[field] ?? 0) : undefined
      const countCol = (id: string, label: string, field: keyof NamespaceStats): Column => ({
        id,
        label,
        cell: (i) => {
          const n = countOf(i, field)
          if (n === undefined) return '-'
          return <span className={`tabular-nums ${n === 0 ? 'text-ink-3' : ''}`}>{n}</span>
        },
        sort: (i) => countOf(i, field) ?? -1,
      })
      return [
        name,
        countCol('objects', 'Objects', 'objects'),
        countCol('pods', 'Pods', 'pods'),
        status,
        age,
      ]
    }
    default:
      return [name, ns, status, age]
  }
}

/** Compare two sort keys; numbers numerically, everything else as strings. */
export function compareSort(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b))
}
