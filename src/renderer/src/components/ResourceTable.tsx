import { isCrKey } from '@shared/cr'
import type { ResourceQuery } from '@shared/ipc'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Inbox, Plus, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { filterResources } from '../lib/filter'
import { useT } from '../store/i18n'
import { tabKey, useUiStore } from '../store/ui'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { EmptyState } from './ui/empty-state'
import { Input } from './ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

/** Resource types that are not namespaced; the namespace filter does not apply to them. */
const CLUSTER_SCOPED_TYPES: ReadonlySet<string> = new Set([
  'nodes',
  'namespaces',
  'persistentvolumes',
  'storageclasses',
  'clusterroles',
  'clusterrolebindings',
  'customresourcedefinitions',
  'certificatesigningrequests',
])

interface K8sObject {
  metadata?: { name?: string; namespace?: string; creationTimestamp?: string }
  status?: Record<string, unknown>
  spec?: Record<string, unknown>
}

type BadgeVariant = 'ok' | 'warn' | 'error' | 'info' | 'neutral'

function statusBadge(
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

function columnsFor(resourceType: string): string[] {
  switch (resourceType) {
    case 'pods':
      return ['Name', 'Namespace', 'Status', 'Node', 'Age']
    case 'deployments':
      return ['Name', 'Namespace', 'Ready', 'Up-to-date', 'Available', 'Status', 'Age']
    case 'replicasets':
      return ['Name', 'Namespace', 'Ready', 'Available', 'Status', 'Age']
    case 'daemonsets':
      return ['Name', 'Namespace', 'Desired', 'Ready', 'Available', 'Status', 'Age']
    case 'statefulsets':
    case 'replicationcontrollers':
      return ['Name', 'Namespace', 'Ready', 'Available', 'Status', 'Age']
    case 'jobs':
      return ['Name', 'Namespace', 'Completions', 'Status', 'Age']
    case 'cronjobs':
      return ['Name', 'Namespace', 'Schedule', 'Suspend', 'Active', 'Last Schedule', 'Age']
    case 'ingresses':
      return ['Name', 'Namespace', 'Class', 'Hosts', 'Address', 'Age']
    case 'networkpolicies':
      return ['Name', 'Namespace', 'Pod Selector', 'Age']
    case 'endpoints':
      return ['Name', 'Namespace', 'Endpoints', 'Ports', 'Age']
    case 'serviceaccounts':
      return ['Name', 'Namespace', 'Secrets', 'Age']
    case 'persistentvolumes':
      return ['Name', 'Capacity', 'Access Modes', 'Status', 'Claim', 'Age']
    case 'storageclasses':
      return ['Name', 'Provisioner', 'Reclaim Policy', 'Volume Binding Mode', 'Age']
    case 'resourcequotas':
    case 'limitranges':
    case 'roles':
    case 'rolebindings':
      return ['Name', 'Namespace', 'Age']
    case 'clusterroles':
    case 'clusterrolebindings':
      return ['Name', 'Age']
    case 'horizontalpodautoscalers':
      return ['Name', 'Namespace', 'Reference', 'MinPods', 'MaxPods', 'Replicas', 'Age']
    case 'poddisruptionbudgets':
      return ['Name', 'Namespace', 'Min Available', 'Max Unavailable', 'Allowed Disruptions', 'Age']
    case 'customresourcedefinitions':
      return ['Name', 'Group', 'Versions', 'Age']
    case 'certificatesigningrequests':
      return ['Name', 'Signer', 'Status', 'Age']
    case 'services':
      return ['Name', 'Namespace', 'Type', 'Cluster IP', 'Ports', 'Status', 'Age']
    case 'nodes':
      return ['Name', 'Status', 'Roles', 'Version', 'Age']
    case 'namespaces':
      return ['Name', 'Status', 'Age']
    default:
      return ['Name', 'Namespace', 'Status', 'Age']
  }
}

function rowFor(resourceType: string, item: K8sObject): string[] {
  const name = item.metadata?.name ?? ''
  const ns = item.metadata?.namespace ?? '-'
  const age = item.metadata?.creationTimestamp
    ? `${String(
        Math.floor((Date.now() - new Date(item.metadata.creationTimestamp).getTime()) / 60000),
      )}m`
    : '-'
  switch (resourceType) {
    case 'pods': {
      const node = (item.spec as { nodeName?: string } | undefined)?.nodeName ?? '-'
      return [name, ns, 'STATUS', node, age]
    }
    case 'deployments': {
      const s = item.status ?? {}
      return [
        name,
        ns,
        `${s.readyReplicas ?? 0}/${s.replicas ?? 0}`,
        String(s.updatedReplicas ?? 0),
        String(s.availableReplicas ?? 0),
        'STATUS',
        age,
      ]
    }
    case 'replicasets': {
      const s = item.status ?? {}
      return [
        name,
        ns,
        `${s.readyReplicas ?? 0}/${s.replicas ?? 0}`,
        String(s.availableReplicas ?? 0),
        'STATUS',
        age,
      ]
    }
    case 'statefulsets':
    case 'replicationcontrollers': {
      const s = item.status ?? {}
      return [
        name,
        ns,
        `${s.readyReplicas ?? 0}/${s.replicas ?? 0}`,
        String(s.availableReplicas ?? 0),
        'STATUS',
        age,
      ]
    }
    case 'jobs': {
      const s = item.status ?? {}
      const completions = (item.spec as { completions?: number } | undefined)?.completions ?? 1
      return [name, ns, `${s.succeeded ?? 0}/${completions}`, 'STATUS', age]
    }
    case 'cronjobs': {
      const spec = item.spec ?? {}
      const s = item.status ?? {}
      const active = (s.active as unknown[] | undefined)?.length ?? 0
      const lastSchedule = (s.lastScheduleTime as string | undefined)
        ? new Date(s.lastScheduleTime as string).toLocaleString()
        : '-'
      return [
        name,
        ns,
        String(spec.schedule ?? '-'),
        spec.suspend ? 'True' : 'False',
        String(active),
        lastSchedule,
        age,
      ]
    }
    case 'ingresses': {
      const spec = item.spec ?? {}
      const rules = (spec.rules as { host?: string }[] | undefined) ?? []
      const lb =
        (
          item.status as
            | { loadBalancer?: { ingress?: { hostname?: string; ip?: string }[] } }
            | undefined
        )?.loadBalancer?.ingress ?? []
      const address =
        lb
          .map((i) => i.hostname ?? i.ip ?? '')
          .filter(Boolean)
          .join(',') || '-'
      return [
        name,
        ns,
        String(spec.ingressClassName ?? '-'),
        rules.map((r) => r.host ?? '*').join(',') || '*',
        address,
        age,
      ]
    }
    case 'networkpolicies': {
      const spec = item.spec ?? {}
      const labels =
        (spec.podSelector as { matchLabels?: Record<string, string> } | undefined)?.matchLabels ??
        {}
      const selector = Object.entries(labels)
        .map(([k, v]) => `${k}=${v}`)
        .join(',')
      return [name, ns, selector || '<all>', age]
    }
    case 'endpoints': {
      const subsets = (item.status as { subsets?: unknown[] } | undefined)?.subsets ?? []
      const addresses: string[] = []
      const ports: string[] = []
      for (const subset of subsets) {
        const s = subset as {
          addresses?: { ip?: string }[]
          ports?: { port?: number; protocol?: string }[]
        }
        for (const a of s.addresses ?? []) if (a.ip) addresses.push(a.ip)
        for (const p of s.ports ?? []) if (p.port) ports.push(`${p.port}/${p.protocol ?? 'TCP'}`)
      }
      return [name, ns, addresses.join(',') || '<none>', ports.join(',') || '-', age]
    }
    case 'serviceaccounts': {
      const secrets = (item.status as { secrets?: unknown[] } | undefined)?.secrets ?? []
      return [name, ns, String(secrets.length), age]
    }
    case 'persistentvolumes': {
      const spec = item.spec ?? {}
      const capacity = (spec.capacity as Record<string, string> | undefined)?.storage ?? '-'
      const modes = (spec.accessModes as string[] | undefined)?.join(',') ?? '-'
      const claim = (spec.claimRef as { name?: string } | undefined)?.name ?? '-'
      return [name, capacity, modes, 'STATUS', claim, age]
    }
    case 'storageclasses': {
      const spec = item.spec ?? {}
      return [
        name,
        String(spec.provisioner ?? '-'),
        String(spec.reclaimPolicy ?? '-'),
        String(spec.volumeBindingMode ?? '-'),
        age,
      ]
    }
    case 'resourcequotas':
    case 'limitranges':
    case 'roles':
    case 'rolebindings': {
      return [name, ns, age]
    }
    case 'clusterroles':
    case 'clusterrolebindings': {
      return [name, age]
    }
    case 'horizontalpodautoscalers': {
      const spec = item.spec ?? {}
      const target = spec.scaleTargetRef as { kind?: string; name?: string } | undefined
      const s = item.status ?? {}
      return [
        name,
        ns,
        target ? `${target.kind}/${target.name}` : '-',
        String(spec.minReplicas ?? 1),
        String(spec.maxReplicas ?? 1),
        String(s.currentReplicas ?? 0),
        age,
      ]
    }
    case 'poddisruptionbudgets': {
      const spec = item.spec ?? {}
      const s = item.status ?? {}
      return [
        name,
        ns,
        String(spec.minAvailable ?? '-'),
        String(spec.maxUnavailable ?? '-'),
        String(s.disruptionsAllowed ?? 0),
        age,
      ]
    }
    case 'customresourcedefinitions': {
      const spec = item.spec ?? {}
      const versions = (spec.versions as { name?: string }[] | undefined) ?? []
      return [
        name,
        String(spec.group ?? '-'),
        versions.map((v) => v.name ?? '').join(',') || '-',
        age,
      ]
    }
    case 'certificatesigningrequests': {
      const spec = item.spec ?? {}
      return [name, String(spec.signerName ?? '-'), 'STATUS', age]
    }
    case 'daemonsets': {
      const s = item.status ?? {}
      return [
        name,
        ns,
        String(s.desiredNumberScheduled ?? 0),
        String(s.numberReady ?? 0),
        String(s.numberAvailable ?? 0),
        'STATUS',
        age,
      ]
    }
    case 'services': {
      const s = item.spec ?? {}
      return [
        name,
        ns,
        String(s.type ?? 'ClusterIP'),
        String(s.clusterIP ?? '-'),
        String(s.ports ?? '-'),
        'STATUS',
        age,
      ]
    }
    case 'nodes': {
      const roles = (item.metadata as { labels?: Record<string, string> } | undefined)?.labels ?? {}
      return [
        name,
        'STATUS',
        Object.keys(roles)
          .filter((k) => k.startsWith('node-role.kubernetes.io/'))
          .join(',') || '-',
        (item.status as { nodeInfo?: { kubeletVersion?: string } } | undefined)?.nodeInfo
          ?.kubeletVersion ?? '-',
        age,
      ]
    }
    case 'namespaces': {
      return [name, 'STATUS', age]
    }
    default:
      return [name, ns, 'STATUS', age]
  }
}

export function ResourceTable() {
  const t = useT()
  const {
    connection,
    selectedResourceType,
    selectedNamespace,
    activeTab,
    openResource,
    startDraft,
    crds,
  } = useUiStore()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [namespaceFilter, setNamespaceFilter] = useState<string[]>([])
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>())
  // Keyboard cursor for arrow-key navigation through the rows.
  const [cursor, setCursor] = useState<number | null>(null)

  // Keep the row of the resource shown in the detail view scrolled into view.
  useEffect(() => {
    if (!activeTab) return
    rowRefs.current.get(tabKey(activeTab))?.scrollIntoView({ block: 'nearest' })
  }, [activeTab])

  const query: ResourceQuery = useMemo(
    () => ({ resourceType: selectedResourceType, namespace: selectedNamespace ?? undefined }),
    [selectedResourceType, selectedNamespace],
  )

  const { data, error, isLoading } = useQuery({
    queryKey: ['resources', query],
    queryFn: () => window.k8sorganizer.listResources(query),
    enabled: !!connection,
  })

  const { data: namespaces } = useQuery({
    queryKey: ['namespaces'],
    queryFn: () => window.k8sorganizer.listNamespaces(),
    enabled: !!connection,
  })

  // Filters are per resource type: reset them when the view changes
  // (state adjustment during render, per React's recommended pattern).
  const [lastResourceType, setLastResourceType] = useState(selectedResourceType)
  if (lastResourceType !== selectedResourceType) {
    setLastResourceType(selectedResourceType)
    setSearch('')
    setNamespaceFilter([])
    setCursor(null)
  }

  const toggleNamespace = (ns: string) =>
    setNamespaceFilter((prev) => (prev.includes(ns) ? prev.filter((n) => n !== ns) : [...prev, ns]))

  useEffect(() => {
    if (!connection) return
    window.k8sorganizer.startWatch(query)
    const off = window.k8sorganizer.onResourcesChanged((payload) => {
      if (payload.resourceType !== selectedResourceType) return
      // TanStack Query cache is updated via queryClient in App; here we just trigger refetch
      window.dispatchEvent(new CustomEvent('k8s:refresh'))
      if (payload.resourceType === 'namespaces') {
        queryClient.invalidateQueries({ queryKey: ['namespaces'] })
      }
      // The watch payload carries the full fresh snapshot: close tabs whose
      // resource no longer exists in the cluster (e.g. deleted externally).
      const items = payload.items as K8sObject[]
      const present = new Set(
        items.map((i) => `${i.metadata?.namespace ?? ''}/${i.metadata?.name ?? ''}`),
      )
      const { tabs, closeTab } = useUiStore.getState()
      for (const tab of tabs) {
        if (!present.has(tabKey(tab))) closeTab(tab)
      }
    })
    return () => {
      off()
      window.k8sorganizer.stopWatch()
    }
  }, [connection, selectedResourceType, query, queryClient])

  const items = (data ?? []) as K8sObject[]
  const filtered = useMemo(
    () => filterResources(items, search, namespaceFilter),
    [items, search, namespaceFilter],
  )

  // Keep the cursor row scrolled into view.
  useEffect(() => {
    if (cursor === null) return
    const item = filtered[cursor]
    if (!item) return
    const key = `${item.metadata?.namespace ?? ''}/${item.metadata?.name ?? ''}`
    rowRefs.current.get(key)?.scrollIntoView({ block: 'nearest' })
  }, [cursor, filtered])

  const onTableKeyDown = (e: React.KeyboardEvent) => {
    if (filtered.length === 0) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setCursor((c) => {
        const next = e.key === 'ArrowDown' ? (c ?? -1) + 1 : (c ?? filtered.length) - 1
        return Math.max(0, Math.min(filtered.length - 1, next))
      })
    } else if (e.key === 'Enter' && cursor !== null && filtered[cursor]) {
      const item = filtered[cursor]
      openResource({ namespace: item.metadata?.namespace, name: item.metadata?.name ?? '' })
    }
  }

  const columns = columnsFor(selectedResourceType)
  // Custom resources are cluster-scoped when their CRD says so.
  const activeCrd = isCrKey(selectedResourceType)
    ? crds.find((c) => c.key === selectedResourceType)
    : undefined
  const isClusterScoped =
    CLUSTER_SCOPED_TYPES.has(selectedResourceType) || activeCrd?.scope === 'Cluster'
  const showNamespaceFilter = !isClusterScoped

  if (!connection) {
    return (
      <EmptyState
        icon={Inbox}
        title={t('table.notConnected')}
        description={t('table.notConnectedDesc')}
      />
    )
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        <h2 className="text-sm font-semibold capitalize text-ink">
          {activeCrd ? `${activeCrd.kind}s` : selectedResourceType}
        </h2>
        {selectedNamespace && (
          <Badge variant="info">{t('table.nsBadge', { ns: selectedNamespace })}</Badge>
        )}
        {selectedResourceType !== 'nodes' && !isCrKey(selectedResourceType) && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="ml-auto h-6 w-6"
                onClick={() => startDraft()}
                aria-label={t('table.newResource', { type: selectedResourceType })}
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('table.newResource', { type: selectedResourceType })}</TooltipContent>
          </Tooltip>
        )}
      </div>
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        <div className="relative w-60">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('table.filterByName')}
            aria-label={t('table.filterByName')}
            className="pl-7 pr-6"
          />
          {search && (
            <button
              type="button"
              aria-label={t('table.clearNameFilter')}
              onClick={() => setSearch('')}
              className="absolute right-1 top-1/2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-ink-2 hover:bg-hover hover:text-ink"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        {showNamespaceFilter && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={t('table.filterByNamespace')}
                className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-line bg-panel px-2 text-xs text-ink hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
              >
                <span className="max-w-48 truncate">
                  {namespaceFilter.length === 0
                    ? t('table.allNamespaces')
                    : namespaceFilter.length === 1
                      ? namespaceFilter[0]
                      : t('table.nNamespaces', { count: namespaceFilter.length })}
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-2" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>{t('table.namespaces')}</DropdownMenuLabel>
              <DropdownMenuCheckboxItem
                checked={namespaceFilter.length === 0}
                onCheckedChange={() => setNamespaceFilter([])}
              >
                {t('table.allNamespaces')}
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              {(namespaces ?? []).map((ns) => (
                <DropdownMenuCheckboxItem
                  key={ns}
                  checked={namespaceFilter.includes(ns)}
                  onCheckedChange={() => toggleNamespace(ns)}
                >
                  {ns}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <span className="ml-auto text-xs text-ink-2 tabular">
          {filtered.length === items.length
            ? t('table.items', { count: items.length })
            : t('table.itemsFiltered', { shown: filtered.length, total: items.length })}
        </span>
      </div>
      {isLoading && <p className="p-4 text-xs text-ink-2">{t('common.loading')}</p>}
      {error && (
        <p className="p-4 text-xs text-error">{t('common.error', { message: (error as Error).message })}</p>
      )}
      <div className="flex-1 overflow-auto">
        {filtered.length === 0 && !isLoading ? (
          <EmptyState
            icon={Inbox}
            title={items.length === 0 ? t('table.noResources') : t('table.noMatches')}
            description={
              items.length === 0
                ? t('table.noResourcesDesc', { type: selectedResourceType })
                : t('table.noMatchesDesc')
            }
          />
        ) : (
          <Table
            tabIndex={0}
            role="grid"
            aria-label={t('table.tableAria', { type: selectedResourceType })}
            onKeyDown={onTableKeyDown}
            className="focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2"
          >
            <TableHeader>
              <tr>
                {columns.map((c) => (
                  <TableHead key={c}>{c}</TableHead>
                ))}
              </tr>
            </TableHeader>
            <TableBody>
              {filtered.map((item, i) => {
                const row = rowFor(selectedResourceType, item)
                const status = statusBadge(selectedResourceType, item)
                const key = `${item.metadata?.namespace ?? ''}/${item.metadata?.name ?? ''}`
                const isActiveTab = activeTab !== null && tabKey(activeTab) === key
                return (
                  <TableRow
                    key={key}
                    ref={(el) => {
                      if (el) rowRefs.current.set(key, el)
                      else rowRefs.current.delete(key)
                    }}
                    onClick={() => {
                      setCursor(i)
                      openResource({
                        namespace: item.metadata?.namespace,
                        name: item.metadata?.name ?? '',
                      })
                    }}
                    className={`${isActiveTab ? 'bg-active' : ''} ${!isActiveTab && cursor === i ? 'bg-hover' : ''} ${cursor === i ? 'outline-1 -outline-offset-1 outline-accent/60' : ''}`}
                  >
                    {row.map((cell, i) => (
                      <TableCell
                        key={columns[i]}
                        className={
                          i === 0 && isActiveTab
                            ? 'relative before:absolute before:bottom-0 before:left-0 before:top-0 before:w-0.5 before:bg-accent'
                            : undefined
                        }
                      >
                        {cell === 'STATUS' ? (
                          <Badge variant={status.variant}>{status.label}</Badge>
                        ) : (
                          cell
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  )
}
