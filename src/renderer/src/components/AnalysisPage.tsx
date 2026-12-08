import type {
  AnalysisFinding,
  AnalysisPluginResult,
  AnalysisRunSummary,
  AnalysisSeverity,
} from '@shared/ipc'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  History,
  Inbox,
  Play,
  Trash2,
} from 'lucide-react'

import { useEffect, useState } from 'react'

import { downloadAnalysisRun, formatDuration } from '../lib/analysis-export'

import { displayPluginFor } from '../lib/analysis-plugins'

import { clampSeverity, splitResultsByFindings } from '../lib/analysis-results'

import type { FlatKey } from '../lib/i18n'

import { useT } from '../store/i18n'

import { useToastStore } from '../store/toast'

import { useContextName, useUiStore } from '../store/ui'

import { Badge } from './ui/badge'

import { Button } from './ui/button'

import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

import { EmptyState } from './ui/empty-state'

import { ErrorMessage } from './ui/error-message'

import { LoadingState } from './ui/loading'

/** Badge color per severity: 5 critical (red) down to 1 harmless (green). */
const SEVERITY_VARIANT: Record<AnalysisSeverity, 'ok' | 'warn' | 'error' | 'info' | 'neutral'> = {
  1: 'ok',
  2: 'neutral',
  3: 'info',
  4: 'warn',
  5: 'error',
}

/**
 * One plugin's result section: a collapsible header (title, severity label,
 * count) and the body (description, docs link, findings table). Collapsed by
 * default so the list of analyses stays scannable.
 */
function PluginSection({
  result,
  t,
  onOpenFinding,
}: {
  result: AnalysisPluginResult
  t: ReturnType<typeof useT>
  onOpenFinding: (finding: AnalysisFinding) => void
}) {
  const [open, setOpen] = useState(false)
  const plugin = displayPluginFor(result.pluginId)
  const severity = clampSeverity(result.severity)
  const unavailable = Boolean(result.unavailableReason)
  // Analyses without findings are grayed out to stand apart from the ones with findings.
  const clean = !unavailable && result.findings.length === 0
  return (
    <section className={`border-b border-line pb-8 last:border-b-0 ${clean ? 'opacity-50' : ''}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-baseline gap-2 text-left"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 self-center text-ink-3" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 self-center text-ink-3" />
        )}
        <h3 className="text-[13px] font-semibold text-ink">
          {plugin ? t(plugin.titleKey) : result.pluginId}
        </h3>
        <Badge variant={SEVERITY_VARIANT[severity]}>
          {t(`analysis.severity.${severity}` as FlatKey)}
        </Badge>
        <Badge variant={unavailable ? 'warn' : clean ? 'neutral' : 'warn'}>
          {unavailable
            ? t('analysis.unavailable')
            : t('analysis.findingsCount', { count: result.findings.length })}
        </Badge>
      </button>
      {open && (
        <div className="mt-2">
          {plugin && <p className="mb-2 text-xs text-ink-2">{t(plugin.descriptionKey)}</p>}
          {plugin && (
            <a
              href={plugin.docsUrl}
              target="_blank"
              rel="noreferrer"
              className="mb-2 inline-flex items-center gap-1 text-xs text-accent hover:underline"
            >
              <ExternalLink className="h-3 w-3" />
              {t('analysis.docsLink')}
            </a>
          )}
          {result.unavailableReason ? (
            <p className="rounded-md border border-line px-3 py-2 text-xs text-ink-2">
              {t('analysis.checkUnavailable')}: {result.unavailableReason}
            </p>
          ) : result.findings.length === 0 ? (
            <p className="rounded-md border border-line px-3 py-2 text-xs text-ink-2">
              {t('analysis.noFindings')}
            </p>
          ) : plugin ? (
            plugin.render(result, { t, onOpenFinding })
          ) : (
            <p className="text-xs text-ink-2">
              {t('analysis.findingsCount', { count: result.findings.length })}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

/** A headed group of plugin sections (findings first, then clean). */
function ResultSection({
  title,
  results,
  runKey,
  t,
  onOpenFinding,
}: {
  title: string
  results: AnalysisPluginResult[]
  /** Run id, part of the section key so collapse state resets per run. */
  runKey: string
  t: ReturnType<typeof useT>
  onOpenFinding: (finding: AnalysisFinding) => void
}) {
  if (results.length === 0) return null
  return (
    <div className="flex flex-col gap-8">
      <h3 className="border-b border-line pb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-2">
        {title}
      </h3>
      {results.map((result) => (
        <PluginSection
          key={`${runKey}:${result.pluginId}`}
          result={result}
          t={t}
          onOpenFinding={onOpenFinding}
        />
      ))}
    </div>
  )
}

/**
 * Analysis page: the user starts a cluster analysis explicitly; every run is
 * persisted (main process) and selectable in the history, and can be deleted.
 * Results are rendered per plugin by its display component.
 */
export function AnalysisPage() {
  const t = useT()
  const queryClient = useQueryClient()
  const connection = useUiStore((s) => s.connection)
  const setView = useUiStore((s) => s.setView)
  const setSelectedResourceType = useUiStore((s) => s.setSelectedResourceType)
  const openResource = useUiStore((s) => s.openResource)
  const pushToast = useToastStore((s) => s.push)
  const contextName = useContextName()

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AnalysisRunSummary | null>(null)

  // History of the connected cluster (persisted runs, newest first).
  const { data: runs, error: runsError } = useQuery({
    queryKey: ['analysis-runs', contextName],
    queryFn: () => window.k8sorganizer.listAnalysisRuns(),
    enabled: !!connection,
  })

  // Keep the selection on an existing run; default to the newest one.
  useEffect(() => {
    if (!runs) return
    if (selectedId && runs.some((r) => r.id === selectedId)) return
    setSelectedId(runs[0]?.id ?? null)
  }, [runs, selectedId])

  const { data: run, isLoading: runLoading } = useQuery({
    queryKey: ['analysis-run', contextName, selectedId],
    queryFn: () => window.k8sorganizer.getAnalysisRun(selectedId as string),
    enabled: !!connection && !!selectedId,
  })

  const runMutation = useMutation({
    mutationFn: () => window.k8sorganizer.runAnalysis(),
    onSuccess: (newRun) => {
      setSelectedId(newRun.id)
      void queryClient.invalidateQueries({ queryKey: ['analysis-runs'] })
    },
    onError: (err) => pushToast(err instanceof Error ? err.message : String(err), 'error'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => window.k8sorganizer.deleteAnalysisRun(id),
    onSuccess: (_data, id) => {
      if (selectedId === id) setSelectedId(null)
      void queryClient.invalidateQueries({ queryKey: ['analysis-runs'] })
    },
    onError: (err) => pushToast(err instanceof Error ? err.message : String(err), 'error'),
  })

  const openFinding = (finding: AnalysisFinding) => {
    // Events on kinds the app cannot open have no ref; those rows are not clickable.
    if (!finding.ref) return
    setSelectedResourceType(finding.ref.resourceType)
    openResource({ namespace: finding.ref.namespace, name: finding.ref.name })
    setView('resources')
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
        <h2 className="text-sm font-semibold text-ink">{t('analysis.title')}</h2>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm" className="ml-auto gap-1.5" disabled={!run}>
              <Download className="h-3.5 w-3.5" />
              {t('analysis.export')}
              <ChevronDown className="h-3.5 w-3.5 text-ink-2" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => run && downloadAnalysisRun(run, 'html', t)}>
              {t('analysis.exportHtml')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => run && downloadAnalysisRun(run, 'markdown', t)}>
              {t('analysis.exportMarkdown')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="primary"
          size="sm"
          className="gap-1.5"
          disabled={runMutation.isPending}
          onClick={() => runMutation.mutate()}
        >
          <Play className="h-3.5 w-3.5" />
          {runMutation.isPending ? t('analysis.running') : t('analysis.start')}
        </Button>
      </div>
      <div className="flex flex-1 overflow-hidden">
        <aside className="flex w-64 shrink-0 flex-col border-r border-line">
          <p className="border-b border-line px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-2">
            {t('analysis.history')}
          </p>
          <div className="flex-1 overflow-y-auto p-2">
            {runsError && (
              <div className="p-2">
                <ErrorMessage message={(runsError as Error).message} />
              </div>
            )}
            {(runs ?? []).length === 0 && !runsError && (
              <p className="px-2 py-4 text-center text-xs text-ink-2">{t('analysis.noRuns')}</p>
            )}
            {(runs ?? []).map((r) => (
              <div
                key={r.id}
                className={`group mb-1 flex items-center gap-1 rounded-md ${selectedId === r.id ? 'bg-active' : 'hover:bg-hover'}`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedId(r.id)}
                  className="min-w-0 flex-1 cursor-pointer px-2 py-1.5 text-left"
                >
                  <span className="block truncate text-xs font-medium text-ink">
                    {new Date(r.startedAt).toLocaleString()}
                  </span>
                  <span className="mt-0.5 flex items-center gap-2 text-[11px] text-ink-2">
                    <span className="tabular-nums">{formatDuration(r.durationMs)}</span>
                    <Badge variant={r.totalFindings > 0 ? 'warn' : 'ok'}>
                      {t('analysis.findingsCount', { count: r.totalFindings })}
                    </Badge>
                  </span>
                </button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('analysis.deleteRun')}
                  className="mr-1 shrink-0 opacity-0 hover:text-error group-hover:opacity-100"
                  onClick={() => setDeleteTarget(r)}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            ))}
          </div>
        </aside>
        <div className="flex-1 overflow-auto">
          {!selectedId ? (
            <EmptyState
              icon={History}
              title={t('analysis.noRuns')}
              description={t('analysis.noRunsDesc')}
              actionLabel={t('analysis.start')}
              onAction={() => runMutation.mutate()}
            />
          ) : runLoading ? (
            <LoadingState label={t('common.loading')} />
          ) : !run ? (
            <EmptyState
              icon={History}
              title={t('analysis.noRunSelected')}
              description={t('analysis.noRunSelectedDesc')}
            />
          ) : (
            <div className="flex flex-col gap-12 p-6">
              {/* Sections for unavailable, with findings, and clean checks;
                  each sorted by descending severity (5 critical first). */}
              {(() => {
                const { withFindings, withoutFindings, unavailable } = splitResultsByFindings(
                  run.results,
                )
                return (
                  <>
                    <ResultSection
                      title={t('analysis.sectionUnavailable', { count: unavailable.length })}
                      results={unavailable}
                      runKey={run.id}
                      t={t}
                      onOpenFinding={openFinding}
                    />
                    <ResultSection
                      title={t('analysis.sectionWithFindings', { count: withFindings.length })}
                      results={withFindings}
                      runKey={run.id}
                      t={t}
                      onOpenFinding={openFinding}
                    />
                    <ResultSection
                      title={t('analysis.sectionWithoutFindings', {
                        count: withoutFindings.length,
                      })}
                      results={withoutFindings}
                      runKey={run.id}
                      t={t}
                      onOpenFinding={openFinding}
                    />
                  </>
                )
              })()}
            </div>
          )}
        </div>
      </div>
      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="w-[420px]">
          <DialogTitle>{t('analysis.deleteRunTitle')}</DialogTitle>
          <DialogDescription>
            {t('analysis.deleteRunDesc', {
              date: deleteTarget ? new Date(deleteTarget.startedAt).toLocaleString() : '',
            })}
          </DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (!deleteTarget) return
                const target = deleteTarget
                setDeleteTarget(null)
                deleteMutation.mutate(target.id)
              }}
            >
              {t('analysis.deleteRun')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
