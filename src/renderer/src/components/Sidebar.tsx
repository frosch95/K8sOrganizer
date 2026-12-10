import type { KubeContextInfo, ResourceType } from '@shared/ipc'
import {
  type Box,
  Boxes,
  Braces,
  ChevronDown,
  ChevronRight,
  Database,
  Gauge,
  HardDrive,
  Network,
  Package,
  Search,
  Server,
  Settings,
  Settings2,
  Shield,
  Stethoscope,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CrdEntry } from '../lib/crds'
import { useCrds } from '../lib/hooks/useCrds'
import type { FlatKey } from '../lib/i18n'
import { buildNavEntries, collapseKeyFor, isCollapsed } from '../lib/nav'
import { iconForResourceType } from '../lib/resource-icons'
import { useT } from '../store/i18n'
import { useUiStore } from '../store/ui'
import { ContextSelector } from './ContextSelector'
import { KubeConfigDialog } from './KubeConfigDialog'
import { SettingsDialog } from './SettingsDialog'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Separator } from './ui/separator'

export const RESOURCE_GROUPS: {
  label: string
  icon: typeof Box
  types: { type: ResourceType; label: string }[]
}[] = [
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
  } = useUiStore()

  // Installed CRDs become the custom-resource entries in the sidebar
  // (grouped by apiVersion, then kind). Without permission to list CRDs the
  // main process returns none.
  const crds = useCrds()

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

  const [manageOpen, setManageOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  // Collapsed state per resource group; all groups start expanded.
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const toggleGroup = (label: string) =>
    setCollapsed((prev) => ({ ...prev, [label]: !prev[label] }))

  // Resource filter. While filtering, every group is treated as expanded so
  // matches in collapsed sections are still visible and keyboard-navigable.
  const [navQuery, setNavQuery] = useState('')
  const filtering = navQuery.trim().length > 0
  const q = navQuery.trim().toLowerCase()

  const filteredGroups = useMemo(() => {
    if (!filtering) return RESOURCE_GROUPS
    return RESOURCE_GROUPS.map((g) => ({
      ...g,
      types: g.types.filter(
        (t) => t.label.toLowerCase().includes(q) || t.type.toLowerCase().includes(q),
      ),
    })).filter((g) => g.types.length > 0)
  }, [filtering, q])

  const filteredCrs = useMemo(() => {
    if (!filtering) return crByApiVersion
    return crByApiVersion
      .map(
        ([av, entries]) =>
          [
            av,
            entries.filter(
              (c) =>
                c.kind.toLowerCase().includes(q) ||
                c.plural.toLowerCase().includes(q) ||
                av.toLowerCase().includes(q),
            ),
          ] as [string, CrdEntry[]],
      )
      .filter(([, entries]) => entries.length > 0)
  }, [filtering, q, crByApiVersion])

  // The apiVersion group of the currently active custom resource is always
  // expanded so the selected item is never hidden inside a collapsed group.
  const activeCrd = crds.find((c) => c.key === selectedResourceType)
  const activeCrApiVersion = activeCrd ? `${activeCrd.group}/${activeCrd.version}` : null

  const effectiveCollapsed = useMemo(() => {
    const map: Record<string, boolean> = filtering ? { helm: false } : { ...collapsed }
    if (filtering) {
      for (const g of RESOURCE_GROUPS) map[g.label] = false
      for (const [av] of crByApiVersion) map[`cr:${av}`] = false
    }
    if (activeCrApiVersion) map[`cr:${activeCrApiVersion}`] = false
    return map
  }, [filtering, collapsed, crByApiVersion, activeCrApiVersion])

  // Flat list of visible nav entries in render order, used for arrow-key
  // navigation with a moving cursor.
  const navEntries = useMemo(
    () => (connection ? buildNavEntries(filteredGroups, effectiveCollapsed, filteredCrs) : []),
    [connection, effectiveCollapsed, filteredGroups, filteredCrs],
  )
  const helmCollapsed = isCollapsed(effectiveCollapsed, 'helm')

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
      else if (entry.kind === 'analysis') setView('analysis')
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
        <img src="./icon.png" alt="" className="h-7 w-7 shrink-0 rounded-md" aria-hidden="true" />
        <h1 className="text-sm font-semibold tracking-tight text-ink">k8sorganizer</h1>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto h-7 w-7 shrink-0"
          aria-label={t('settings.title')}
          title={t('settings.title')}
          onClick={() => setSettingsOpen(true)}
        >
          <Settings className="h-4 w-4" />
        </Button>
      </div>
      <Separator />
      <div className="px-2 py-2">
        <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-2">
          {t('sidebar.clusters')}
        </p>
        {contexts.length === 0 && (
          <p className="px-2 py-1 text-xs text-ink-2">{t('sidebar.noContexts')}</p>
        )}
        <div className="flex items-center gap-1">
          {contexts.length > 0 && (
            <div className="min-w-0 flex-1">
              <ContextSelector
                contexts={contexts}
                activeContext={connection?.contextName ?? null}
                connectingContext={connectingContext}
                connectError={connectError}
                onConnect={(name) => void connect(name)}
              />
            </div>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            aria-label={t('kubeconfig.title')}
            title={t('kubeconfig.title')}
            onClick={() => setManageOpen(true)}
          >
            <Settings2 className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        onManageKubeconfig={() => setManageOpen(true)}
      />
      <KubeConfigDialog
        open={manageOpen}
        onOpenChange={setManageOpen}
        activeContext={connection?.contextName ?? null}
      />
      <Separator />
      <nav className="flex-1 overflow-y-auto px-2 py-2">
        {connection && (
          <div className="sticky top-0 z-10 -mx-2 mb-1 bg-panel px-2 pb-1 pt-0">
            <p className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-ink-2">
              {t('sidebar.resources')}
            </p>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-ink-3" />
              <Input
                value={navQuery}
                onChange={(e) => setNavQuery(e.target.value)}
                placeholder={t('sidebar.filterResources')}
                className="h-7 pl-7"
                aria-label={t('sidebar.filterResources')}
              />
            </div>
          </div>
        )}
        <div role="tree" tabIndex={-1} aria-label={t('sidebar.navAria')} onKeyDown={onNavKeyDown}>
          {!connection && (
            <p className="px-2 py-3 text-xs leading-relaxed text-ink-3">
              {t('sidebar.browseHint')}
            </p>
          )}
          {connection &&
            filteredGroups.map((group) => {
              const groupCollapsed = isCollapsed(effectiveCollapsed, group.label)
              const groupIdx = entryIndex('group', group.label)
              return (
                <div key={group.label} className="mt-3 first:mt-0">
                  <button
                    type="button"
                    ref={(el) => setEntryRef(groupIdx, el)}
                    tabIndex={cursor === groupIdx ? 0 : -1}
                    onClick={() => {
                      updateCursor(groupIdx)
                      if (!filtering) toggleGroup(group.label)
                    }}
                    aria-expanded={!groupCollapsed}
                    className={`flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-2 hover:bg-hover hover:text-ink ${cursor === groupIdx ? 'bg-hover cursor-ring' : ''}`}
                  >
                    {groupCollapsed ? (
                      <ChevronRight className="h-3 w-3 shrink-0 text-ink-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3 shrink-0 text-ink-3" />
                    )}
                    <group.icon className="h-3.5 w-3.5 text-ink-3" />
                    <span className="truncate">{t(`sidebar.group.${group.label}` as FlatKey)}</span>
                  </button>
                  {!groupCollapsed && (
                    <div className="ml-3 border-l border-line pl-1">
                      {group.types.map(({ type, label }) => {
                        const active = selectedResourceType === type && view === 'resources'
                        const idx = entryIndex('type', type)
                        const Icon = iconForResourceType(type)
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
                            className={`w-full justify-start gap-2 pl-3 ${active ? 'bg-active text-ink active-bar' : ''} ${cursor === idx && !active ? 'bg-hover cursor-ring' : ''}`}
                          >
                            <Icon
                              className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-accent' : 'text-ink-3'}`}
                            />
                            <span className="truncate">{label}</span>
                          </Button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          {connection && (
            <div className="mt-3">
              <button
                type="button"
                ref={(el) => setEntryRef(entryIndex('helmGroup', 'helm'), el)}
                tabIndex={cursor === entryIndex('helmGroup', 'helm') ? 0 : -1}
                onClick={() => {
                  updateCursor(entryIndex('helmGroup', 'helm'))
                  if (!filtering) toggleGroup('helm')
                }}
                aria-expanded={!helmCollapsed}
                className={`flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-2 hover:bg-hover hover:text-ink ${cursor === entryIndex('helmGroup', 'helm') ? 'bg-hover cursor-ring' : ''}`}
              >
                {helmCollapsed ? (
                  <ChevronRight className="h-3 w-3 shrink-0 text-ink-3" />
                ) : (
                  <ChevronDown className="h-3 w-3 shrink-0 text-ink-3" />
                )}
                <Package className="h-3.5 w-3.5 text-ink-3" />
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
                    className={`w-full justify-start gap-2 pl-3 ${view === 'helm' ? 'bg-active text-ink active-bar' : ''} ${cursor === entryIndex('helm') && view !== 'helm' ? 'bg-hover cursor-ring' : ''}`}
                  >
                    <Package
                      className={`h-3.5 w-3.5 shrink-0 ${view === 'helm' ? 'text-accent' : 'text-ink-3'}`}
                    />
                    <span className="truncate">{t('sidebar.releases')}</span>
                  </Button>
                </div>
              )}
            </div>
          )}
          {connection && filteredCrs.length > 0 && (
            <div className="mt-3">
              <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-2">
                {t('sidebar.customResources')}
              </p>
              {filteredCrs.map(([apiVersion, entries]) => {
                const crCollapsed = isCollapsed(effectiveCollapsed, `cr:${apiVersion}`)
                const groupIdx = entryIndex('crGroup', apiVersion)
                return (
                  <div key={apiVersion}>
                    <button
                      type="button"
                      ref={(el) => setEntryRef(groupIdx, el)}
                      tabIndex={cursor === groupIdx ? 0 : -1}
                      onClick={() => {
                        updateCursor(groupIdx)
                        if (!filtering) toggleGroup(`cr:${apiVersion}`)
                      }}
                      aria-expanded={!crCollapsed}
                      className={`flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-2 hover:bg-hover hover:text-ink ${cursor === groupIdx ? 'bg-hover cursor-ring' : ''}`}
                    >
                      {crCollapsed ? (
                        <ChevronRight className="h-3 w-3 shrink-0 text-ink-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3 shrink-0 text-ink-3" />
                      )}
                      <span className="truncate font-mono normal-case tracking-normal text-ink-2">
                        {apiVersion}
                      </span>
                      <span className="ml-auto shrink-0 text-[10px] tabular text-ink-3">
                        {entries.length}
                      </span>
                    </button>
                    {!crCollapsed && (
                      <div className="ml-3 border-l border-line pl-1">
                        {entries.map((crd) => {
                          const active = selectedResourceType === crd.key && view === 'resources'
                          const idx = entryIndex('cr', `${crd.group}/${crd.version}/${crd.plural}`)
                          const Icon = iconForResourceType(crd.key)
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
                              className={`w-full justify-start gap-2 pl-3 ${active ? 'bg-active text-ink active-bar' : ''} ${cursor === idx && !active ? 'bg-hover cursor-ring' : ''}`}
                            >
                              <Icon
                                className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-accent' : 'text-ink-3'}`}
                              />
                              <span className="truncate">{crd.kind}</span>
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
            <div className="mt-3">
              <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-2">
                {t('sidebar.maintenance')}
              </p>
              <div className="ml-3 border-l border-line pl-1">
                <Button
                  variant="ghost"
                  size="sm"
                  ref={(el) => setEntryRef(entryIndex('analysis'), el)}
                  tabIndex={cursor === entryIndex('analysis') ? 0 : -1}
                  onClick={() => {
                    updateCursor(entryIndex('analysis'))
                    setView('analysis')
                  }}
                  className={`w-full justify-start gap-2 pl-3 ${view === 'analysis' ? 'bg-active text-ink active-bar' : ''} ${cursor === entryIndex('analysis') && view !== 'analysis' ? 'bg-hover cursor-ring' : ''}`}
                >
                  <Stethoscope
                    className={`h-3.5 w-3.5 shrink-0 ${view === 'analysis' ? 'text-accent' : 'text-ink-3'}`}
                  />
                  <span className="truncate">{t('sidebar.analysis')}</span>
                </Button>
              </div>
            </div>
          )}
          {connection && filtering && filteredGroups.length === 0 && filteredCrs.length === 0 && (
            <p className="px-2 py-4 text-center text-xs text-ink-2">
              {t('sidebar.noMatchingResources')}
            </p>
          )}
        </div>
      </nav>
    </aside>
  )
}
