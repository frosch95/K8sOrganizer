import type { HelmReleaseRef, ResourceTab } from '../store/ui'
import { getTableState, sanitizeTable, setTableState, type TableViewState } from './settings'

/**
 * UI state remembered per kubeconfig context, so switching clusters back and
 * forth returns to each cluster exactly as it was left. Persisted in its own
 * localStorage key (survives restarts). Port forwards are not stored here:
 * they keep running in the main process across cluster switches.
 */
export const CLUSTER_STATE_STORAGE_KEY = 'k8sorganizer-cluster-state'

/** Most detail tabs a cluster view can hold (same limit as the UI store). */
const MAX_TABS = 10

/** Which view was open and which detail tabs. */
export interface ClusterView {
  view: 'resources' | 'helm' | 'analysis'
  resourceType: string
  tabs: ResourceTab[]
  /** tabKey of the active tab. */
  activeTab: string | null
  helmRelease: HelmReleaseRef | null
}

export interface ClusterState {
  /** Sort + visible columns per resource type. */
  table: Record<string, TableViewState>
  /** Name search per view (resource type or the Helm list). */
  search: Record<string, string>
  /** Namespace filter, shared by all views of the cluster (empty = all). */
  namespaces: string[]
  view: ClusterView | null
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const optString = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)

const stringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((n): n is string => typeof n === 'string') : []

function sanitizeSearch(v: unknown): Record<string, string> {
  if (!isObject(v)) return {}
  const out: Record<string, string> = {}
  for (const [type, search] of Object.entries(v)) {
    if (typeof search === 'string' && search) out[type] = search
  }
  return out
}

/**
 * Older versions stored { search, namespaces } per view under "filters".
 * Their searches carry over; the namespaces of the view that was open
 * become the cluster's namespace filter.
 */
function migrateFilters(
  filters: unknown,
  view: ClusterView | null,
): { search: Record<string, string>; namespaces: string[] } {
  if (!isObject(filters)) return { search: {}, namespaces: [] }
  const search: Record<string, string> = {}
  for (const [type, f] of Object.entries(filters)) {
    if (isObject(f) && typeof f.search === 'string' && f.search) search[type] = f.search
  }
  const openView = view?.view === 'helm' ? 'helm-releases' : view?.resourceType
  const open = openView ? filters[openView] : undefined
  return { search, namespaces: isObject(open) ? stringList(open.namespaces) : [] }
}

function sanitizeView(v: unknown): ClusterView | null {
  if (!isObject(v)) return null
  const tabs: ResourceTab[] = []
  if (Array.isArray(v.tabs)) {
    for (const t of v.tabs) {
      if (!isObject(t) || typeof t.name !== 'string' || !t.name) continue
      tabs.push({
        name: t.name,
        namespace: optString(t.namespace),
        container: optString(t.container),
      })
    }
  }
  const helm = isObject(v.helmRelease) ? v.helmRelease : null
  return {
    view: v.view === 'helm' || v.view === 'analysis' ? v.view : 'resources',
    resourceType: optString(v.resourceType) ?? 'pods',
    tabs: tabs.slice(-MAX_TABS),
    activeTab: optString(v.activeTab) ?? null,
    helmRelease:
      helm && typeof helm.name === 'string' && typeof helm.namespace === 'string'
        ? { name: helm.name, namespace: helm.namespace }
        : null,
  }
}

/** Parses the stored per-cluster state, dropping anything malformed. */
export function parseClusterStates(raw: string | null): Record<string, ClusterState> {
  let parsed: unknown
  try {
    parsed = raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
  if (!isObject(parsed)) return {}
  const out: Record<string, ClusterState> = {}
  for (const [context, s] of Object.entries(parsed)) {
    if (!isObject(s)) continue
    const view = sanitizeView(s.view)
    const legacy = 'search' in s || 'namespaces' in s ? null : migrateFilters(s.filters, view)
    out[context] = {
      table: sanitizeTable(s.table),
      search: legacy ? legacy.search : sanitizeSearch(s.search),
      namespaces: legacy ? legacy.namespaces : stringList(s.namespaces),
      view,
    }
  }
  return out
}

function load(): Record<string, ClusterState> {
  try {
    return parseClusterStates(localStorage.getItem(CLUSTER_STATE_STORAGE_KEY))
  } catch {
    return {}
  }
}

function update(context: string, patch: (s: ClusterState) => ClusterState): void {
  const all = load()
  all[context] = patch(all[context] ?? { table: {}, search: {}, namespaces: [], view: null })
  try {
    localStorage.setItem(CLUSTER_STATE_STORAGE_KEY, JSON.stringify(all))
  } catch {
    // storage unavailable — ignore
  }
}

/**
 * Sort + columns of a resource type in a cluster. Falls back to the
 * cluster-independent setting (what was stored before this was per
 * cluster), so existing preferences carry over to every cluster.
 */
export function getClusterTableState(context: string | null, type: string): TableViewState {
  if (!context) return getTableState(type)
  return load()[context]?.table[type] ?? getTableState(type)
}

export function setClusterTableState(
  context: string | null,
  type: string,
  state: TableViewState,
): void {
  if (!context) {
    setTableState(type, state)
    return
  }
  update(context, (s) => ({ ...s, table: { ...s.table, [type]: state } }))
}

/** Name search of one view (resource type or the Helm list) in a cluster. */
export function getViewSearch(context: string | null, view: string): string {
  if (!context) return ''
  return load()[context]?.search[view] ?? ''
}

export function setViewSearch(context: string | null, view: string, search: string): void {
  if (!context) return
  update(context, (s) => {
    const { [view]: _, ...rest } = s.search
    return { ...s, search: search ? { ...rest, [view]: search } : rest }
  })
}

/** Namespace filter of a cluster; applies to every namespaced view. */
export function getClusterNamespaces(context: string | null): string[] {
  if (!context) return []
  return load()[context]?.namespaces ?? []
}

export function setClusterNamespaces(context: string | null, namespaces: string[]): void {
  if (!context) return
  update(context, (s) => ({ ...s, namespaces }))
}

export function getClusterView(context: string): ClusterView | null {
  return load()[context]?.view ?? null
}

export function setClusterView(context: string, view: ClusterView): void {
  update(context, (s) => ({ ...s, view }))
}
