import type { HelmReleaseInfo } from '@shared/ipc'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Inbox, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { ageOf, dateOf, useAgeTicker } from '../lib/age'
import { useBulkOperation } from '../lib/bulk'
import { filterByNameAndNamespace } from '../lib/filter'
import { useHelmWatch } from '../lib/hooks/useHelmWatch'
import { useListCursor } from '../lib/hooks/useListCursor'
import { useNamespaces } from '../lib/hooks/useNamespaces'
import { usePersistedTableState } from '../lib/hooks/usePersistedTableState'
import { useRowSelection } from '../lib/hooks/useRowSelection'
import { pruneSelection } from '../lib/selection'
import { useT } from '../store/i18n'
import { useUiStore } from '../store/ui'
import { BulkStatus } from './BulkStatus'
import { HelmInstallDialog } from './HelmInstallDialog'
import { NamespaceFilterDropdown } from './NamespaceFilterDropdown'
import { SearchFilterInput } from './SearchFilterInput'
import { SelectionBar } from './SelectionBar'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { EmptyState } from './ui/empty-state'
import { ErrorMessage } from './ui/error-message'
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
  // Releases being uninstalled; marked until the watch no longer reports them.
  const [uninstallingKeys, setUninstallingKeys] = useState<Set<string>>(new Set())
  const [bulkUninstallOpen, setBulkUninstallOpen] = useState(false)

  const contextName = connection?.contextName ?? null

  // Search and the namespace filter are remembered per cluster.
  const { search, setSearch, namespaceFilter, setNamespaceFilter, toggleNamespace } =
    usePersistedTableState({
      contextName,
      viewKey: contextName ?? '',
      searchView: HELM_FILTER_KEY,
      withTable: false,
    })

  useHelmWatch()

  const { data, error, isLoading } = useQuery({
    queryKey: ['helm-releases', contextName],
    queryFn: () => window.k8sorganizer.listHelmReleases(),
    enabled: !!connection,
  })
  const { data: namespaces } = useNamespaces()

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

  const selection = useRowSelection(releases, releaseKey)
  const { selected, setSelected, toggleRow, toggleSelectAll, allSelected, selectedItems } =
    selection
  const selectedReleases = selectedItems

  // Drop uninstall markers of releases that are gone or hidden.
  useEffect(() => {
    setUninstallingKeys((prev) => pruneSelection(prev, new Set(releases.map(releaseKey))))
  }, [releases])

  const cursor = useListCursor({
    items: releases,
    keyOf: releaseKey,
    setSelected,
    toggleRow,
    onOpen: (r) => setHelmRelease({ name: r.name, namespace: r.namespace }),
  })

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
        <SearchFilterInput value={search} onChange={setSearch} />
        <NamespaceFilterDropdown
          namespaces={namespaces ?? []}
          selected={namespaceFilter}
          onToggle={toggleNamespace}
          onClear={() => setNamespaceFilter([])}
        />
        <span className="ml-auto text-xs text-ink-2 tabular">
          {releases.length === all.length
            ? t('helm.releasesCount', { count: all.length })
            : t('helm.releasesFiltered', { shown: releases.length, total: all.length })}
        </span>
      </div>
      {selected.size > 0 && (
        <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
          <Button
            variant="danger"
            size="sm"
            onClick={() => setBulkUninstallOpen(true)}
            disabled={bulk.running}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('helm.uninstall')}
          </Button>
        </SelectionBar>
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
                      cursor.setCursor(i)
                      setHelmRelease({ name: r.name, namespace: r.namespace })
                    }}
                    className={`${isActive ? 'bg-active' : ''} ${!isActive && cursor.cursor === i ? 'bg-hover' : ''} ${cursor.cursor === i ? 'cursor-ring' : ''}`}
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
