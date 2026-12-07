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

/**
 * All display plugins, in display order. Every plugin id maps to the shared
 * findings table; the i18n keys are derived from the id.
 */
const PLUGIN_ORDER: AnalysisPluginId[] = [
  'services-without-pods',
  'ingresses-without-service',
  'unused-configmaps',
  'unused-secrets',
  'pods-error-state',
  'frequent-restarts',
  'missing-resource-limits',
  'latest-image-tag',
  'missing-health-probes',
  'selector-mismatch',
  'service-targetport-mismatch',
  'unused-serviceaccounts',
  'pvc-not-bound',
  'unused-pvcs',
  'nodes-not-ready',
  'single-replica',
  'missing-pdb',
  'jobs-without-ttl',
  'ingress-without-tls',
  'insecure-pod-spec',
  'rbac-wildcard',
  'tls-cert-expiring',
  'warning-events',
]

export const ANALYSIS_DISPLAY_PLUGINS: AnalysisDisplayPlugin[] = PLUGIN_ORDER.map((id) => ({
  id,
  titleKey: `analysis.plugin.${id}.title` as FlatKey,
  descriptionKey: `analysis.plugin.${id}.desc` as FlatKey,
  render: (result, ctx) => (
    <FindingsTable findings={result.findings} t={ctx.t} onOpenFinding={ctx.onOpenFinding} />
  ),
}))

export function displayPluginFor(id: string): AnalysisDisplayPlugin | undefined {
  return ANALYSIS_DISPLAY_PLUGINS.find((p) => p.id === id)
}
