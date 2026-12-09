import { isCrKey } from '@shared/cr'
import type { NamespaceContentCount, ResourceQuery } from '@shared/ipc'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, Inbox, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type ActionId, type ActionOptions, runAction } from '../lib/actions'
import { useAgeTicker } from '../lib/age'
import { useBulkOperation } from '../lib/bulk'
import { type Column, columnsFor, compareSort } from '../lib/columns'
import { filterResources } from '../lib/filter'
import { useCrds } from '../lib/hooks/useCrds'
import { useListCursor } from '../lib/hooks/useListCursor'
import { useNamespaces } from '../lib/hooks/useNamespaces'
import { usePersistedTableState } from '../lib/hooks/usePersistedTableState'
import { useResourceWatch } from '../lib/hooks/useResourceWatch'
import { useRowSelection } from '../lib/hooks/useRowSelection'
import type { K8sObject } from '../lib/k8s/types'
import { pruneSelection } from '../lib/selection'
import { useT } from '../store/i18n'
import { tabKey, useUiStore } from '../store/ui'
import { BulkStatus } from './BulkStatus'
import { NamespaceContentList } from './NamespaceContentList'
import { NamespaceFilterDropdown } from './NamespaceFilterDropdown'
import { ResourceActions } from './ResourceActions'
import { SearchFilterInput } from './SearchFilterInput'
import { SelectionBar } from './SelectionBar'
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

export function ResourceTable() {
  const t = useT()
  const { connection, selectedResourceType, activeTab, openResource, startDraft } = useUiStore()
  const crds = useCrds()
  const queryClient = useQueryClient()
  const contextName = connection?.contextName ?? null

  // Search, namespace filter, sort and column layout are remembered per
  // cluster and resource type.
  const viewKey = `${contextName ?? ''}|${selectedResourceType}`
  const {
    search,
    setSearch,
    namespaceFilter,
    setNamespaceFilter,
    sort,
    setSort,
    colOverride,
    setColOverride,
    toggleNamespace,
  } = usePersistedTableState({ contextName, viewKey, searchView: selectedResourceType })

  const rowRefs = useRef(new Map<string, HTMLTableRowElement>())
  // Keys currently being deleted; rows stay visible (marked "Deleting...")
  // until the watch confirms the cluster no longer returns them.
  const [deletingKeys, setDeletingKeys] = useState<Set<string>>(new Set())
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)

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
    queryKey: ['resources', contextName, query],
    queryFn: () => window.k8sorganizer.listResources(query),
    enabled: !!connection,
  })

  const { data: namespaces } = useNamespaces()

  // Only the namespaces table shows the Objects/Pods columns, so the stats
  // are fetched only for that view.
  const isNamespaceView = selectedResourceType === 'namespaces'
  const { data: namespaceStats } = useQuery({
    queryKey: ['namespace-stats', contextName],
    queryFn: () => window.k8sorganizer.listNamespaceStats(),
    enabled: !!connection && isNamespaceView,
  })

  useResourceWatch(selectedResourceType)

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

  const selection = useRowSelection(filtered, rowKey)
  const { selected, setSelected, toggleRow, toggleSelectAll, allSelected, selectedItems } =
    selection

  // Drop deleting markers for resources that no longer exist after a watch update.
  useEffect(() => {
    setDeletingKeys((prev) => pruneSelection(prev, new Set(filtered.map(rowKey))))
  }, [filtered, rowKey])

  const cursor = useListCursor({
    items: rows,
    keyOf: rowKey,
    setSelected,
    toggleRow,
    onOpen: (item) =>
      openResource({ namespace: item.metadata?.namespace, name: item.metadata?.name ?? '' }),
  })

  // Keep the cursor row scrolled into view.
  useEffect(() => {
    if (cursor.cursor === null) return
    const item = rows[cursor.cursor]
    if (!item) return
    rowRefs.current.get(rowKey(item))?.scrollIntoView({ block: 'nearest' })
  }, [cursor.cursor, rows, rowKey])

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
        <SearchFilterInput value={search} onChange={setSearch} />
        {showNamespaceFilter && (
          <NamespaceFilterDropdown
            namespaces={namespaces ?? []}
            selected={namespaceFilter}
            onToggle={toggleNamespace}
            onClear={() => setNamespaceFilter([])}
            searchable
          />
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
        <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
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
        </SelectionBar>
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
            onKeyDown={cursor.onKeyDown}
          >
            <TableHeader>
              <tr>
                <TableHead className="w-8 px-2">
                  <input
                    type="checkbox"
                    checked={allSelected}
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
                      cursor.setCursor(i)
                      openResource({
                        namespace: item.metadata?.namespace,
                        name: item.metadata?.name ?? '',
                      })
                    }}
                    className={`${isActiveTab ? 'bg-active' : ''} ${!isActiveTab && cursor.cursor === i ? 'bg-hover' : ''} ${cursor.cursor === i ? 'cursor-ring' : ''}`}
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
