import type { AnalysisPluginResult, AnalysisRun } from '@shared/ipc'

import type { TFunction } from '../store/i18n'
import { displayPluginFor } from './analysis-plugins'
import { clampSeverity, splitResultsByFindings } from './analysis-results'
import type { FlatKey } from './i18n'

export type AnalysisExportFormat = 'html' | 'markdown'

/** Short duration format for a run ("340 ms", "2.1 s"). */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(1)} s`
}

/** Locale-independent pieces of one plugin result, shared by both formats. */
interface ExportSection {
  title: string
  results: {
    result: AnalysisPluginResult
    title: string
    description?: string
    docsUrl?: string
    severityLabel: string
  }[]
}

function buildSections(run: AnalysisRun, t: TFunction): ExportSection[] {
  const { withFindings, withoutFindings, unavailable } = splitResultsByFindings(run.results)
  const describe = (result: AnalysisPluginResult) => {
    const plugin = displayPluginFor(result.pluginId)
    return {
      result,
      title: plugin ? t(plugin.titleKey) : result.pluginId,
      description: plugin ? t(plugin.descriptionKey) : undefined,
      docsUrl: plugin?.docsUrl,
      severityLabel: t(`analysis.severity.${clampSeverity(result.severity)}` as FlatKey),
    }
  }
  return [
    {
      title: t('analysis.sectionUnavailable', { count: unavailable.length }),
      results: unavailable.map(describe),
    },
    {
      title: t('analysis.sectionWithFindings', { count: withFindings.length }),
      results: withFindings.map(describe),
    },
    {
      title: t('analysis.sectionWithoutFindings', { count: withoutFindings.length }),
      results: withoutFindings.map(describe),
    },
  ].filter((s) => s.results.length > 0)
}

function totalFindings(run: AnalysisRun): number {
  return run.results.reduce((sum, r) => sum + r.findings.length, 0)
}

function metaRows(run: AnalysisRun, t: TFunction): [string, string][] {
  return [
    [t('analysis.exportCluster'), run.context],
    [t('analysis.exportStartedAt'), new Date(run.startedAt).toLocaleString()],
    [t('analysis.exportDuration'), formatDuration(run.durationMs)],
    [t('analysis.exportTotal'), String(totalFindings(run))],
  ]
}

/** Escapes text for a Markdown table cell or inline text. */
function md(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/[*_`[\]<>]/g, (c) => `\\${c}`)
    .replace(/\r?\n/g, ' ')
}

/** Renders an analysis run as a Markdown report. */
export function analysisRunToMarkdown(run: AnalysisRun, t: TFunction): string {
  const lines: string[] = [`# ${md(t('analysis.title'))}`, '']
  for (const [label, value] of metaRows(run, t)) lines.push(`- **${md(label)}:** ${md(value)}`)
  lines.push('')
  for (const section of buildSections(run, t)) {
    lines.push(`## ${md(section.title)}`, '')
    for (const s of section.results) {
      lines.push(`### ${md(s.title)}`, '')
      const count = s.result.unavailableReason
        ? t('analysis.unavailable')
        : t('analysis.findingsCount', { count: s.result.findings.length })
      lines.push(`**${md(s.severityLabel)}** · ${md(count)}`, '')
      if (s.description) lines.push(md(s.description), '')
      if (s.docsUrl) lines.push(`[${md(t('analysis.docsLink'))}](${s.docsUrl})`, '')
      if (s.result.unavailableReason) {
        lines.push(`> ${md(t('analysis.checkUnavailable'))}: ${md(s.result.unavailableReason)}`, '')
      } else if (s.result.findings.length > 0) {
        lines.push(
          `| ${md(t('analysis.colName'))} | ${md(t('analysis.colNamespace'))} | ${md(t('analysis.colMessage'))} |`,
          '| --- | --- | --- |',
        )
        for (const f of s.result.findings) {
          lines.push(`| ${md(f.name)} | ${md(f.namespace ?? '-')} | ${md(f.message)} |`)
        }
        lines.push('')
      }
    }
  }
  return `${lines.join('\n').trimEnd()}\n`
}

/** Escapes text for HTML element content and attribute values. */
function html(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Only http(s) links are emitted, so a report can't carry a script URL. */
function safeUrl(url: string): string | undefined {
  return /^https?:\/\//i.test(url) ? url : undefined
}

const SEVERITY_COLORS: Record<number, string> = {
  1: '#15803d',
  2: '#57534e',
  3: '#1d4ed8',
  4: '#b45309',
  5: '#b91c1c',
}

const HTML_STYLE = `
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#1c1917;max-width:1100px;margin:2rem auto;padding:0 1.5rem;line-height:1.45}
h1{font-size:1.5rem;margin-bottom:.5rem}
h2{font-size:.8rem;text-transform:uppercase;letter-spacing:.06em;color:#57534e;border-bottom:1px solid #e7e5e4;padding-bottom:.4rem;margin-top:2.5rem}
h3{font-size:1rem;margin:1.5rem 0 .3rem}
dl{display:grid;grid-template-columns:max-content 1fr;gap:.2rem 1rem;font-size:.875rem}
dt{color:#57534e}dd{margin:0}
.badge{display:inline-block;font-size:.75rem;padding:.05rem .45rem;border-radius:.3rem;border:1px solid currentColor;margin-right:.4rem}
.desc{font-size:.875rem;color:#44403c;margin:.3rem 0}
.clean{opacity:.6}
a{color:#1d4ed8;font-size:.875rem}
table{border-collapse:collapse;width:100%;font-size:.8125rem;margin-top:.5rem}
th,td{text-align:left;padding:.3rem .6rem;border-bottom:1px solid #e7e5e4;vertical-align:top}
th{color:#57534e;font-weight:600}
.note{font-size:.8125rem;border:1px solid #e7e5e4;border-radius:.375rem;padding:.4rem .7rem;color:#44403c}
`

/** Renders an analysis run as a self-contained HTML document. */
export function analysisRunToHtml(run: AnalysisRun, t: TFunction): string {
  const title = t('analysis.title')
  const parts: string[] = [
    '<!DOCTYPE html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${html(`${title} – ${run.context}`)}</title>`,
    `<style>${HTML_STYLE}</style>`,
    '</head>',
    '<body>',
    `<h1>${html(title)}</h1>`,
    '<dl>',
    ...metaRows(run, t).map(([label, value]) => `<dt>${html(label)}</dt><dd>${html(value)}</dd>`),
    '</dl>',
  ]
  for (const section of buildSections(run, t)) {
    parts.push(`<h2>${html(section.title)}</h2>`)
    for (const s of section.results) {
      const { result } = s
      const clean = !result.unavailableReason && result.findings.length === 0
      const color = SEVERITY_COLORS[clampSeverity(result.severity)]
      const count = result.unavailableReason
        ? t('analysis.unavailable')
        : t('analysis.findingsCount', { count: result.findings.length })
      parts.push(`<section${clean ? ' class="clean"' : ''}>`)
      parts.push(`<h3>${html(s.title)}</h3>`)
      parts.push(
        `<div><span class="badge" style="color:${color}">${html(s.severityLabel)}</span><span class="badge">${html(count)}</span></div>`,
      )
      if (s.description) parts.push(`<p class="desc">${html(s.description)}</p>`)
      const url = s.docsUrl ? safeUrl(s.docsUrl) : undefined
      if (url) parts.push(`<a href="${html(url)}">${html(t('analysis.docsLink'))}</a>`)
      if (result.unavailableReason) {
        parts.push(
          `<p class="note">${html(t('analysis.checkUnavailable'))}: ${html(result.unavailableReason)}</p>`,
        )
      } else if (result.findings.length > 0) {
        parts.push(
          '<table>',
          `<thead><tr><th>${html(t('analysis.colName'))}</th><th>${html(t('analysis.colNamespace'))}</th><th>${html(t('analysis.colMessage'))}</th></tr></thead>`,
          '<tbody>',
          ...result.findings.map(
            (f) =>
              `<tr><td>${html(f.name)}</td><td>${html(f.namespace ?? '-')}</td><td>${html(f.message)}</td></tr>`,
          ),
          '</tbody>',
          '</table>',
        )
      }
      parts.push('</section>')
    }
  }
  parts.push('</body>', '</html>')
  return `${parts.join('\n')}\n`
}

/** File name for an exported run: `analysis-<context>-<timestamp>.<ext>`. */
export function analysisExportFileName(run: AnalysisRun, format: AnalysisExportFormat): string {
  const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '_')
  const stamp = safe(run.startedAt.replace(/\.\d+Z$/, 'Z').replace(/:/g, '-'))
  return `analysis-${safe(run.context) || 'cluster'}-${stamp}.${format === 'html' ? 'html' : 'md'}`
}

/** Renders the run in the given format and triggers a browser download. */
export function downloadAnalysisRun(
  run: AnalysisRun,
  format: AnalysisExportFormat,
  t: TFunction,
): void {
  const content = format === 'html' ? analysisRunToHtml(run, t) : analysisRunToMarkdown(run, t)
  const type = format === 'html' ? 'text/html' : 'text/markdown'
  const blob = new Blob([content], { type: `${type};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = analysisExportFileName(run, format)
  a.click()
  URL.revokeObjectURL(url)
}
