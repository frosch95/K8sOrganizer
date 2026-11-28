import type { KubeContextInfo, ResourceType } from '@shared/ipc'
import {
  type Box,
  Boxes,
  ChevronDown,
  ChevronRight,
  Database,
  Gauge,
  Layers,
  Network,
  Package,
  Server,
  Shield,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useUiStore } from '../store/ui'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Separator } from './ui/separator'

export const RESOURCE_GROUPS: {
  label: string
  icon: typeof Box
  types: { type: ResourceType; label: string }[]
}[] = [
  {
    label: 'Workloads',
    icon: Boxes,
    types: [
      { type: 'pods', label: 'Pods' },
      { type: 'deployments', label: 'Deployments' },
      { type: 'replicasets', label: 'ReplicaSets' },
      { type: 'daemonsets', label: 'DaemonSets' },
      { type: 'statefulsets', label: 'StatefulSets' },
      { type: 'jobs', label: 'Jobs' },
      { type: 'cronjobs', label: 'CronJobs' },
      { type: 'replicationcontrollers', label: 'ReplicationControllers' },
    ],
  },
  {
    label: 'Network',
    icon: Network,
    types: [
      { type: 'services', label: 'Services' },
      { type: 'ingresses', label: 'Ingresses' },
      { type: 'networkpolicies', label: 'NetworkPolicies' },
      { type: 'endpoints', label: 'Endpoints' },
    ],
  },
  {
    label: 'Config & Storage',
    icon: Database,
    types: [
      { type: 'configmaps', label: 'ConfigMaps' },
      { type: 'secrets', label: 'Secrets' },
      { type: 'serviceaccounts', label: 'ServiceAccounts' },
      { type: 'storageclasses', label: 'StorageClasses' },
      { type: 'resourcequotas', label: 'ResourceQuotas' },
      { type: 'limitranges', label: 'LimitRanges' },
      { type: 'persistentvolumeclaims', label: 'PVCs' },
    ],
  },
  {
    label: 'Cluster',
    icon: Server,
    types: [
      { type: 'nodes', label: 'Nodes' },
      { type: 'namespaces', label: 'Namespaces' },
      { type: 'persistentvolumes', label: 'PersistentVolumes' },
      { type: 'customresourcedefinitions', label: 'CRDs' },
      { type: 'certificatesigningrequests', label: 'CSRs' },
    ],
  },
  {
    label: 'RBAC',
    icon: Shield,
    types: [
      { type: 'roles', label: 'Roles' },
      { type: 'rolebindings', label: 'RoleBindings' },
      { type: 'clusterroles', label: 'ClusterRoles' },
      { type: 'clusterrolebindings', label: 'ClusterRoleBindings' },
    ],
  },
  {
    label: 'Autoscaling & Policy',
    icon: Gauge,
    types: [
      { type: 'horizontalpodautoscalers', label: 'HPAs' },
      { type: 'poddisruptionbudgets', label: 'PDBs' },
    ],
  },
]

export function Sidebar({ contexts }: { contexts: KubeContextInfo[] }) {
  const {
    connection,
    view,
    selectedResourceType,
    setSelectedContext,
    setSelectedResourceType,
    setView,
    setConnection,
  } = useUiStore()

  useEffect(() => {
    const off = window.k8sorganizer.onConnectionChanged((info) => setConnection(info))
    return off
  }, [setConnection])

  // Collapsed state per resource group; all groups start expanded.
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const toggleGroup = (label: string) =>
    setCollapsed((prev) => ({ ...prev, [label]: !prev[label] }))

  // Flat list of visible nav entries (groups + their expanded types + helm),
  // used for arrow-key navigation with a moving cursor.
  const navEntries = useMemo(() => {
    if (!connection) return []
    const entries: (
      | { kind: 'group'; key: string; label: string }
      | { kind: 'type'; key: string; type: ResourceType }
      | { kind: 'helm'; key: string }
    )[] = []
    for (const group of RESOURCE_GROUPS) {
      entries.push({ kind: 'group', key: `group:${group.label}`, label: group.label })
      if (!collapsed[group.label]) {
        for (const t of group.types)
          entries.push({ kind: 'type', key: `type:${t.type}`, type: t.type })
      }
    }
    entries.push({ kind: 'helm', key: 'helm' })
    return entries
  }, [connection, collapsed])

  const [cursor, setCursor] = useState(0)
  const entryRefs = useRef(new Map<number, HTMLElement | null>(new Map()))
  const setEntryRef = (idx: number, el: HTMLElement | null) => {
    if (el) entryRefs.current.set(idx, el)
    else entryRefs.current.delete(idx)
  }
  const entryIndex = (kind: string, key?: string) =>
    navEntries.findIndex(
      (e) => e.kind === kind && (key === undefined || e.key === `${kind}:${key}`),
    )

  // Keep the cursor entry scrolled into view.
  useEffect(() => {
    entryRefs.current.get(cursor)?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  const onNavKeyDown = (e: React.KeyboardEvent) => {
    if (navEntries.length === 0) return
    const entry = navEntries[cursor]
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setCursor((c) => {
        const next = e.key === 'ArrowDown' ? c + 1 : c - 1
        return Math.max(0, Math.min(navEntries.length - 1, next))
      })
    } else if (e.key === 'Enter' && entry) {
      e.preventDefault()
      if (entry.kind === 'group') toggleGroup(entry.label)
      else if (entry.kind === 'type') setSelectedResourceType(entry.type)
      else setView('helm')
    } else if (e.key === 'ArrowRight' && entry?.kind === 'group') {
      e.preventDefault()
      setCollapsed((prev) => ({ ...prev, [entry.label]: false }))
    } else if (e.key === 'ArrowLeft' && entry?.kind === 'group') {
      e.preventDefault()
      setCollapsed((prev) => ({ ...prev, [entry.label]: true }))
    }
  }

  const connect = async (name: string) => {
    setSelectedContext(name)
    try {
      const info = await window.k8sorganizer.connect(name)
      setConnection(info)
    } catch (err) {
      console.error('Connect failed:', err)
      setSelectedContext(null)
    }
  }

  return (
    <aside className="flex h-full w-60 flex-col border-r border-line bg-panel">
      <div className="flex items-center gap-2 px-4 py-3">
        <Layers className="h-4 w-4 text-accent" />
        <h1 className="text-sm font-semibold tracking-wide text-ink">k8sorganizer</h1>
      </div>
      <Separator />
      <div className="px-2 py-2">
        <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-ink-2">
          Clusters
        </p>
        {contexts.length === 0 && (
          <p className="px-2 py-1 text-xs text-ink-2">No contexts found in ~/.kube/config</p>
        )}
        {contexts.map((ctx) => {
          const active = connection?.contextName === ctx.name
          return (
            <Button
              key={ctx.name}
              variant="ghost"
              size="sm"
              onClick={() => void connect(ctx.name)}
              className={`w-full justify-start gap-2 ${active ? 'bg-active text-ink' : ''}`}
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${active ? 'bg-ok' : 'bg-line'}`} />
              <span className="truncate">{ctx.name}</span>
              {ctx.current && (
                <Badge variant="info" className="ml-auto">
                  current
                </Badge>
              )}
            </Button>
          )
        })}
      </div>
      <Separator />
      <nav className="flex-1 overflow-y-auto px-2 py-2">
        <div
          role="tree"
          tabIndex={0}
          aria-label="Resource navigation, arrow keys to move, enter to select, left/right to collapse groups"
          onKeyDown={onNavKeyDown}
          className="focus-visible:outline-2 focus-visible:outline-accent"
        >
          {connection &&
            RESOURCE_GROUPS.map((group) => {
              const isCollapsed = collapsed[group.label] ?? false
              const groupIdx = entryIndex('group', group.label)
              return (
                <div key={group.label} className="mt-4 first:mt-0">
                  <button
                    type="button"
                    ref={(el) => setEntryRef(groupIdx, el)}
                    tabIndex={cursor === groupIdx ? 0 : -1}
                    onClick={() => {
                      setCursor(groupIdx)
                      toggleGroup(group.label)
                    }}
                    aria-expanded={!isCollapsed}
                    className={`flex w-full cursor-pointer items-center gap-1.5 px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink hover:text-ink ${cursor === groupIdx ? 'bg-hover outline-1 -outline-offset-1 outline-accent/60' : ''}`}
                  >
                    {isCollapsed ? (
                      <ChevronRight className="h-3 w-3 shrink-0 text-ink-2" />
                    ) : (
                      <ChevronDown className="h-3 w-3 shrink-0 text-ink-2" />
                    )}
                    <group.icon className="h-3 w-3 text-ink-2" />
                    {group.label}
                  </button>
                  {!isCollapsed && (
                    <div className="ml-[13px] border-l border-line pl-1">
                      {group.types.map(({ type, label }) => {
                        const active = selectedResourceType === type && view === 'resources'
                        const idx = entryIndex('type', type)
                        return (
                          <Button
                            key={type}
                            variant="ghost"
                            size="sm"
                            ref={(el) => setEntryRef(idx, el)}
                            tabIndex={cursor === idx ? 0 : -1}
                            onClick={() => {
                              setCursor(idx)
                              setSelectedResourceType(type)
                            }}
                            className={`w-full justify-start pl-3 ${active ? 'bg-active text-ink' : ''} ${active ? 'relative before:absolute before:bottom-0 before:left-0 before:top-0 before:w-0.5 before:bg-accent' : ''} ${cursor === idx && !active ? 'bg-hover outline-1 -outline-offset-1 outline-accent/60' : ''}`}
                          >
                            {label}
                          </Button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          {connection && (
            <div className="mt-4">
              <p className="flex items-center gap-1.5 px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink">
                <Package className="h-3 w-3 text-ink-2" />
                Helm
              </p>
              <div className="ml-[13px] border-l border-line pl-1">
                <Button
                  variant="ghost"
                  size="sm"
                  ref={(el) => setEntryRef(entryIndex('helm'), el)}
                  tabIndex={cursor === entryIndex('helm') ? 0 : -1}
                  onClick={() => {
                    setCursor(entryIndex('helm'))
                    setView('helm')
                  }}
                  className={`w-full justify-start pl-3 ${view === 'helm' ? 'relative bg-active text-ink before:absolute before:bottom-0 before:left-0 before:top-0 before:w-0.5 before:bg-accent' : ''} ${cursor === entryIndex('helm') && view !== 'helm' ? 'bg-hover outline-1 -outline-offset-1 outline-accent/60' : ''}`}
                >
                  Releases
                </Button>
              </div>
            </div>
          )}
        </div>
      </nav>
    </aside>
  )
}
