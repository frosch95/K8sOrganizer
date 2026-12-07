import type { AnalysisFinding, AnalysisPluginId, AnalysisPluginResult } from '@shared/ipc'

import type { ReactNode } from 'react'

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table'
import type { TFunction } from '../store/i18n'
import type { FlatKey } from './i18n'

/**
 * Display side of an analysis plugin: every plugin that can analyze the
 * cluster (main process) has a matching entry here that renders its result.
 * Matched by plugin id.
 */
export interface AnalysisDisplayPlugin {
  id: AnalysisPluginId
  titleKey: FlatKey
  descriptionKey: FlatKey
  /** Renders the plugin's findings (the section body below the heading). */
  render: (result: AnalysisPluginResult, ctx: AnalysisRenderContext) => ReactNode
}

export interface AnalysisRenderContext {
  t: TFunction
  /** Opens the affected resource in the resource browser. */
  onOpenFinding: (finding: AnalysisFinding) => void
}

/** Shared findings table used by the plugins' render functions. */
function FindingsTable({
  findings,
  t,
  onOpenFinding,
}: {
  findings: AnalysisFinding[]
  t: TFunction
  onOpenFinding: (finding: AnalysisFinding) => void
}) {
  return (
    <Table>
      <TableHeader>
        <tr>
          <TableHead>{t('analysis.colName')}</TableHead>
          <TableHead>{t('analysis.colNamespace')}</TableHead>
          <TableHead>{t('analysis.colMessage')}</TableHead>
        </tr>
      </TableHeader>
      <TableBody>
        {findings.map((f) => (
          <TableRow
            key={`${f.namespace ?? ''}/${f.name}/${f.message}`}
            className="cursor-pointer"
            onClick={() => onOpenFinding(f)}
          >
            <TableCell className="font-medium">{f.name}</TableCell>
            <TableCell>{f.namespace ?? '-'}</TableCell>
            <TableCell className="text-ink-2">{f.message}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** All display plugins, in display order. */
export const ANALYSIS_DISPLAY_PLUGINS: AnalysisDisplayPlugin[] = [
  {
    id: 'services-without-pods',
    titleKey: 'analysis.plugin.services-without-pods.title',
    descriptionKey: 'analysis.plugin.services-without-pods.desc',
    render: (result, ctx) => (
      <FindingsTable findings={result.findings} t={ctx.t} onOpenFinding={ctx.onOpenFinding} />
    ),
  },
  {
    id: 'ingresses-without-service',
    titleKey: 'analysis.plugin.ingresses-without-service.title',
    descriptionKey: 'analysis.plugin.ingresses-without-service.desc',
    render: (result, ctx) => (
      <FindingsTable findings={result.findings} t={ctx.t} onOpenFinding={ctx.onOpenFinding} />
    ),
  },
  {
    id: 'unused-configmaps',
    titleKey: 'analysis.plugin.unused-configmaps.title',
    descriptionKey: 'analysis.plugin.unused-configmaps.desc',
    render: (result, ctx) => (
      <FindingsTable findings={result.findings} t={ctx.t} onOpenFinding={ctx.onOpenFinding} />
    ),
  },
  {
    id: 'unused-secrets',
    titleKey: 'analysis.plugin.unused-secrets.title',
    descriptionKey: 'analysis.plugin.unused-secrets.desc',
    render: (result, ctx) => (
      <FindingsTable findings={result.findings} t={ctx.t} onOpenFinding={ctx.onOpenFinding} />
    ),
  },
]

export function displayPluginFor(id: string): AnalysisDisplayPlugin | undefined {
  return ANALYSIS_DISPLAY_PLUGINS.find((p) => p.id === id)
}
