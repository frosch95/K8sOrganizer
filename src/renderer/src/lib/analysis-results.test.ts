import type { AnalysisPluginResult } from '@shared/ipc'
import { describe, expect, it } from 'vitest'

import { clampSeverity, splitResultsByFindings } from './analysis-results'

const result = (pluginId: string, severity: number, findings: number): AnalysisPluginResult => ({
  pluginId: pluginId as AnalysisPluginResult['pluginId'],
  severity: severity as AnalysisPluginResult['severity'],
  findings: Array.from({ length: findings }, () => ({
    name: 'x',
    message: 'm',
    ref: { resourceType: 'pods' as const, name: 'x' },
  })),
})

describe('clampSeverity', () => {
  it('clamps into 1..5 and defaults invalid values to 3', () => {
    expect(clampSeverity(5)).toBe(5)
    expect(clampSeverity(1)).toBe(1)
    expect(clampSeverity(9)).toBe(5)
    expect(clampSeverity(-2)).toBe(1)
    expect(clampSeverity(Number.NaN)).toBe(3)
  })
})

describe('splitResultsByFindings', () => {
  it('puts findings first, both sections sorted by descending severity', () => {
    const { withFindings, withoutFindings } = splitResultsByFindings([
      result('low-clean', 1, 0),
      result('critical', 5, 2),
      result('mid-dirty', 3, 1),
      result('high-clean', 4, 0),
      result('low-dirty', 1, 1),
      result('mid-clean', 3, 0),
    ])
    expect(withFindings.map((r) => r.pluginId)).toEqual(['critical', 'mid-dirty', 'low-dirty'])
    expect(withoutFindings.map((r) => r.pluginId)).toEqual(['high-clean', 'mid-clean', 'low-clean'])
  })

  it('breaks severity ties by plugin id for a stable order', () => {
    const { withFindings } = splitResultsByFindings([
      result('b-same', 4, 1),
      result('a-same', 4, 1),
    ])
    expect(withFindings.map((r) => r.pluginId)).toEqual(['a-same', 'b-same'])
  })

  it('separates checks that could not run from clean checks', () => {
    const unavailable = result('unavailable', 5, 0)
    unavailable.unavailableReason = 'Forbidden'
    const split = splitResultsByFindings([unavailable, result('clean', 1, 0)])
    expect(split.unavailable.map((r) => r.pluginId)).toEqual(['unavailable'])
    expect(split.withoutFindings.map((r) => r.pluginId)).toEqual(['clean'])
  })
})
