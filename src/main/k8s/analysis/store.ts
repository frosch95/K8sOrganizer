import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

import { dirname } from 'node:path'

import type { AnalysisRun, AnalysisRunSummary } from '@shared/ipc'

/**
 * Persists analysis runs as one JSON file ({ context: AnalysisRun[] }), so the
 * history survives restarts. The file path is injected to keep the store
 * testable outside Electron's userData directory.
 */
export class AnalysisRunStore {
  constructor(private readonly filePath: string) {}

  /** History entries of one cluster, newest first. */
  list(context: string): AnalysisRunSummary[] {
    return this.runsOf(context)
      .map(summarizeRun)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  }

  /** The full run (with findings), or null when the id is unknown. */
  get(context: string, id: string): AnalysisRun | null {
    return this.runsOf(context).find((r) => r.id === id) ?? null
  }

  save(run: AnalysisRun): void {
    const all = this.readAll()
    const runs = (all[run.context] ?? []).filter((r) => r.id !== run.id)
    runs.push(run)
    all[run.context] = runs
    this.writeAll(all)
  }

  /** Removes one run; returns whether it existed. */
  delete(context: string, id: string): boolean {
    const all = this.readAll()
    const runs = all[context]
    if (!runs) return false
    const next = runs.filter((r) => r.id !== id)
    if (next.length === runs.length) return false
    if (next.length === 0) delete all[context]
    else all[context] = next
    this.writeAll(all)
    return true
  }

  private runsOf(context: string): AnalysisRun[] {
    return this.readAll()[context] ?? []
  }

  private readAll(): Record<string, AnalysisRun[]> {
    let raw: string
    try {
      raw = readFileSync(this.filePath, 'utf8')
    } catch {
      return {}
    }
    try {
      const parsed: unknown = JSON.parse(raw)
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
      const out: Record<string, AnalysisRun[]> = {}
      for (const [context, runs] of Object.entries(parsed as Record<string, unknown>)) {
        if (!Array.isArray(runs)) continue
        const valid = runs.filter(isAnalysisRun)
        if (valid.length > 0) out[context] = valid
      }
      return out
    } catch {
      return {}
    }
  }

  private writeAll(all: Record<string, AnalysisRun[]>): void {
    mkdirSync(dirname(this.filePath), { recursive: true })
    // Write next to the target and rename, so a crash mid-write cannot
    // destroy the existing history.
    const tmp = `${this.filePath}.tmp`
    writeFileSync(tmp, JSON.stringify(all, null, 2), 'utf8')
    renameSync(tmp, this.filePath)
  }
}

/** History view of a run: counts per plugin, newest-first sortable timestamp. */
export function summarizeRun(run: AnalysisRun): AnalysisRunSummary {
  const perPlugin: Record<string, number> = {}
  let totalFindings = 0
  for (const result of run.results) {
    perPlugin[result.pluginId] = result.findings.length
    totalFindings += result.findings.length
  }
  return {
    id: run.id,
    context: run.context,
    startedAt: run.startedAt,
    durationMs: run.durationMs,
    totalFindings,
    perPlugin,
  }
}

/** Keeps only well-formed runs from untrusted JSON. */
function isAnalysisRun(v: unknown): v is AnalysisRun {
  if (typeof v !== 'object' || v === null) return false
  const r = v as Record<string, unknown>
  if (typeof r.id !== 'string' || !r.id) return false
  if (typeof r.context !== 'string' || !r.context) return false
  if (typeof r.startedAt !== 'string' || !r.startedAt) return false
  if (typeof r.durationMs !== 'number' || !Number.isFinite(r.durationMs)) return false
  if (!Array.isArray(r.results)) return false
  return r.results.every((res) => {
    if (typeof res !== 'object' || res === null) return false
    const o = res as Record<string, unknown>
    return (
      typeof o.pluginId === 'string' &&
      typeof o.severity === 'number' &&
      o.severity >= 1 &&
      o.severity <= 5 &&
      Array.isArray(o.findings) &&
      (o.unavailableReason === undefined || typeof o.unavailableReason === 'string')
    )
  })
}
