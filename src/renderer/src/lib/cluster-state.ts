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

/** Table filters for one resource type. */
export interface FilterState {
  search: string
  namespaces: string[]
}

export const EMPTY_FILTER_STATE: FilterState = { search: '', namespaces: [] }

/** Which view was open and which detail tabs. */
export interface ClusterView {
  view: 'resources' | 'helm'
  resourceType: string
  tabs: ResourceTab[]
  /** tabKey of the active tab. */
  activeTab: string | null
  helmRelease: HelmReleaseRef | null
}

export interface ClusterState {
  /** Sort + visible columns per resource type. */
  table: Record<string, TableViewState>
  /** Search + namespace filter per resource type. */
  filters: Record<string, FilterState>
  view: ClusterView | null
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const optString = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)

function sanitizeFilters(v: unknown): Record<string, FilterState> {
  if (!isObject(v)) return {}
  const out: Record<string, FilterState> = {}
  for (const [type, f] of Object.entries(v)) {
    if (!isObject(f)) continue
    out[type] = {
      search: typeof f.search === 'string' ? f.search : '',
      namespaces: Array.isArray(f.namespaces)
        ? f.namespaces.filter((n): n is string => typeof n === 'string')
        : [],
    }
  }
  return out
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
    view: v.view === 'helm' ? 'helm' : 'resources',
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
    out[context] = {
      table: sanitizeTable(s.table),
      filters: sanitizeFilters(s.filters),
      view: sanitizeView(s.view),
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
  all[context] = patch(all[context] ?? { table: {}, filters: {}, view: null })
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

export function getFilterState(context: string | null, type: string): FilterState {
  if (!context) return EMPTY_FILTER_STATE
  return load()[context]?.filters[type] ?? EMPTY_FILTER_STATE
}

export function setFilterState(context: string | null, type: string, filter: FilterState): void {
  if (!context) return
  update(context, (s) => ({ ...s, filters: { ...s.filters, [type]: filter } }))
}

export function getClusterView(context: string): ClusterView | null {
  return load()[context]?.view ?? null
}

export function setClusterView(context: string, view: ClusterView): void {
  update(context, (s) => ({ ...s, view }))
}
