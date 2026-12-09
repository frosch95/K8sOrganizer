import { isCrKey } from '@shared/cr'
import type { NamespaceContentCount, ResourceQuery } from '@shared/ipc'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  Columns3,
  Inbox,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type ActionId, type ActionOptions, runAction } from '../lib/actions'
import { useAgeTicker } from '../lib/age'
import { useBulkOperation } from '../lib/bulk'
import {
  getClusterNamespaces,
  getClusterTableState,
  getViewSearch,
  setClusterNamespaces,
  setClusterTableState,
  setViewSearch,
} from '../lib/cluster-state'
import { type Column, columnsFor, compareSort } from '../lib/columns'
import { filterResources } from '../lib/filter'
import type { K8sObject } from '../lib/k8s/types'
import type { TableViewState } from '../lib/settings'
import { useT } from '../store/i18n'
import { tabKey, useUiStore } from '../store/ui'
import { BulkStatus } from './BulkStatus'
import { NamespaceContentList } from './NamespaceContentList'
import { ResourceActions } from './ResourceActions'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { EmptyState } from './ui/empty-state'
import { ErrorMessage } from './ui/error-message'
import { Input } from './ui/input'
import { LoadingState } from './ui/loading'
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

type SortState = TableViewState['sort']

export function ResourceTable() {
  const t = useT()
  const { connection, selectedResourceType, activeTab, openResource, startDraft, crds } =
    useUiStore()
  const queryClient = useQueryClient()
  // Search, sort and columns are remembered per cluster and resource type,
  // the namespace filter per cluster (shared by all views).
  const contextName = connection?.contextName ?? null
  const [search, setSearch] = useState(() => getViewSearch(contextName, selectedResourceType))
  const [namespaceFilter, setNamespaceFilter] = useState<string[]>(() =>
    getClusterNamespaces(contextName),
  )
  // Text filter inside the namespace dropdown; reset when the dropdown closes.
  const [namespaceQuery, setNamespaceQuery] = useState('')
  const [sort, setSort] = useState<SortState>(
    () => getClusterTableState(contextName, selectedResourceType).sort,
  )
  // Per-column visibility overrides; optional columns start hidden.
  const [colOverride, setColOverride] = useState<Record<string, boolean>>(
    () => getClusterTableState(contextName, selectedResourceType).columns,
  )
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>())
  // Keyboard cursor for arrow-key navigation through the rows.
  const [cursor, setCursor] = useState<number | null>(null)
  // Multi-select: set of "namespace/name" keys. Independent from cursor.
  const [selected, setSelected] = useState<Set<string>>(new Set())
  // Keys currently being deleted; rows stay visible (marked "Deleting...")
  // until the watch confirms the cluster no longer returns them.
  const [deletingKeys, setDeletingKeys] = useState<Set<string>>(new Set())
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const lastSelectedIdx = useRef<number | null>(null)

  // Keep the row of the resource shown in the detail view scrolled into view.
  useEffect(() => {
    if (!activeTab) return
    rowRefs.current.get(tabKey(activeTab))?.scrollIntoView({ block: 'nearest' })
  }, [activeTab])

  const query: ResourceQuery = useMemo(
    () => ({ resourceType: selectedResourceType }),
    [selectedResourceType],
  )

  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['resources', connection?.contextName ?? null, query],
    queryFn: () => window.k8sorganizer.listResources(query),
    enabled: !!connection,
  })

  const { data: namespaces } = useQuery({
    queryKey: ['namespaces', connection?.contextName ?? null],
    queryFn: () => window.k8sorganizer.listNamespaces(),
    enabled: !!connection,
  })

  // Substring filter for the namespace dropdown list.
  const filteredNamespaces = useMemo(() => {
    const q = namespaceQuery.trim().toLowerCase()
    const all = namespaces ?? []
    if (!q) return all
    return all.filter((ns) => ns.toLowerCase().includes(q))
  }, [namespaces, namespaceQuery])

  // Only the namespaces table shows the Objects/Pods columns, so the stats
  // are fetched only for that view.
  const isNamespaceView = selectedResourceType === 'namespaces'
  const { data: namespaceStats } = useQuery({
    queryKey: ['namespace-stats', connection?.contextName ?? null],
    queryFn: () => window.k8sorganizer.listNamespaceStats(),
    enabled: !!connection && isNamespaceView,
  })

  // Switching cluster or resource type loads that combination's remembered
  // filters, sort and columns (state adjustment during render, per React's
  // recommended pattern, so the persist effects below never see a mix).
  const viewKey = `${contextName ?? ''}|${selectedResourceType}`
  const [lastViewKey, setLastViewKey] = useState(viewKey)
  if (lastViewKey !== viewKey) {
    setLastViewKey(viewKey)
    setSearch(getViewSearch(contextName, selectedResourceType))
    setNamespaceFilter(getClusterNamespaces(contextName))
    const persisted = getClusterTableState(contextName, selectedResourceType)
    setSort(persisted.sort)
    setColOverride(persisted.columns)
    setCursor(null)
    setSelected(new Set())
    lastSelectedIdx.current = null
  }

  // Persist sort + column layout across cluster switches and restarts.
  useEffect(() => {
    setClusterTableState(contextName, selectedResourceType, { sort, columns: colOverride })
  }, [contextName, selectedResourceType, sort, colOverride])

  // Persist the filters the same way.
  useEffect(() => {
    setViewSearch(contextName, selectedResourceType, search)
  }, [contextName, selectedResourceType, search])
  useEffect(() => {
    setClusterNamespaces(contextName, namespaceFilter)
  }, [contextName, namespaceFilter])

  const toggleNamespace = (ns: string) =>
    setNamespaceFilter((prev) => (prev.includes(ns) ? prev.filter((n) => n !== ns) : [...prev, ns]))

  useEffect(() => {
    if (!connection) return
    window.k8sorganizer.startWatch(query)
    const off = window.k8sorganizer.onResourcesChanged((payload) => {
      if (payload.resourceType !== selectedResourceType) return
      // The payload is the full fresh list: use it directly instead of
      // invalidating, which would fetch the same (possibly multi-MB) list again.
      queryClient.setQueryData(['resources', connection.contextName, query], payload.items)
      window.dispatchEvent(new CustomEvent('k8s:refresh'))
      if (payload.resourceType === 'namespaces') {
        queryClient.invalidateQueries({ queryKey: ['namespaces'] })
        queryClient.invalidateQueries({ queryKey: ['namespace-stats'] })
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
  // Keeps the Age column counting (every second for rows under 10 minutes).
  useAgeTicker(items.map((i) => i.metadata?.creationTimestamp))
  // Custom resources are cluster-scoped when their CRD says so.
  const activeCrd = isCrKey(selectedResourceType)
    ? crds.find((c) => c.key === selectedResourceType)
    : undefined
  const isClusterScoped =
    CLUSTER_SCOPED_TYPES.has(selectedResourceType) || activeCrd?.scope === 'Cluster'
  const showNamespaceFilter = !isClusterScoped
  // The cluster's namespace filter does not apply to cluster-scoped types
  // (it is kept for the next namespaced view).
  const filtered = useMemo(
    () => filterResources(items, search, isClusterScoped ? [] : namespaceFilter),
    [items, search, namespaceFilter, isClusterScoped],
  )

  const allColumns: Column[] = useMemo(
    () => columnsFor(selectedResourceType, isNamespaceView ? namespaceStats : undefined),
    [selectedResourceType, isNamespaceView, namespaceStats],
  )
  const visibleCols = useMemo(
    () => allColumns.filter((c) => colOverride[c.id] ?? !c.optional),
    [allColumns, colOverride],
  )
  const toggleColumn = (id: string) =>
    setColOverride((prev) => {
      const current = prev[id] ?? !(allColumns.find((c) => c.id === id)?.optional ?? false)
      return { ...prev, [id]: !current }
    })

  // Sorting applies to the filtered rows, using each column's sort key.
  const rows = useMemo(() => {
    if (!sort) return filtered
    const col = allColumns.find((c) => c.id === sort.id)
    if (!col) return filtered
    const dir = sort.dir === 'asc' ? 1 : -1
    return [...filtered].sort((a, b) => compareSort(col.sort(a), col.sort(b)) * dir)
  }, [filtered, sort, allColumns])

  const cycleSort = (id: string) =>
    setSort((prev) => {
      if (prev?.id !== id) return { id, dir: 'asc' }
      if (prev.dir === 'asc') return { id, dir: 'desc' }
      return null
    })

  const rowKey = useCallback(
    (item: K8sObject) => `${item.metadata?.namespace ?? ''}/${item.metadata?.name ?? ''}`,
    [],
  )

  // Drop selections and deleting markers for resources that no longer exist
  // after a watch update.
  useEffect(() => {
    setSelected((prev) => {
      const present = new Set(filtered.map(rowKey))
      const next = new Set([...prev].filter((k) => present.has(k)))
      return next.size === prev.size ? prev : next
    })
    setDeletingKeys((prev) => {
      const present = new Set(filtered.map(rowKey))
      const next = new Set([...prev].filter((k) => present.has(k)))
      return next.size === prev.size ? prev : next
    })
  }, [filtered, rowKey])

  const toggleRow = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((item) => selected.has(rowKey(item)))

  const toggleSelectAll = () =>
    setSelected(() => {
      if (allFilteredSelected) return new Set()
      return new Set(filtered.map(rowKey))
    })

  const selectedItems = filtered.filter((item) => selected.has(rowKey(item)))

  // Bulk delete of namespaces: object counts per kind for each selected
  // namespace, shown in the confirmation dialog (kinds without objects are
  // omitted server-side).
  const bulkNamespaces = useMemo(
    () =>
      [
        ...new Set(
          filtered
            .filter((item) => selected.has(rowKey(item)))
            .map((item) => item.metadata?.name ?? '')
            .filter(Boolean),
        ),
      ].sort(),
    [filtered, selected, rowKey],
  )
  const { data: bulkNamespaceContents } = useQuery({
    queryKey: ['namespace-contents-bulk', contextName, bulkNamespaces],
    queryFn: async (): Promise<Record<string, NamespaceContentCount[]>> => {
      const entries = await Promise.all(
        bulkNamespaces.map(
          async (ns) => [ns, await window.k8sorganizer.listNamespaceContents(ns)] as const,
        ),
      )
      return Object.fromEntries(entries)
    },
    enabled: bulkDeleteOpen && isNamespaceView && bulkNamespaces.length > 0,
  })

  const bulk = useBulkOperation<K8sObject>(viewKey, rowKey, async () => {
    await queryClient.invalidateQueries({ queryKey: ['resources'] })
    await queryClient.invalidateQueries({ queryKey: ['resource'] })
  })
  const bulkRunning = bulk.running

  const runBulk = async (op: (item: K8sObject) => Promise<unknown>) => {
    await bulk.run(selectedItems, op)
    setSelected(new Set())
  }

  const bulkDelete = () => {
    // Mark rows as deleting; they stay in the table until the watch snapshot
    // no longer contains them (cleared in the effect above). On per-item
    // failure the marker is removed immediately so the row isn't stuck.
    setDeletingKeys(new Set(selectedItems.map(rowKey)))
    return runBulk(async (item) => {
      try {
        await window.k8sorganizer.deleteResource({
          resourceType: selectedResourceType,
          namespace: item.metadata?.namespace ?? undefined,
          name: item.metadata?.name ?? '',
        })
      } catch (err) {
        setDeletingKeys((prev) => {
          const next = new Set(prev)
          next.delete(rowKey(item))
          return next
        })
        throw err
      }
    })
  }

  // Kind-specific actions (restart, scale, cordon, ...) on all selected rows.
  const bulkAction = (id: ActionId, options: ActionOptions) =>
    void runBulk((item) => runAction(id, selectedResourceType, item, options))

  // Keep the cursor row scrolled into view.
  useEffect(() => {
    if (cursor === null) return
    const item = rows[cursor]
    if (!item) return
    rowRefs.current.get(rowKey(item))?.scrollIntoView({ block: 'nearest' })
  }, [cursor, rows, rowKey])

  const onTableKeyDown = (e: React.KeyboardEvent) => {
    if (rows.length === 0) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setCursor((c) => {
        const next = e.key === 'ArrowDown' ? (c ?? -1) + 1 : (c ?? rows.length) - 1
        const clamped = Math.max(0, Math.min(rows.length - 1, next))
        // Shift+Arrow extends selection as a range from the last anchor.
        if (e.shiftKey) {
          const anchor = lastSelectedIdx.current ?? c ?? 0
          const [lo, hi] = anchor <= clamped ? [anchor, clamped] : [clamped, anchor]
          setSelected((prev) => {
            const nextSel = new Set(prev)
            for (let i = lo; i <= hi; i++) nextSel.add(rowKey(rows[i]))
            return nextSel
          })
        }
        lastSelectedIdx.current = clamped
        return clamped
      })
    } else if (e.key === ' ' && cursor !== null && rows[cursor]) {
      e.preventDefault()
      const key = rowKey(rows[cursor])
      lastSelectedIdx.current = cursor
      toggleRow(key)
    } else if (e.key === 'Enter' && cursor !== null && rows[cursor]) {
      const item = rows[cursor]
      openResource({ namespace: item.metadata?.namespace, name: item.metadata?.name ?? '' })
    }
  }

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
        {selectedResourceType !== 'nodes' && !isCrKey(selectedResourceType) && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="secondary"
                size="icon"
                className="ml-auto"
                onClick={() => startDraft()}
                aria-label={t('table.newResource', { type: selectedResourceType })}
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {t('table.newResource', { type: selectedResourceType })}
            </TooltipContent>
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
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('table.clearNameFilter')}
              onClick={() => setSearch('')}
              className="absolute right-1 top-1/2 -translate-y-1/2"
            >
              <X className="h-3 w-3" />
            </Button>
          )}
        </div>
        {showNamespaceFilter && (
          <DropdownMenu onOpenChange={(open) => !open && setNamespaceQuery('')}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="secondary"
                size="md"
                aria-label={t('table.filterByNamespace')}
                className="gap-1.5 px-2.5 font-normal"
              >
                <span className="max-w-48 truncate">
                  {namespaceFilter.length === 0
                    ? t('table.allNamespaces')
                    : namespaceFilter.length === 1
                      ? `${t('table.namespace')}: ${namespaceFilter[0]}`
                      : t('table.nNamespaces', { count: namespaceFilter.length })}
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-2" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <div className="sticky top-0 z-10 bg-elevated px-1 pb-1">
                <DropdownMenuLabel className="px-1 pb-1 pt-1">
                  {t('table.namespaces')}
                </DropdownMenuLabel>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-ink-3" />
                  <Input
                    value={namespaceQuery}
                    onChange={(e) => setNamespaceQuery(e.target.value)}
                    onKeyDown={(e) => {
                      // Keep typing from triggering the menu's typeahead; Escape
                      // still closes the dropdown.
                      if (e.key !== 'Escape') e.stopPropagation()
                    }}
                    placeholder={t('table.filterNamespaces')}
                    aria-label={t('table.filterNamespaces')}
                    className="h-7 pl-7"
                  />
                </div>
              </div>
              <DropdownMenuCheckboxItem
                checked={namespaceFilter.length === 0}
                onCheckedChange={() => setNamespaceFilter([])}
                onSelect={(event) => event.preventDefault()}
              >
                {t('table.allNamespaces')}
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              {filteredNamespaces.map((ns) => (
                <DropdownMenuCheckboxItem
                  key={ns}
                  checked={namespaceFilter.includes(ns)}
                  onCheckedChange={() => toggleNamespace(ns)}
                  onSelect={(event) => event.preventDefault()}
                >
                  {ns}
                </DropdownMenuCheckboxItem>
              ))}
              {filteredNamespaces.length === 0 && (
                <p className="px-2 py-1.5 text-xs text-ink-2">
                  {t('table.noMatchingNamespaces')}
                </p>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="secondary"
              size="md"
              aria-label={t('table.columns')}
              className="gap-1.5 px-2.5 font-normal"
            >
              <Columns3 className="h-3.5 w-3.5 text-ink-2" />
              {t('table.columns')}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>{t('table.columns')}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {allColumns.map((c) => (
              <DropdownMenuCheckboxItem
                key={c.id}
                checked={colOverride[c.id] ?? !c.optional}
                onCheckedChange={() => toggleColumn(c.id)}
              >
                {c.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="ml-auto text-xs text-ink-2 tabular">
          {filtered.length === items.length
            ? t('table.items', { count: items.length })
            : t('table.itemsFiltered', { shown: filtered.length, total: items.length })}
        </span>
      </div>
      {selected.size > 0 && (
        <div className="flex items-center gap-2 border-b border-line bg-active px-4 py-1.5">
          <span className="text-xs font-medium text-ink">
            {t('table.selectedCount', { count: selected.size })}
          </span>
          <Button
            variant="danger"
            size="sm"
            onClick={() => setBulkDeleteOpen(true)}
            disabled={bulkRunning}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('table.bulkDelete')}
          </Button>
          <ResourceActions
            resourceType={selectedResourceType}
            items={selectedItems}
            onRun={bulkAction}
            disabled={bulkRunning}
            variant="button"
          />
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('table.clearSelection')}
            onClick={() => setSelected(new Set())}
            className="ml-auto"
          >
            <X className="h-3 w-3" />
          </Button>
        </div>
      )}
      <BulkStatus bulk={bulk} />
      {isLoading && <LoadingState label={t('common.loading')} />}
      {error && (
        <div className="flex items-center gap-2 p-4">
          <ErrorMessage message={(error as Error).message} />
          <Button variant="secondary" size="sm" onClick={() => void refetch()}>
            {t('table.retry')}
          </Button>
        </div>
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
          >
            <TableHeader>
              <tr>
                <TableHead className="w-8 px-2">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAll}
                    aria-label={t('table.selectAll')}
                    className="h-3.5 w-3.5 cursor-pointer accent-accent"
                  />
                </TableHead>
                {visibleCols.map((c) => {
                  const active = sort?.id === c.id
                  const Icon = active ? (sort?.dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown
                  return (
                    <TableHead
                      key={c.id}
                      aria-sort={
                        active ? (sort?.dir === 'asc' ? 'ascending' : 'descending') : 'none'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => cycleSort(c.id)}
                        aria-label={t('table.sortBy', { column: c.label })}
                        title={
                          active
                            ? sort?.dir === 'asc'
                              ? t('table.sortDesc')
                              : t('table.clearSort')
                            : t('table.sortAsc')
                        }
                        className={`flex cursor-pointer items-center gap-1 uppercase tracking-wide ${active ? 'text-ink' : 'text-ink-3 hover:text-ink-2'}`}
                      >
                        {c.label}
                        <Icon
                          className={`h-3 w-3 shrink-0 ${active ? 'text-accent' : 'opacity-50'}`}
                        />
                      </button>
                    </TableHead>
                  )
                })}
              </tr>
            </TableHeader>
            <TableBody>
              {rows.map((item, i) => {
                const key = rowKey(item)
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
                    className={`${isActiveTab ? 'bg-active' : ''} ${!isActiveTab && cursor === i ? 'bg-hover' : ''} ${cursor === i ? 'cursor-ring' : ''}`}
                  >
                    <TableCell className="w-8 px-2">
                      <input
                        type="checkbox"
                        checked={selected.has(key)}
                        onChange={() => toggleRow(key)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={t('table.selectRow', { name: item.metadata?.name ?? '' })}
                        className="h-3.5 w-3.5 cursor-pointer accent-accent"
                      />
                    </TableCell>
                    {visibleCols.map((c, ci) => (
                      <TableCell
                        key={c.id}
                        className={`${ci === 0 && isActiveTab ? 'active-bar' : ''} ${ci === 0 ? 'max-w-72 truncate' : ''}`}
                      >
                        {c.id === 'status' && deletingKeys.has(key) ? (
                          <Badge variant="warn">{t('common.deleting')}</Badge>
                        ) : (
                          c.cell(item)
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
      {bulkDeleteOpen && (
        <Dialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
          <DialogContent className="w-[440px]">
            <DialogTitle>{t('table.bulkDeleteTitle', { count: selected.size })}</DialogTitle>
            <DialogDescription>{t('table.bulkDeleteDesc')}</DialogDescription>
            <div className="mt-3 max-h-48 overflow-auto rounded-md border border-line">
              {selectedItems.map((item) => (
                <div
                  key={rowKey(item)}
                  className="truncate border-b border-line px-2 py-1 text-[11px] text-ink-2 last:border-0"
                >
                  {rowKey(item)}
                </div>
              ))}
            </div>
            {isNamespaceView && bulkNamespaceContents && (
              <div className="mt-3">
                <p className="text-xs text-ink-2">{t('detail.deleteNamespaceContents')}</p>
                {bulkNamespaces.map((ns) => {
                  const counts = bulkNamespaceContents[ns] ?? []
                  if (counts.length === 0) return null
                  return (
                    <div key={ns} className="mt-1">
                      <p className="text-[11px] font-medium text-ink">{ns}</p>
                      <NamespaceContentList contents={counts} />
                    </div>
                  )
                })}
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setBulkDeleteOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={bulkRunning}
                onClick={() => {
                  setBulkDeleteOpen(false)
                  void bulkDelete()
                }}
              >
                {t('detail.deleteConfirm')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
