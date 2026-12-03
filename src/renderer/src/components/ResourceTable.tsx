import { isCrKey } from '@shared/cr'
import type { ResourceQuery } from '@shared/ipc'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  Columns3,
  Inbox,
  Plus,
  RotateCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { stringify as stringifyYaml } from 'yaml'
import { useAgeTicker } from '../lib/age'
import {
  getClusterTableState,
  getFilterState,
  setClusterTableState,
  setFilterState,
} from '../lib/cluster-state'
import { type Column, columnsFor, compareSort, type K8sObject } from '../lib/columns'
import { filterResources } from '../lib/filter'
import type { TableViewState } from '../lib/settings'
import { useT } from '../store/i18n'
import { tabKey, useUiStore } from '../store/ui'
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

/** One failed item from a bulk operation, with enough info to retry it alone. */
interface BulkFailure {
  key: string
  message: string
  item: K8sObject
}

export function ResourceTable() {
  const t = useT()
  const { connection, selectedResourceType, activeTab, openResource, startDraft, crds } =
    useUiStore()
  const queryClient = useQueryClient()
  // Filters, sort and columns are remembered per cluster and resource type.
  const contextName = connection?.contextName ?? null
  const [search, setSearch] = useState(
    () => getFilterState(contextName, selectedResourceType).search,
  )
  const [namespaceFilter, setNamespaceFilter] = useState<string[]>(
    () => getFilterState(contextName, selectedResourceType).namespaces,
  )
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
  const [bulkScaleOpen, setBulkScaleOpen] = useState(false)
  const [bulkRestartOpen, setBulkRestartOpen] = useState(false)
  const [bulkRunning, setBulkRunning] = useState(false)
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null)
  const [bulkError, setBulkError] = useState<BulkFailure[] | null>(null)
  // The bulk op currently in use, so individual failures can be retried.
  const bulkOpRef = useRef<((item: K8sObject) => Promise<unknown>) | null>(null)
  const [bulkResult, setBulkResult] = useState<{ ok: number; failed: number } | null>(null)
  const [scaleTarget, setScaleTarget] = useState('0')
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

  // Switching cluster or resource type loads that combination's remembered
  // filters, sort and columns (state adjustment during render, per React's
  // recommended pattern, so the persist effects below never see a mix).
  const viewKey = `${contextName ?? ''}|${selectedResourceType}`
  const [lastViewKey, setLastViewKey] = useState(viewKey)
  if (lastViewKey !== viewKey) {
    setLastViewKey(viewKey)
    const filter = getFilterState(contextName, selectedResourceType)
    setSearch(filter.search)
    setNamespaceFilter(filter.namespaces)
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
    setFilterState(contextName, selectedResourceType, { search, namespaces: namespaceFilter })
  }, [contextName, selectedResourceType, search, namespaceFilter])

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
  const filtered = useMemo(
    () => filterResources(items, search, namespaceFilter),
    [items, search, namespaceFilter],
  )

  const allColumns: Column[] = useMemo(
    () => columnsFor(selectedResourceType),
    [selectedResourceType],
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

  const SCALABLE = new Set(['deployments', 'replicasets', 'statefulsets', 'replicationcontrollers'])
  const RESTARTABLE = new Set(['deployments', 'statefulsets', 'daemonsets'])
  const canScale = SCALABLE.has(selectedResourceType)
  const canRestart = RESTARTABLE.has(selectedResourceType)

  const runBulk = async (op: (item: K8sObject) => Promise<unknown>) => {
    bulkOpRef.current = op
    setBulkRunning(true)
    setBulkError(null)
    setBulkResult(null)
    setBulkProgress({ done: 0, total: selectedItems.length })
    let ok = 0
    let failed = 0
    let done = 0
    const failures: BulkFailure[] = []
    for (const item of selectedItems) {
      try {
        await op(item)
        ok++
      } catch (err) {
        failed++
        failures.push({
          key: rowKey(item),
          message: err instanceof Error ? err.message : String(err),
          item,
        })
      }
      done++
      setBulkProgress({ done, total: selectedItems.length })
    }
    setBulkResult({ ok, failed })
    setBulkProgress(null)
    setBulkError(failures.length > 0 ? failures : null)
    setBulkRunning(false)
    await queryClient.invalidateQueries({ queryKey: ['resources'] })
    await queryClient.invalidateQueries({ queryKey: ['resource'] })
    setSelected(new Set())
  }

  const retryBulkItem = async (failure: BulkFailure) => {
    const op = bulkOpRef.current
    if (!op) return
    try {
      await op(failure.item)
      setBulkError((prev) => (prev ? prev.filter((f) => f.key !== failure.key) : prev))
      await queryClient.invalidateQueries({ queryKey: ['resources'] })
      await queryClient.invalidateQueries({ queryKey: ['resource'] })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setBulkError((prev) =>
        prev ? prev.map((f) => (f.key === failure.key ? { ...f, message } : f)) : prev,
      )
    }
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

  const bulkScale = () => {
    const replicas = Number.parseInt(scaleTarget, 10)
    if (Number.isNaN(replicas) || replicas < 0) return
    return runBulk(async (item) => {
      const full = (await window.k8sorganizer.getResource({
        resourceType: selectedResourceType,
        namespace: item.metadata?.namespace ?? undefined,
        name: item.metadata?.name ?? '',
      })) as Record<string, unknown>
      const spec = (full.spec ?? {}) as Record<string, unknown>
      spec.replicas = replicas
      full.spec = spec
      await window.k8sorganizer.applyYaml(stringifyYaml(full))
    })
  }

  const bulkRestart = () =>
    runBulk(async (item) => {
      const full = (await window.k8sorganizer.getResource({
        resourceType: selectedResourceType,
        namespace: item.metadata?.namespace ?? undefined,
        name: item.metadata?.name ?? '',
      })) as Record<string, unknown>
      const spec = (full.spec ?? {}) as Record<string, unknown>
      const template = (spec.template ?? {}) as Record<string, unknown>
      const meta = (template.metadata ?? {}) as Record<string, unknown>
      const annotations = (meta.annotations ?? {}) as Record<string, string>
      annotations['kubectl.kubernetes.io/restartedAt'] = new Date().toISOString()
      meta.annotations = annotations
      template.metadata = meta
      spec.template = template
      full.spec = spec
      await window.k8sorganizer.applyYaml(stringifyYaml(full))
    })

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
          <DropdownMenu>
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
          {canScale && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setBulkScaleOpen(true)}
              disabled={bulkRunning}
            >
              {t('table.bulkScale')}
            </Button>
          )}
          {canRestart && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setBulkRestartOpen(true)}
              disabled={bulkRunning}
            >
              <RotateCw className="h-3.5 w-3.5" />
              {t('table.bulkRestart')}
            </Button>
          )}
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
      {(bulkRunning || bulkResult) && (
        <div
          role="status"
          aria-live="polite"
          className={`border-b border-line px-4 py-1.5 text-xs ${bulkResult && bulkResult.failed > 0 ? 'bg-error/10 text-error' : bulkResult ? 'bg-ok/10 text-ok' : 'text-ink-2'}`}
        >
          {bulkRunning && bulkProgress
            ? t('table.bulkProgress', { done: bulkProgress.done, total: bulkProgress.total })
            : bulkResult
              ? t('table.bulkResult', {
                  ok: bulkResult.ok,
                  total: bulkResult.ok + bulkResult.failed,
                })
              : null}
        </div>
      )}
      {bulkError && bulkError.length > 0 && (
        <div role="alert" className="border-b border-line bg-error/10 px-4 py-2">
          {bulkError.map((f) => (
            <div key={f.key} className="flex items-center gap-2 py-0.5 text-xs text-error">
              <span className="shrink-0 font-mono text-[11px]">{f.key}</span>
              <span className="min-w-0 flex-1 truncate text-error/80" title={f.message}>
                {f.message}
              </span>
              <button
                type="button"
                onClick={() => void retryBulkItem(f)}
                className="ml-auto shrink-0 rounded px-1 py-0.5 font-medium underline-offset-2 hover:underline"
              >
                {t('table.retry')}
              </button>
            </div>
          ))}
        </div>
      )}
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
      <Dialog open={bulkScaleOpen} onOpenChange={setBulkScaleOpen}>
        <DialogContent>
          <DialogTitle>{t('table.bulkScaleTitle', { count: selected.size })}</DialogTitle>
          <DialogDescription>{t('table.bulkScaleDesc')}</DialogDescription>
          <div className="mt-4 flex items-center gap-2">
            <Input
              type="number"
              min={0}
              value={scaleTarget}
              onChange={(e) => setScaleTarget(e.target.value)}
              className="w-24"
              aria-label={t('table.scaleReplicas')}
            />
            <span className="text-xs text-ink-2">{t('table.scaleReplicas')}</span>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setBulkScaleOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={bulkRunning}
              onClick={() => {
                setBulkScaleOpen(false)
                void bulkScale()
              }}
            >
              {t('table.bulkScale')}
            </Button>
          </div>
          {selected.size > 0 && (
            <div className="mt-3 max-h-32 overflow-auto rounded-md border border-line">
              {selectedItems.map((item) => (
                <div
                  key={rowKey(item)}
                  className="truncate border-b border-line px-2 py-1 text-[11px] text-ink-2 last:border-0"
                >
                  {rowKey(item)}
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
      {bulkRestartOpen && (
        <Dialog open={bulkRestartOpen} onOpenChange={setBulkRestartOpen}>
          <DialogContent>
            <DialogTitle>{t('table.bulkRestartTitle', { count: selected.size })}</DialogTitle>
            <DialogDescription>{t('table.bulkRestartDesc')}</DialogDescription>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setBulkRestartOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={bulkRunning}
                onClick={() => {
                  setBulkRestartOpen(false)
                  void bulkRestart()
                }}
              >
                {t('table.bulkRestart')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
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
