import type { HelmReleaseInfo } from '@shared/ipc'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Inbox, Plus, Search, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ageOf, dateOf, useAgeTicker } from '../lib/age'
import { useBulkOperation } from '../lib/bulk'
import {
  getClusterNamespaces,
  getViewSearch,
  setClusterNamespaces,
  setViewSearch,
} from '../lib/cluster-state'
import { filterByNameAndNamespace } from '../lib/filter'
import { useT } from '../store/i18n'
import { useUiStore } from '../store/ui'
import { BulkStatus } from './BulkStatus'
import { HelmInstallDialog } from './HelmInstallDialog'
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

type BadgeVariant = 'ok' | 'warn' | 'error' | 'info' | 'neutral'

function statusBadge(status: string): { variant: BadgeVariant; label: string } {
  if (status === 'deployed') return { variant: 'ok', label: status }
  if (status === 'failed') return { variant: 'error', label: status }
  if (status.startsWith('pending')) return { variant: 'warn', label: status }
  if (status === 'uninstalled') return { variant: 'neutral', label: status }
  return { variant: 'info', label: status }
}

const COLUMNS = ['Name', 'Namespace', 'Revision', 'Status', 'Chart', 'Updated', 'Age']

/** Key of the Helm list's search in the per-cluster state (next to the resource types). */
export const HELM_FILTER_KEY = 'helm-releases'

const releaseKey = (r: { name: string; namespace: string }): string => `${r.namespace}/${r.name}`

export function HelmReleases() {
  const t = useT()
  const { connection, setHelmRelease, helmRelease } = useUiStore()
  const queryClient = useQueryClient()
  const [installOpen, setInstallOpen] = useState(false)
  // Keyboard cursor for arrow-key navigation through release rows.
  const [cursor, setCursor] = useState<number | null>(null)
  // Multi-select: set of "namespace/name" keys, independent from the cursor.
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const lastSelectedIdx = useRef<number | null>(null)
  // Releases being uninstalled; marked until the watch no longer reports them.
  const [uninstallingKeys, setUninstallingKeys] = useState<Set<string>>(new Set())
  const [bulkUninstallOpen, setBulkUninstallOpen] = useState(false)

  // Live updates: watch owner=helm secrets in the main process. The payload
  // is the full release list, so it goes straight into the cache; only the
  // open release's detail (a small, name-filtered request) is refetched.
  const contextName = connection?.contextName ?? null

  // Filters are remembered per cluster, like those of the resource tables;
  // the namespace filter is the one shared by all views of the cluster.
  const [search, setSearch] = useState(() => getViewSearch(contextName, HELM_FILTER_KEY))
  const [namespaceFilter, setNamespaceFilter] = useState<string[]>(() =>
    getClusterNamespaces(contextName),
  )
  const [lastContext, setLastContext] = useState(contextName)
  if (lastContext !== contextName) {
    setLastContext(contextName)
    setSearch(getViewSearch(contextName, HELM_FILTER_KEY))
    setNamespaceFilter(getClusterNamespaces(contextName))
    setSelected(new Set())
    setCursor(null)
    lastSelectedIdx.current = null
  }
  useEffect(() => {
    setViewSearch(contextName, HELM_FILTER_KEY, search)
  }, [contextName, search])
  useEffect(() => {
    setClusterNamespaces(contextName, namespaceFilter)
  }, [contextName, namespaceFilter])
  const toggleNamespace = (ns: string) =>
    setNamespaceFilter((prev) => (prev.includes(ns) ? prev.filter((n) => n !== ns) : [...prev, ns]))

  useEffect(() => {
    if (!connection) return
    window.k8sorganizer.startHelmWatch()
    const off = window.k8sorganizer.onHelmReleasesChanged((releases) => {
      queryClient.setQueryData(['helm-releases', connection.contextName], releases)
      queryClient.invalidateQueries({ queryKey: ['helm-detail'] })
    })
    return () => {
      off()
      window.k8sorganizer.stopHelmWatch()
    }
  }, [connection, queryClient])
  const { data, error, isLoading } = useQuery({
    queryKey: ['helm-releases', contextName],
    queryFn: () => window.k8sorganizer.listHelmReleases(),
    enabled: !!connection,
  })
  // The selector always lists all namespaces of the cluster, even if a
  // namespace has no releases.
  const { data: namespaces } = useQuery({
    queryKey: ['namespaces', contextName],
    queryFn: () => window.k8sorganizer.listNamespaces(),
    enabled: !!connection,
  })
  // Keeps the Age column counting (every second for releases under 10 minutes).
  useAgeTicker((data ?? []).map((r) => r.updated))

  const all = data ?? []
  const releases = useMemo(
    () =>
      filterByNameAndNamespace(
        data ?? [],
        search,
        namespaceFilter,
        (r) => r.name,
        (r) => r.namespace,
      ),
    [data, search, namespaceFilter],
  )
  const namespaceOptions = namespaces ?? []

  // Drop selections and uninstall markers of releases that are gone or hidden.
  useEffect(() => {
    const present = new Set(releases.map(releaseKey))
    const prune = (prev: Set<string>) => {
      const next = new Set([...prev].filter((k) => present.has(k)))
      return next.size === prev.size ? prev : next
    }
    setSelected(prune)
    setUninstallingKeys(prune)
  }, [releases])

  const selectedReleases = releases.filter((r) => selected.has(releaseKey(r)))
  const allSelected = releases.length > 0 && releases.every((r) => selected.has(releaseKey(r)))
  const toggleRow = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const toggleSelectAll = () =>
    setSelected(allSelected ? new Set() : new Set(releases.map(releaseKey)))

  const bulk = useBulkOperation<HelmReleaseInfo>(
    `${contextName ?? ''}|${HELM_FILTER_KEY}`,
    releaseKey,
    async () => {
      await queryClient.invalidateQueries({ queryKey: ['helm-releases'] })
    },
  )

  const bulkUninstall = async () => {
    const targets = selectedReleases
    setUninstallingKeys(new Set(targets.map(releaseKey)))
    // The detail view would show a release that is about to disappear.
    if (helmRelease && targets.some((r) => releaseKey(r) === releaseKey(helmRelease))) {
      setHelmRelease(null)
    }
    await bulk.run(targets, async (r) => {
      try {
        await window.k8sorganizer.helmUninstall({ name: r.name, namespace: r.namespace })
      } catch (err) {
        setUninstallingKeys((prev) => {
          const next = new Set(prev)
          next.delete(releaseKey(r))
          return next
        })
        throw err
      }
    })
    setSelected(new Set())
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

  const onTableKeyDown = (e: React.KeyboardEvent) => {
    if (releases.length === 0) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setCursor((c) => {
        const next = e.key === 'ArrowDown' ? (c ?? -1) + 1 : (c ?? releases.length) - 1
        const clamped = Math.max(0, Math.min(releases.length - 1, next))
        // Shift+Arrow extends the selection as a range from the last anchor.
        if (e.shiftKey) {
          const anchor = lastSelectedIdx.current ?? c ?? 0
          const [lo, hi] = anchor <= clamped ? [anchor, clamped] : [clamped, anchor]
          setSelected((prev) => {
            const nextSel = new Set(prev)
            for (let i = lo; i <= hi; i++) nextSel.add(releaseKey(releases[i]))
            return nextSel
          })
        }
        lastSelectedIdx.current = clamped
        return clamped
      })
    } else if (e.key === ' ' && cursor !== null && releases[cursor]) {
      e.preventDefault()
      lastSelectedIdx.current = cursor
      toggleRow(releaseKey(releases[cursor]))
    } else if (e.key === 'Enter' && cursor !== null && releases[cursor]) {
      const r = releases[cursor]
      setHelmRelease({ name: r.name, namespace: r.namespace })
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        <h2 className="text-sm font-semibold text-ink">{t('helm.releasesTitle')}</h2>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="secondary"
              size="icon"
              className="ml-auto"
              onClick={() => setInstallOpen(true)}
              aria-label={t('helm.installAria')}
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('helm.installRelease')}</TooltipContent>
        </Tooltip>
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
              onSelect={(event) => event.preventDefault()}
            >
              {t('table.allNamespaces')}
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            {namespaceOptions.map((ns) => (
              <DropdownMenuCheckboxItem
                key={ns}
                checked={namespaceFilter.includes(ns)}
                onCheckedChange={() => toggleNamespace(ns)}
                onSelect={(event) => event.preventDefault()}
              >
                {ns}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="ml-auto text-xs text-ink-2 tabular">
          {releases.length === all.length
            ? t('helm.releasesCount', { count: all.length })
            : t('helm.releasesFiltered', { shown: releases.length, total: all.length })}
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
            onClick={() => setBulkUninstallOpen(true)}
            disabled={bulk.running}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('helm.uninstall')}
          </Button>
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
      <HelmInstallDialog open={installOpen} onOpenChange={setInstallOpen} mode="install" />
      {isLoading && <LoadingState label={t('common.loading')} />}
      {error && (
        <div className="p-4">
          <ErrorMessage message={(error as Error).message} />
        </div>
      )}
      <div className="flex-1 overflow-auto">
        {releases.length === 0 && !isLoading ? (
          <EmptyState
            icon={Inbox}
            title={all.length === 0 ? t('helm.noReleases') : t('table.noMatches')}
            description={all.length === 0 ? t('helm.noReleasesDesc') : t('helm.noMatchesDesc')}
          />
        ) : (
          <Table
            tabIndex={0}
            role="grid"
            aria-label={t('helm.releasesTitle')}
            onKeyDown={onTableKeyDown}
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
                {COLUMNS.map((c) => (
                  <TableHead key={c}>{c}</TableHead>
                ))}
              </tr>
            </TableHeader>
            <TableBody>
              {releases.map((r: HelmReleaseInfo, i) => {
                const status = statusBadge(r.status)
                const key = releaseKey(r)
                const isActive =
                  helmRelease?.name === r.name && helmRelease?.namespace === r.namespace
                return (
                  <TableRow
                    key={key}
                    onClick={() => {
                      setCursor(i)
                      setHelmRelease({ name: r.name, namespace: r.namespace })
                    }}
                    className={`${isActive ? 'bg-active' : ''} ${!isActive && cursor === i ? 'bg-hover' : ''} ${cursor === i ? 'cursor-ring' : ''}`}
                  >
                    <TableCell className="w-8 px-2">
                      <input
                        type="checkbox"
                        checked={selected.has(key)}
                        onChange={() => toggleRow(key)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={t('table.selectRow', { name: r.name })}
                        className="h-3.5 w-3.5 cursor-pointer accent-accent"
                      />
                    </TableCell>
                    <TableCell className={isActive ? 'active-bar' : undefined}>{r.name}</TableCell>
                    <TableCell>{r.namespace}</TableCell>
                    <TableCell>{r.revision}</TableCell>
                    <TableCell>
                      {uninstallingKeys.has(key) ? (
                        <Badge variant="warn">{t('helm.uninstalling')}</Badge>
                      ) : (
                        <Badge variant={status.variant}>{status.label}</Badge>
                      )}
                    </TableCell>
                    <TableCell>{r.chart}</TableCell>
                    <TableCell>{r.updated ? new Date(r.updated).toLocaleString() : '-'}</TableCell>
                    <TableCell>
                      <span className="tabular-nums" title={dateOf(r.updated)}>
                        {ageOf(r.updated)}
                      </span>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </div>
      <Dialog open={bulkUninstallOpen} onOpenChange={setBulkUninstallOpen}>
        <DialogContent className="w-[440px]">
          <DialogTitle>
            {t('helm.bulkUninstallTitle', { count: selectedReleases.length })}
          </DialogTitle>
          <DialogDescription>{t('helm.bulkUninstallDesc')}</DialogDescription>
          <div className="mt-3 max-h-48 overflow-auto rounded-md border border-line">
            {selectedReleases.map((r) => (
              <div
                key={releaseKey(r)}
                className="truncate border-b border-line px-2 py-1 text-[11px] text-ink-2 last:border-0"
              >
                {releaseKey(r)}
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setBulkUninstallOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={bulk.running}
              onClick={() => {
                setBulkUninstallOpen(false)
                void bulkUninstall()
              }}
            >
              {t('helm.uninstall')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
