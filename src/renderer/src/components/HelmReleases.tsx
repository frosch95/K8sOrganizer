import type { HelmReleaseInfo } from '@shared/ipc'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Inbox, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ageOf, dateOf, useAgeTicker } from '../lib/age'
import { useT } from '../store/i18n'
import { useUiStore } from '../store/ui'
import { HelmInstallDialog } from './HelmInstallDialog'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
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

export function HelmReleases() {
  const t = useT()
  const { connection, setHelmRelease, helmRelease } = useUiStore()
  const queryClient = useQueryClient()
  const [installOpen, setInstallOpen] = useState(false)
  // Keyboard cursor for arrow-key navigation through release rows.
  const [cursor, setCursor] = useState<number | null>(null)

  // Live updates: watch owner=helm secrets in the main process. The payload
  // is the full release list, so it goes straight into the cache; only the
  // open release's detail (a small, name-filtered request) is refetched.
  const contextName = connection?.contextName ?? null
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
  // Keeps the Age column counting (every second for releases under 10 minutes).
  useAgeTicker((data ?? []).map((r) => r.updated))

  if (!connection) {
    return (
      <EmptyState
        icon={Inbox}
        title={t('table.notConnected')}
        description={t('table.notConnectedDesc')}
      />
    )
  }

  const releases = data ?? []

  const onTableKeyDown = (e: React.KeyboardEvent) => {
    if (releases.length === 0) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setCursor((c) => {
        const next = e.key === 'ArrowDown' ? (c ?? -1) + 1 : (c ?? releases.length) - 1
        return Math.max(0, Math.min(releases.length - 1, next))
      })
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
        <span className="text-xs text-ink-2 tabular">
          {t('helm.releasesCount', { count: releases.length })}
        </span>
      </div>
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
            title={t('helm.noReleases')}
            description={t('helm.noReleasesDesc')}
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
                {COLUMNS.map((c) => (
                  <TableHead key={c}>{c}</TableHead>
                ))}
              </tr>
            </TableHeader>
            <TableBody>
              {releases.map((r: HelmReleaseInfo) => {
                const status = statusBadge(r.status)
                const key = `${r.namespace}/${r.name}`
                const isActive =
                  helmRelease?.name === r.name && helmRelease?.namespace === r.namespace
                return (
                  <TableRow
                    key={key}
                    onClick={() => {
                      setCursor(releases.indexOf(r))
                      setHelmRelease({ name: r.name, namespace: r.namespace })
                    }}
                    className={`${isActive ? 'bg-active' : ''} ${!isActive && cursor === releases.indexOf(r) ? 'bg-hover' : ''} ${cursor === releases.indexOf(r) ? 'cursor-ring' : ''}`}
                  >
                    <TableCell className={isActive ? 'active-bar' : undefined}>{r.name}</TableCell>
                    <TableCell>{r.namespace}</TableCell>
                    <TableCell>{r.revision}</TableCell>
                    <TableCell>
                      <Badge variant={status.variant}>{status.label}</Badge>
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
    </div>
  )
}
