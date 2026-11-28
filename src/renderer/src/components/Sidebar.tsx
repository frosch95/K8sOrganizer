import { formatCrKey } from '@shared/cr'
import type { KubeContextInfo, ResourceType } from '@shared/ipc'
import { useQuery } from '@tanstack/react-query'
import {
  type Box,
  Boxes,
  Braces,
  ChevronDown,
  ChevronRight,
  Database,
  Gauge,
  HardDrive,
  Layers,
  Network,
  Package,
  Server,
  Shield,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { type FlatKey } from '../lib/i18n'
import { buildNavEntries, collapseKeyFor, isCollapsed } from '../lib/nav'
import { useT } from '../store/i18n'
import { type CrdEntry, useUiStore } from '../store/ui'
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
    label: 'Config',
    icon: Database,
    types: [
      { type: 'configmaps', label: 'ConfigMaps' },
      { type: 'secrets', label: 'Secrets' },
      { type: 'serviceaccounts', label: 'ServiceAccounts' },
      { type: 'resourcequotas', label: 'ResourceQuotas' },
      { type: 'limitranges', label: 'LimitRanges' },
    ],
  },
  {
    label: 'Storage',
    icon: HardDrive,
    types: [
      { type: 'storageclasses', label: 'StorageClasses' },
      { type: 'persistentvolumeclaims', label: 'PVCs' },
      { type: 'persistentvolumes', label: 'PersistentVolumes' },
    ],
  },
  {
    label: 'Cluster',
    icon: Server,
    types: [
      { type: 'nodes', label: 'Nodes' },
      { type: 'namespaces', label: 'Namespaces' },
      { type: 'certificatesigningrequests', label: 'CSRs' },
    ],
  },
  {
    label: 'API',
    icon: Braces,
    types: [{ type: 'customresourcedefinitions', label: 'CRDs' }],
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
  const t = useT()
  const {
    connection,
    view,
    selectedResourceType,
    setSelectedContext,
    setSelectedResourceType,
    setView,
    setConnection,
    setCrds,
    crds,
  } = useUiStore()

  // Load installed CRDs once connected; they become the custom-resource
  // entries in the sidebar (grouped by apiVersion, then kind).
  const { data: crdItems } = useQuery({
    queryKey: ['crds'],
    queryFn: () => window.k8sorganizer.listResources({ resourceType: 'customresourcedefinitions' }),
    enabled: !!connection,
  })

  useEffect(() => {
    const entries: CrdEntry[] = ((crdItems ?? []) as Record<string, unknown>[]).map((crd) => {
      const spec = (crd.spec ?? {}) as {
        group?: string
        names?: { kind?: string; plural?: string }
        scope?: string
        versions?: { name?: string; storage?: boolean; served?: boolean }[]
      }
      const version =
        spec.versions?.find((v) => v.storage)?.name ?? spec.versions?.[0]?.name ?? 'v1'
      const group = spec.group ?? ''
      const plural = spec.names?.plural ?? ''
      return {
        key: formatCrKey(group, version, plural),
        group,
        version,
        plural,
        kind: spec.names?.kind ?? plural,
        scope: spec.scope ?? 'Namespaced',
      }
    })
    setCrds(entries)
  }, [crdItems, setCrds])

  // Custom resources grouped by apiVersion (group/version), then kind.
  const crByApiVersion = useMemo(() => {
    const map = new Map<string, CrdEntry[]>()
    for (const crd of crds) {
      const apiVersion = `${crd.group}/${crd.version}`
      map.set(apiVersion, [...(map.get(apiVersion) ?? []), crd])
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [crds])

  useEffect(() => {
    const off = window.k8sorganizer.onConnectionChanged((info) => setConnection(info))
    return off
  }, [setConnection])

  // Collapsed state per resource group; all groups start expanded.
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const toggleGroup = (label: string) =>
    setCollapsed((prev) => ({ ...prev, [label]: !prev[label] }))

  // Flat list of visible nav entries in render order, used for arrow-key
  // navigation with a moving cursor.
  const navEntries = useMemo(
    () => (connection ? buildNavEntries(RESOURCE_GROUPS, collapsed, crByApiVersion) : []),
    [connection, collapsed, crByApiVersion],
  )
  const helmCollapsed = isCollapsed(collapsed, 'helm')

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
      const key = collapseKeyFor(entry)
      if (key !== null) toggleGroup(key)
      else if (entry.kind === 'type') setSelectedResourceType(entry.type)
      else if (entry.kind === 'cr') setSelectedResourceType(entry.key as ResourceType)
      else setView('helm')
    } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && entry) {
      const key = collapseKeyFor(entry)
      if (key !== null) {
        e.preventDefault()
        setCollapsed((prev) => ({ ...prev, [key]: e.key === 'ArrowLeft' }))
      }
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
        <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-2">
          {t('sidebar.clusters')}
        </p>
        {contexts.length === 0 && (
          <p className="px-2 py-1 text-xs text-ink-2">{t('sidebar.noContexts')}</p>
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
                  {t('sidebar.current')}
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
          aria-label={t('sidebar.navAria')}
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
                    className={`flex w-full cursor-pointer items-center gap-1.5 px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink hover:text-ink ${cursor === groupIdx ? 'bg-hover outline-1 -outline-offset-1 outline-accent/60' : ''}`}
                  >
                    {isCollapsed ? (
                      <ChevronRight className="h-3 w-3 shrink-0 text-ink-2" />
                    ) : (
                      <ChevronDown className="h-3 w-3 shrink-0 text-ink-2" />
                    )}
                    <group.icon className="h-3 w-3 text-ink-2" />
                    {t(`sidebar.group.${group.label}` as FlatKey)}
                  </button>
                  {!isCollapsed && (
                    <div className="ml-3 border-l border-line pl-1">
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
          {connection && crByApiVersion.length > 0 && (
            <div className="mt-4">
              <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink">
                {t('sidebar.customResources')}
              </p>
              {crByApiVersion.map(([apiVersion, entries]) => {
                const crCollapsed = isCollapsed(collapsed, `cr:${apiVersion}`)
                const groupIdx = entryIndex('crGroup', apiVersion)
                return (
                  <div key={apiVersion}>
                    <button
                      type="button"
                      ref={(el) => setEntryRef(groupIdx, el)}
                      tabIndex={cursor === groupIdx ? 0 : -1}
                      onClick={() => {
                        setCursor(groupIdx)
                        toggleGroup(`cr:${apiVersion}`)
                      }}
                      aria-expanded={!crCollapsed}
                      className={`flex w-full cursor-pointer items-center gap-1.5 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-2 hover:text-ink ${cursor === groupIdx ? 'bg-hover outline-1 -outline-offset-1 outline-accent/60' : ''}`}
                    >
                      {crCollapsed ? (
                        <ChevronRight className="h-3 w-3 shrink-0" />
                      ) : (
                        <ChevronDown className="h-3 w-3 shrink-0" />
                      )}
                      {apiVersion}
                    </button>
                    {!crCollapsed && (
                      <div className="ml-3 border-l border-line pl-1">
                        {entries.map((crd) => {
                          const active = selectedResourceType === crd.key && view === 'resources'
                          const idx = entryIndex('cr', `${crd.group}/${crd.version}/${crd.plural}`)
                          return (
                            <Button
                              key={crd.key}
                              variant="ghost"
                              size="sm"
                              ref={(el) => setEntryRef(idx, el)}
                              tabIndex={cursor === idx ? 0 : -1}
                              onClick={() => {
                                setCursor(idx)
                                setSelectedResourceType(crd.key as ResourceType)
                              }}
                              className={`w-full justify-start pl-3 ${active ? 'bg-active text-ink' : ''} ${active ? 'relative before:absolute before:bottom-0 before:left-0 before:top-0 before:w-0.5 before:bg-accent' : ''} ${cursor === idx && !active ? 'bg-hover outline-1 -outline-offset-1 outline-accent/60' : ''}`}
                            >
                              {crd.kind}
                            </Button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          {connection && (
            <div className="mt-4">
              <button
                type="button"
                ref={(el) => setEntryRef(entryIndex('helmGroup', 'helm'), el)}
                tabIndex={cursor === entryIndex('helmGroup', 'helm') ? 0 : -1}
                onClick={() => {
                  setCursor(entryIndex('helmGroup', 'helm'))
                  toggleGroup('helm')
                }}
                aria-expanded={!helmCollapsed}
                className={`flex w-full cursor-pointer items-center gap-1.5 px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink hover:text-ink ${cursor === entryIndex('helmGroup', 'helm') ? 'bg-hover outline-1 -outline-offset-1 outline-accent/60' : ''}`}
              >
                {helmCollapsed ? (
                  <ChevronRight className="h-3 w-3 shrink-0 text-ink-2" />
                ) : (
                  <ChevronDown className="h-3 w-3 shrink-0 text-ink-2" />
                )}
                <Package className="h-3 w-3 text-ink-2" />
                {t('sidebar.helm')}
              </button>
              {!helmCollapsed && (
                <div className="ml-3 border-l border-line pl-1">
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
                    {t('sidebar.releases')}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </nav>
    </aside>
  )
}
