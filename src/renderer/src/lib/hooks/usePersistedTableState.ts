import { useEffect, useState } from 'react'
import {
  getClusterNamespaces,
  getClusterTableState,
  getViewSearch,
  setClusterNamespaces,
  setClusterTableState,
  setViewSearch,
} from '../cluster-state'
import type { TableViewState } from '../settings'

interface Options {
  contextName: string | null
  /** Changes when the remembered state must be reloaded (context or view switch). */
  viewKey: string
  /** Storage key of the name search and table view (resource type or a fixed key). */
  searchView: string
  /** Whether sort + column visibility are remembered here (true for resource tables). */
  withTable?: boolean
}

export interface PersistedTableState {
  search: string
  setSearch: (value: string) => void
  namespaceFilter: string[]
  setNamespaceFilter: (value: string[]) => void
  sort: TableViewState['sort']
  setSort: React.Dispatch<React.SetStateAction<TableViewState['sort']>>
  colOverride: Record<string, boolean>
  setColOverride: React.Dispatch<React.SetStateAction<Record<string, boolean>>>
  toggleNamespace: (ns: string) => void
}

/**
 * Name search, namespace filter and (optionally) sort + column visibility,
 * remembered per cluster/view. Reloads the remembered values when `viewKey`
 * changes (state adjustment during render, per React's recommended pattern,
 * so the persist effects never observe a mix) and persists each on change.
 */
export function usePersistedTableState({
  contextName,
  viewKey,
  searchView,
  withTable = true,
}: Options): PersistedTableState {
  const [search, setSearch] = useState(() => getViewSearch(contextName, searchView))
  const [namespaceFilter, setNamespaceFilter] = useState<string[]>(() =>
    getClusterNamespaces(contextName),
  )
  const [sort, setSort] = useState<TableViewState['sort']>(
    () => getClusterTableState(contextName, searchView).sort,
  )
  const [colOverride, setColOverride] = useState<Record<string, boolean>>(
    () => getClusterTableState(contextName, searchView).columns,
  )

  const [lastViewKey, setLastViewKey] = useState(viewKey)
  if (lastViewKey !== viewKey) {
    setLastViewKey(viewKey)
    setSearch(getViewSearch(contextName, searchView))
    setNamespaceFilter(getClusterNamespaces(contextName))
    if (withTable) {
      const persisted = getClusterTableState(contextName, searchView)
      setSort(persisted.sort)
      setColOverride(persisted.columns)
    }
  }

  useEffect(() => {
    if (withTable) setClusterTableState(contextName, searchView, { sort, columns: colOverride })
  }, [contextName, searchView, sort, colOverride, withTable])

  useEffect(() => {
    setViewSearch(contextName, searchView, search)
  }, [contextName, searchView, search])

  useEffect(() => {
    setClusterNamespaces(contextName, namespaceFilter)
  }, [contextName, namespaceFilter])

  const toggleNamespace = (ns: string) =>
    setNamespaceFilter((prev) => (prev.includes(ns) ? prev.filter((n) => n !== ns) : [...prev, ns]))

  return {
    search,
    setSearch,
    namespaceFilter,
    setNamespaceFilter,
    sort,
    setSort,
    colOverride,
    setColOverride,
    toggleNamespace,
  }
}
