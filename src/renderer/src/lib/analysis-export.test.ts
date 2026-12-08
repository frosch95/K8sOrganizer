import type { AnalysisRun } from '@shared/ipc'
import { describe, expect, it } from 'vitest'

import {
  analysisExportFileName,
  analysisRunToHtml,
  analysisRunToMarkdown,
  formatDuration,
} from './analysis-export'
import { translate } from './i18n'
import { en } from './locales/en'

const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) =>
  translate(en, key, vars)

const run: AnalysisRun = {
  id: 'r1',
  context: 'prod/cluster',
  startedAt: '2026-12-08T10:15:30.123Z',
  durationMs: 2100,
  results: [
    {
      pluginId: 'unused-configmaps',
      severity: 2,
      findings: [],
    },
    {
      pluginId: 'pods-error-state',
      severity: 5,
      findings: [
        {
          namespace: 'default',
          name: 'web|1',
          message: 'CrashLoopBackOff <script>alert(1)</script>',
          ref: { resourceType: 'pods', namespace: 'default', name: 'web|1' },
        },
      ],
    },
    {
      pluginId: 'rbac-wildcard',
      severity: 4,
      findings: [],
      unavailableReason: 'forbidden',
    },
  ],
}

describe('formatDuration', () => {
  it('uses ms below one second and seconds above', () => {
    expect(formatDuration(340)).toBe('340 ms')
    expect(formatDuration(2100)).toBe('2.1 s')
  })
})

describe('analysisRunToMarkdown', () => {
  const out = analysisRunToMarkdown(run, t)

  it('contains the header, meta data and sections in display order', () => {
    expect(out.startsWith('# Cluster Analysis\n')).toBe(true)
    expect(out).toContain('- **Cluster:** prod/cluster')
    expect(out).toContain('- **Total findings:** 1')
    const unavailable = out.indexOf('## Unavailable (1)')
    const withFindings = out.indexOf('## With findings (1)')
    const clean = out.indexOf('## Without findings (1)')
    expect(unavailable).toBeGreaterThan(-1)
    expect(withFindings).toBeGreaterThan(unavailable)
    expect(clean).toBeGreaterThan(withFindings)
  })

  it('renders findings as an escaped table row', () => {
    expect(out).toContain('| Name | Namespace | Message |')
    expect(out).toContain(
      '| web\\|1 | default | CrashLoopBackOff \\<script\\>alert(1)\\</script\\> |',
    )
  })

  it('shows the reason for unavailable checks', () => {
    expect(out).toContain('> Could not complete this check: forbidden')
  })
})

describe('analysisRunToHtml', () => {
  const out = analysisRunToHtml(run, t)

  it('is a complete document', () => {
    expect(out.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(out).toContain('<h1>Cluster Analysis</h1>')
    expect(out.trimEnd().endsWith('</html>')).toBe(true)
  })

  it('escapes finding text', () => {
    expect(out).not.toContain('<script>alert(1)</script>')
    expect(out).toContain('CrashLoopBackOff &lt;script&gt;alert(1)&lt;/script&gt;')
  })

  it('marks clean checks and links the docs', () => {
    expect(out).toContain('<section class="clean">')
    expect(out).toContain('href="https://kubernetes.io/')
  })
})

describe('analysisExportFileName', () => {
  it('builds a file-system safe name with the right extension', () => {
    expect(analysisExportFileName(run, 'markdown')).toBe(
      'analysis-prod_cluster-2026-12-08T10-15-30Z.md',
    )
    expect(analysisExportFileName(run, 'html')).toBe(
      'analysis-prod_cluster-2026-12-08T10-15-30Z.html',
    )
  })
})
