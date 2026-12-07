import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'

import { tmpdir } from 'node:os'

import { join } from 'node:path'
import type { AnalysisRun } from '@shared/ipc'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AnalysisRunStore, summarizeRun } from './store'

let dir: string
let store: AnalysisRunStore

const run = (id: string, context: string, startedAt: string, findings = 0): AnalysisRun => ({
  id,
  context,
  startedAt,
  durationMs: 120,
  results: [
    {
      pluginId: 'unused-secrets',
      severity: 2,
      findings: Array.from({ length: findings }, (_, i) => ({
        namespace: 'shop',
        name: `s${i}`,
        message: 'unused',
        ref: { resourceType: 'secrets' as const, namespace: 'shop', name: `s${i}` },
      })),
    },
  ],
})

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'analysis-store-'))
  store = new AnalysisRunStore(join(dir, 'analysis-runs.json'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('AnalysisRunStore', () => {
  it('returns an empty history when no file exists', () => {
    expect(store.list('ctx')).toEqual([])
    expect(store.get('ctx', 'nope')).toBeNull()
  })

  it('persists runs across store instances (restarts) and lists newest first', () => {
    store.save(run('1', 'ctx', '2026-01-01T10:00:00.000Z', 2))
    store.save(run('2', 'ctx', '2026-01-02T10:00:00.000Z', 0))
    store.save(run('3', 'other', '2026-01-03T10:00:00.000Z', 5))

    const reloaded = new AnalysisRunStore(join(dir, 'analysis-runs.json'))
    expect(reloaded.list('ctx').map((r) => r.id)).toEqual(['2', '1'])
    expect(reloaded.list('other').map((r) => r.id)).toEqual(['3'])
    expect(reloaded.get('ctx', '1')?.results[0].findings).toHaveLength(2)
  })

  it('summarizes runs with per-plugin counts', () => {
    store.save(run('1', 'ctx', '2026-01-01T10:00:00.000Z', 3))
    const [summary] = store.list('ctx')
    expect(summary).toMatchObject({
      id: '1',
      context: 'ctx',
      totalFindings: 3,
      perPlugin: { 'unused-secrets': 3 },
    })
  })

  it('deletes a run and reports whether it existed', () => {
    store.save(run('1', 'ctx', '2026-01-01T10:00:00.000Z'))
    expect(store.delete('ctx', '1')).toBe(true)
    expect(store.delete('ctx', '1')).toBe(false)
    expect(store.list('ctx')).toEqual([])
    expect(store.get('ctx', '1')).toBeNull()
  })

  it('drops malformed entries from a corrupted file', () => {
    store.save(run('1', 'ctx', '2026-01-01T10:00:00.000Z'))
    writeFileSync(
      join(dir, 'analysis-runs.json'),
      JSON.stringify({
        ctx: [run('ok', 'ctx', '2026-01-01T10:00:00.000Z'), { id: 42 }, null, 'junk'],
      }),
    )
    const reloaded = new AnalysisRunStore(join(dir, 'analysis-runs.json'))
    expect(reloaded.list('ctx').map((r) => r.id)).toEqual(['ok'])
  })
})

describe('summarizeRun', () => {
  it('counts findings across all plugins', () => {
    const summary = summarizeRun({
      id: 'x',
      context: 'ctx',
      startedAt: '2026-01-01T00:00:00.000Z',
      durationMs: 5,
      results: [
        {
          pluginId: 'unused-configmaps',
          severity: 1,
          findings: [
            {
              namespace: 'a',
              name: 'c',
              message: '',
              ref: { resourceType: 'configmaps', name: 'c' },
            },
          ],
        },
        { pluginId: 'unused-secrets', severity: 2, findings: [] },
      ],
    })
    expect(summary.totalFindings).toBe(1)
    expect(summary.perPlugin).toEqual({ 'unused-configmaps': 1, 'unused-secrets': 0 })
  })
})
