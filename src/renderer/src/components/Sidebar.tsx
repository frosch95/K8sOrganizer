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
  Loader2,
  Network,
  Package,
  Server,
  Shield,
  WifiOff,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FlatKey } from '../lib/i18n'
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
    label: 'Scaling',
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
    connectingContext,
    connectError,
    setSelectedContext,
    setSelectedResourceType,
    setView,
    setConnection,
    setConnectingContext,
    setConnectError,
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
  const cursorRef = useRef(0)
  const updateCursor = (idx: number) => {
    cursorRef.current = idx
    setCursor(idx)
  }
  const entryRefs = useRef(new Map<number, HTMLElement | null>(new Map()))
  const setEntryRef = (idx: number, el: HTMLElement | null) => {
    if (el) entryRefs.current.set(idx, el)
    else entryRefs.current.delete(idx)
  }
  const focusEntry = (idx: number) => {
    entryRefs.current.get(idx)?.focus({ preventScroll: true })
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
    // Use the ref, not the rendered state, so repeated keydown events that
    // arrive before a re-render still advance one entry at a time.
    const idx = cursorRef.current
    const entry = navEntries[idx]

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next =
        e.key === 'ArrowDown' ? Math.min(navEntries.length - 1, idx + 1) : Math.max(0, idx - 1)
      updateCursor(next)
      focusEntry(next)
      return
    }

    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && entry) {
      const key = collapseKeyFor(entry)
      if (key !== null) {
        e.preventDefault()
        setCollapsed((prev) => ({ ...prev, [key]: e.key === 'ArrowLeft' }))
        focusEntry(idx)
      }
      return
    }

    if (e.key === 'Enter' && entry) {
      e.preventDefault()
      const key = collapseKeyFor(entry)
      if (key !== null) toggleGroup(key)
      else if (entry.kind === 'type') setSelectedResourceType(entry.type)
      else if (entry.kind === 'cr') setSelectedResourceType(entry.key as ResourceType)
      else setView('helm')
      focusEntry(idx)
    }
  }

  const connect = async (name: string) => {
    setSelectedContext(name)
    setConnectError(null)
    setConnectingContext(name)
    try {
      const info = await window.k8sorganizer.connect(name)
      setConnection(info)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setConnectError({ context: name, message })
      setSelectedContext(null)
    } finally {
      setConnectingContext(null)
    }
  }

  return (
    <aside className="flex h-full w-60 flex-col border-r border-line bg-panel">
      <div className="flex items-center gap-2.5 px-4 py-3">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent/15 text-accent">
          <Layers className="h-4 w-4" />
        </div>
        <h1 className="text-sm font-semibold tracking-tight text-ink">k8sorganizer</h1>
      </div>
      <Separator />
      <div className="px-2 py-2">
        <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-3">
          {t('sidebar.clusters')}
        </p>
        {contexts.length === 0 && (
          <p className="px-2 py-1 text-xs text-ink-2">{t('sidebar.noContexts')}</p>
        )}
        {contexts.map((ctx) => {
          const active = connection?.contextName === ctx.name
          const isConnecting = connectingContext === ctx.name
          const failed = connectError?.context === ctx.name
          return (
            <div key={ctx.name}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void connect(ctx.name)}
                disabled={isConnecting}
                className={`w-full justify-start gap-2 ${active ? 'bg-active text-ink active-bar' : ''}`}
              >
                {isConnecting ? (
                  <Loader2 className="h-2 w-2 shrink-0 animate-spin text-accent" />
                ) : (
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${active ? 'bg-ok' : failed ? 'bg-error' : 'bg-ink-3'}`}
                  />
                )}
                <span className="truncate">{ctx.name}</span>
                {isConnecting && (
                  <span className="ml-auto text-[10px] text-ink-3">{t('sidebar.connecting')}</span>
                )}
                {!isConnecting && ctx.current && (
                  <Badge variant="info" className="ml-auto">
                    {t('sidebar.current')}
                  </Badge>
                )}
              </Button>
              {failed && (
                <div className="mx-2 mb-1 flex items-center gap-1.5 rounded-md bg-error/10 px-2 py-1 text-[11px] text-error ring-1 ring-inset ring-error/25">
                  <WifiOff className="h-3 w-3 shrink-0" />
                  <span className="truncate">{t('sidebar.connectFailed')}</span>
                  <button
                    type="button"
                    onClick={() => void connect(ctx.name)}
                    className="ml-auto shrink-0 rounded px-1 py-0.5 font-medium underline-offset-2 hover:underline"
                  >
                    {t('sidebar.retry')}
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <Separator />
      <nav className="flex-1 overflow-y-auto px-2 py-2">
        <div role="tree" tabIndex={-1} aria-label={t('sidebar.navAria')} onKeyDown={onNavKeyDown}>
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
                      updateCursor(groupIdx)
                      toggleGroup(group.label)
                    }}
                    aria-expanded={!isCollapsed}
                    className={`flex w-full cursor-pointer items-center gap-1.5 px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-2 hover:text-ink ${cursor === groupIdx ? 'bg-hover cursor-ring' : ''}`}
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
                              updateCursor(idx)
                              setSelectedResourceType(type)
                            }}
                            className={`w-full justify-start pl-3 ${active ? 'bg-active text-ink active-bar' : ''} ${cursor === idx && !active ? 'bg-hover cursor-ring' : ''}`}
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
              <button
                type="button"
                ref={(el) => setEntryRef(entryIndex('helmGroup', 'helm'), el)}
                tabIndex={cursor === entryIndex('helmGroup', 'helm') ? 0 : -1}
                onClick={() => {
                  updateCursor(entryIndex('helmGroup', 'helm'))
                  toggleGroup('helm')
                }}
                aria-expanded={!helmCollapsed}
                className={`flex w-full cursor-pointer items-center gap-1.5 px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-2 hover:text-ink ${cursor === entryIndex('helmGroup', 'helm') ? 'bg-hover cursor-ring' : ''}`}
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
                      updateCursor(entryIndex('helm'))
                      setView('helm')
                    }}
                    className={`w-full justify-start pl-3 ${view === 'helm' ? 'bg-active text-ink active-bar' : ''} ${cursor === entryIndex('helm') && view !== 'helm' ? 'bg-hover cursor-ring' : ''}`}
                  >
                    {t('sidebar.releases')}
                  </Button>
                </div>
              )}
            </div>
          )}
          {connection && crByApiVersion.length > 0 && (
            <div className="mt-4">
              <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-3">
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
                        updateCursor(groupIdx)
                        toggleGroup(`cr:${apiVersion}`)
                      }}
                      aria-expanded={!crCollapsed}
                      className={`flex w-full cursor-pointer items-center gap-1.5 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-2 hover:text-ink ${cursor === groupIdx ? 'bg-hover cursor-ring' : ''}`}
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
                                updateCursor(idx)
                                setSelectedResourceType(crd.key as ResourceType)
                              }}
                              className={`w-full justify-start pl-3 ${active ? 'bg-active text-ink active-bar' : ''} ${cursor === idx && !active ? 'bg-hover cursor-ring' : ''}`}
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
        </div>
      </nav>
    </aside>
  )
}
