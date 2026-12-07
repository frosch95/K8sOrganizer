import type { AnalysisPluginResult, AnalysisSeverity } from '@shared/ipc'

/**
 * Splits the plugin results of one run into the two display sections: analyses
 * with findings first, analyses without findings second. Within each section
 * results are ordered by descending severity (5 = critical first, 1 = harmless
 * last), ties broken by plugin id for a stable order.
 */
export interface SplitResults {
  withFindings: AnalysisPluginResult[]
  withoutFindings: AnalysisPluginResult[]
  unavailable: AnalysisPluginResult[]
}

/** Clamps an untrusted severity (from persisted runs) into the 1..5 range. */
export function clampSeverity(severity: number): AnalysisSeverity {
  const n = Math.round(severity)
  if (!Number.isFinite(n)) return 3
  return Math.min(5, Math.max(1, n)) as AnalysisSeverity
}

export function splitResultsByFindings(results: AnalysisPluginResult[]): SplitResults {
  const bySeverityDesc = (a: AnalysisPluginResult, b: AnalysisPluginResult): number =>
    clampSeverity(b.severity) - clampSeverity(a.severity) || a.pluginId.localeCompare(b.pluginId)
  return {
    withFindings: results
      .filter((r) => !r.unavailableReason && r.findings.length > 0)
      .sort(bySeverityDesc),
    withoutFindings: results
      .filter((r) => !r.unavailableReason && r.findings.length === 0)
      .sort(bySeverityDesc),
    unavailable: results.filter((r) => r.unavailableReason).sort(bySeverityDesc),
  }
}
